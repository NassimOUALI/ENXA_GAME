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
  /** Can't be hit right now (just respawned) */
  shielded: boolean
  fresh: boolean
}
export const remotes = new Map<string, Remote>()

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
/** True when this game runs the enemies: playing solo, or the host of the room */
export const isHost = () => {
  const s = useNet.getState()
  return s.status !== 'online' || s.id === s.host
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
    case 'welcome':
      useNet.setState({ status: 'online', id: msg.id as string, host: msg.host as string, mode: msg.mode === 'pvp' ? 'pvp' : 'coop', players: (msg.profiles as Record<string, Profile>) ?? {} })
      break
    case 'full':
      socket?.close()
      socket = null
      useNet.setState({ status: 'full' })
      break
    case 'hello':
      useNet.setState({ players: { ...net.players, [msg.from!]: msg.profile as Profile } })
      break
    case 'leave': {
      const players = { ...net.players }
      delete players[msg.id as string]
      remotes.delete(msg.id as string)
      useNet.setState({ players, host: (msg.host as string) ?? net.id })
      break
    }
    case 's': {
      const p = msg.p as [number, number, number]
      let r = remotes.get(msg.from!)
      if (!r) {
        r = { pos: { x: p[0], y: p[1], z: p[2] }, target: { x: 0, y: 0, z: 0 }, yaw: msg.y as number, targetYaw: 0, action: 'idle', actionId: 0, map: 'campus', weapon: null, hp: 100, shielded: false, fresh: true }
        remotes.set(msg.from!, r)
      }
      r.target.x = p[0]
      r.target.y = p[1]
      r.target.z = p[2]
      r.targetYaw = msg.y as number
      r.action = msg.a as CharacterAction
      r.actionId = msg.i as number
      r.map = msg.m as MapId
      r.weapon = (msg.w as string) ?? null
      if (typeof msg.h === 'number') r.hp = msg.h
      r.shielded = !!msg.sh
      break
    }
  }
  for (const fn of listeners) fn(msg)
}

// Leaving the page closes the socket right away, so the others see you go at once
addEventListener('pagehide', () => socket?.close())

if (import.meta.env.DEV) Object.assign(window, { __net: { useNet, remotes, connect, disconnect, send } })
