import PartySocket from 'partysocket'
import { create } from 'zustand'
import type { CharacterAction } from './character/characters'
import type { MapId } from './travel'

// Co-op networking (2-4 players) through the relay in party/index.ts (PartyServer on Cloudflare).
// The host (the first player in the room) runs the enemies and the waves; everyone sends their own
// position about 15 times a second. Other systems listen with onNet() and talk with send().
// Kept free of three.js and the game code: the start menu uses it before the game has loaded.

const HOST = import.meta.env.VITE_PARTYKIT_HOST || `${location.hostname}:8787`
export const MAX_PLAYERS = 4
/** Shirt colours for the other players (yours is always green) */
export const LOOKS = 3

export type Profile = { name: string; look: number }
export type NetStatus = 'off' | 'connecting' | 'online' | 'full' | 'closed'
/** coop: players against the waves; pvp: players against each other (no waves) */
export type RoomMode = 'coop' | 'pvp'

type NetState = {
  status: NetStatus
  room: string | null
  id: string | null
  host: string | null
  /** The room's mode, as the server says (the first player in picked it) */
  mode: RoomMode
  /** The other players in the room */
  players: Record<string, Profile>
}
export const useNet = create<NetState>(() => ({ status: 'off', room: null, id: null, host: null, mode: 'coop', players: {} }))
/** True in a PvP room */
export const isPvp = () => useNet.getState().status === 'online' && useNet.getState().mode === 'pvp'

/** Latest pose of each other player, smoothed by RemotePlayers */
export type Vec = { x: number; y: number; z: number }
export type Remote = {
  pos: Vec
  target: Vec
  yaw: number
  targetYaw: number
  action: CharacterAction
  actionId: number
  map: MapId
  weapon: string | null
  /** Their health (PvP shows it over their head) */
  hp: number
  /** Can't be hit right now (just respawned in PvP) */
  shielded: boolean
  /** The vehicle they ride (an id from vehicles.ts), or null on foot */
  vehicle: string | null
  fresh: boolean
}
export const remotes = new Map<string, Remote>()

// ---- Checking what arrives: another player's game may be modified, so nothing is trusted as is ----
/** A finite number within [min, max], else null */
export function num(v: unknown, min: number, max: number): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null
}
/** A finite number clamped into [min, max] (fallback when it isn't a number) */
export function clampNum(v: unknown, min: number, max: number, fallback = min) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback
}
export function str(v: unknown, max: number) {
  return typeof v === 'string' ? v.slice(0, max) : ''
}
/** [x, y, z] with each coordinate inside the world */
export function vec3(v: unknown, limit = 2000): [number, number, number] | null {
  if (!Array.isArray(v) || v.length !== 3) return null
  const out = v.map((c) => num(c, -limit, limit))
  return out.every((c) => c !== null) ? (out as [number, number, number]) : null
}
const ACTION_LIST: CharacterAction[] = ['idle', 'walk', 'run', 'jump', 'windup', 'death', 'jab', 'punch', 'hook', 'swing', 'backswing', 'chop', 'slam', 'bigslam', 'thrust', 'lunge', 'whip', 'spin']
const ACTIONS = new Set<string>(ACTION_LIST)
export const action = (v: unknown): CharacterAction => (typeof v === 'string' && ACTIONS.has(v) ? (v as CharacterAction) : 'idle')
const MAPS = new Set<string>(['campus', 'library', 'buildings', 'amphi'] satisfies MapId[])
function profileOf(v: unknown): Profile {
  const p = (v && typeof v === 'object' ? v : {}) as { name?: unknown; look?: unknown }
  const look = num(p.look, 0, LOOKS - 1)
  return { name: str(p.name, 16).trim() || 'Étudiant', look: look === null ? 0 : Math.floor(look) }
}
/** Is this message from the room's host? (the server checks too) */
export const fromHost = (msg: NetMessage) => !!msg.from && msg.from === useNet.getState().host

export type NetMessage = { t: string; from?: string; to?: string; [k: string]: unknown }
const listeners = new Set<(msg: NetMessage) => void>()
export function onNet(fn: (msg: NetMessage) => void) {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

let socket: PartySocket | null = null
let profile: Profile = { name: '', look: 0 }

export function send(msg: NetMessage) {
  if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg))
}

export const online = () => useNet.getState().status === 'online'
/** True when this game runs the enemies: playing solo, or the host of the room (not while reconnecting) */
export const isHost = () => {
  const s = useNet.getState()
  return s.status === 'off' || (s.status === 'online' && s.id === s.host)
}

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
export function makeRoomCode() {
  return Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('')
}

export function connect(room: string, name: string, mode: RoomMode = 'coop') {
  disconnect()
  profile = { name, look: Math.floor(Math.random() * LOOKS) }
  useNet.setState({ status: 'connecting', room, id: null, host: null, mode, players: {} })
  // The mode only counts if we are first in the room; otherwise the room's mode comes back in 'welcome'
  const ws = new PartySocket({ host: HOST, party: 'coop-room', room: room.toLowerCase(), query: { mode } })
  socket = ws
  ws.addEventListener('open', () => send({ t: 'hello', profile }))
  ws.addEventListener('close', () => {
    if (socket !== ws) return
    remotes.clear()
    if (useNet.getState().status === 'online') useNet.setState({ status: 'connecting', players: {} })
  })
  ws.addEventListener('message', (e) => {
    let msg: NetMessage
    try {
      msg = JSON.parse(e.data)
    } catch {
      return
    }
    receive(msg)
  })
}

export function disconnect() {
  socket?.close()
  socket = null
  remotes.clear()
  useNet.setState({ status: 'off', room: null, id: null, host: null, mode: 'coop', players: {} })
}

function receive(msg: NetMessage) {
  const net = useNet.getState()
  switch (msg.t) {
    case 'welcome': {
      if (typeof msg.id !== 'string' || typeof msg.host !== 'string') return
      const players: Record<string, Profile> = {}
      const raw = msg.profiles && typeof msg.profiles === 'object' ? (msg.profiles as Record<string, unknown>) : {}
      for (const [pid, p] of Object.entries(raw).slice(0, MAX_PLAYERS)) players[pid] = profileOf(p)
      useNet.setState({ status: 'online', id: msg.id, host: msg.host, mode: msg.mode === 'pvp' ? 'pvp' : 'coop', players })
      break
    }
    case 'full':
      socket?.close()
      socket = null
      useNet.setState({ status: 'full' })
      break
    case 'hello':
      if (!msg.from) return
      useNet.setState({ players: { ...net.players, [msg.from]: profileOf(msg.profile) } })
      break
    case 'leave': {
      const players = { ...net.players }
      delete players[msg.id as string]
      remotes.delete(msg.id as string)
      useNet.setState({ players, host: typeof msg.host === 'string' ? msg.host : net.id })
      break
    }
    case 's': {
      // Only players we know about, with a position inside the world
      const p = vec3(msg.p)
      if (!p || !msg.from || !net.players[msg.from]) return
      let r = remotes.get(msg.from)
      if (!r) {
        r = { pos: { x: p[0], y: p[1], z: p[2] }, target: { x: 0, y: 0, z: 0 }, yaw: clampNum(msg.y, -10, 10, 0), targetYaw: 0, action: 'idle', actionId: 0, map: 'campus', weapon: null, hp: 100, shielded: false, vehicle: null, fresh: true }
        remotes.set(msg.from, r)
      }
      r.target.x = p[0]
      r.target.y = p[1]
      r.target.z = p[2]
      r.targetYaw = clampNum(msg.y, -10, 10, r.targetYaw)
      r.action = action(msg.a)
      r.actionId = clampNum(msg.i, 0, 1e9, 0)
      r.map = typeof msg.m === 'string' && MAPS.has(msg.m) ? (msg.m as MapId) : 'campus'
      r.weapon = typeof msg.w === 'string' && msg.w.length <= 64 ? msg.w : null
      r.hp = clampNum(msg.h, 0, 100, r.hp)
      r.shielded = msg.sh === 1
      // Only the shape of an id here; vehicles.ts checks that the vehicle exists
      r.vehicle = typeof msg.v === 'string' && /^[a-z]+(-\d{1,3})?$/.test(msg.v) ? msg.v : null
      break
    }
  }
  for (const fn of listeners) fn(msg)
}

// Leaving the page closes the socket right away, so the others see you go at once
addEventListener('pagehide', () => socket?.close())

if (import.meta.env.DEV) Object.assign(window, { __net: { useNet, remotes, connect, disconnect, send } })
