import PartySocket from 'partysocket'
import { create } from 'zustand'
import type { CharacterAction } from './character/characters'
import type { MapId } from './travel'
import { useProfile } from './profile'
import { track } from './telemetry'
import { DEFAULT_MODE, isModeId, MODES, type GameMode, type ModeId } from '../../shared/modes'
import { LOOKS, PROTOCOL, REFUSALS, type Refusal, type RoomCheck, type RoomInfo, type RoomState, type Visibility } from '../../shared/protocol'

// Co-op networking (2-4 players) through the relay in party/index.ts (PartyServer on Cloudflare).
// The host (the first player in the room) runs the enemies and the waves; everyone sends their own
// position about 15 times a second. Other systems listen with onNet() and talk with send().
// Kept free of three.js and the game code: the start menu uses it before the game has loaded.

const HOST = import.meta.env.VITE_PARTYKIT_HOST || `${location.hostname}:8787`
/** The most players any mode allows (each mode has its own limit in shared/modes.ts) */
export const MAX_PLAYERS = 4

export type Profile = { name: string; look: number }
/** refused: the server said no (why in `refused`): no such room, full, started, outdated game */
export type NetStatus = 'off' | 'connecting' | 'online' | 'refused'
/** A game mode's id (shared/modes.ts) */
export type RoomMode = ModeId

type NetState = {
  status: NetStatus
  room: string | null
  id: string | null
  host: string | null
  /** The room's mode, as the server says (the first player in picked it) */
  mode: RoomMode
  /** The other players in the room */
  players: Record<string, Profile>
  /** Why the server refused us (status 'refused') */
  refused: Refusal | null
  /** The room as the server describes it */
  roomName: string
  vis: Visibility
  /** 'waiting': in the waiting room (modes that start together); 'playing': in the game */
  roomState: RoomState
  /** Modes with teams: player id (us included) -> team 0 or 1, as the server says */
  teams: Record<string, number>
}
const OFF = { status: 'off', room: null, id: null, host: null, mode: DEFAULT_MODE, players: {}, refused: null, roomName: '', vis: 'public', roomState: 'playing', teams: {} } satisfies NetState
export const useNet = create<NetState>(() => ({ ...OFF }))
/** The rules of the current room's mode (solo plays by co-op's) */
const rulesOf = (s: NetState): GameMode => (s.status === 'online' ? MODES[s.mode] : MODES[DEFAULT_MODE])
export const rules = () => rulesOf(useNet.getState())
/** Same, for React components */
export const useRules = () => useNet(rulesOf)
/** Players can hit each other here (shortcut for rules().pvpHits) */
export const isPvp = () => rules().pvpHits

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
  /** Co-op: the downed player they are reviving (holding E next to them), if any */
  reviving: string | null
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
const ACTION_LIST: CharacterAction[] = ['idle', 'walk', 'run', 'jump', 'windup', 'death', 'jab', 'punch', 'hook', 'swing', 'backswing', 'chop', 'slam', 'bigslam', 'thrust', 'lunge', 'whip', 'spin', 'roll']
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

// ---- Rooms: creating and joining are different things (party/index.ts) ----
/** The server's web address (the lobby, the stats) */
export const SERVER_HTTP = `${location.protocol === 'https:' || !/^(localhost|127\.|192\.168\.|10\.)/.test(HOST) ? 'https' : 'http'}://${HOST}`
/** The open public rooms, for the menu (throws when the server can't be reached) */
export async function listRooms(): Promise<RoomInfo[]> {
  const r = await fetch(`${SERVER_HTTP}/lobby/rooms`, { cache: 'no-store' })
  if (!r.ok) throw new Error(`lobby ${r.status}`)
  const body = (await r.json()) as { rooms?: RoomInfo[] }
  return Array.isArray(body.rooms) ? body.rooms : []
}
/** Is there a room with this code, and can we get in? (the socket's answer stays the last word) */
export async function checkRoom(code: string): Promise<RoomCheck> {
  const r = await fetch(`${SERVER_HTTP}/lobby/rooms/${code.toLowerCase()}`, { cache: 'no-store' })
  if (!r.ok) throw new Error(`lobby ${r.status}`)
  return (await r.json()) as RoomCheck
}

/** Our seat in a room: lets a reload (same tab) back into a game that has started */
const seatKey = (room: string) => `enxa.seat.${room.toLowerCase()}`
export const seatIn = (room: string) => sessionStorage.getItem(seatKey(room))

export type CreateOptions = { mode: ModeId; vis: Visibility; roomName: string }
/** A code already in use: pick another, this many times */
const CREATE_TRIES = 5
let createTries = 0
let creating: CreateOptions | null = null

/** Make a new room (a fresh code; another one if it is taken) and go in */
export function createRoom(name: string, opts: CreateOptions) {
  createTries = 0
  creating = opts
  open(makeRoomCode(), name, { intent: 'create', mode: opts.mode, vis: opts.vis, name: opts.roomName })
}
/** Go into an existing room (never makes one) */
export function joinRoom(room: string, name: string) {
  creating = null
  open(room, name, { intent: 'join' })
}

/** The socket's query: create the first time, then join (PartySocket reconnects on its own) */
let query: Record<string, string> = {}

function open(room: string, name: string, q: Record<string, string>) {
  disconnect()
  profile = { name, look: useProfile.getState().look }
  useNet.setState({ ...OFF, status: 'connecting', room: room.toUpperCase(), mode: creating?.mode ?? DEFAULT_MODE })
  const seat = seatIn(room)
  query = { ...q, v: String(PROTOCOL), ...(seat ? { seat } : {}) }
  const ws = new PartySocket({ host: HOST, party: 'coop-room', room: room.toLowerCase(), query: () => query })
  socket = ws
  ws.addEventListener('open', () => send({ t: 'hello', profile }))
  ws.addEventListener('close', () => {
    if (socket !== ws) return
    remotes.clear()
    if (useNet.getState().status === 'online') useNet.setState({ status: 'connecting', players: {} })
  })
  ws.addEventListener('message', (e) => {
    if (socket !== ws) return
    let msg: NetMessage
    try {
      msg = JSON.parse(e.data)
    } catch {
      return
    }
    receive(msg)
  })
}

/** The server said no: stop the socket (no reconnecting into a wall), or try another code */
function refused(why: Refusal) {
  const net = useNet.getState()
  socket?.close()
  socket = null
  remotes.clear()
  if (why === 'taken' && creating && ++createTries < CREATE_TRIES) {
    open(makeRoomCode(), profile.name, { intent: 'create', mode: creating.mode, vis: creating.vis, name: creating.roomName })
    return
  }
  if (net.room) sessionStorage.removeItem(seatKey(net.room))
  track('room_join_failed', { why })
  useNet.setState({ ...OFF, status: 'refused', refused: why, room: net.room })
}

export function disconnect() {
  socket?.close()
  socket = null
  remotes.clear()
  useNet.setState({ ...OFF })
}

/** Host only: start the game (waiting room), with the options of modes that have some */
export function startGame(opts: Record<string, unknown> = {}) {
  send({ t: 'start', opts })
}
/** Modes with teams: join that team (waiting room only; the server says no if it's full) */
export function pickTeam(team: number) {
  send({ t: 'team', team })
}
/** Host only: mix the teams at random (waiting room) */
export function shuffleTeams() {
  send({ t: 'shuffle' })
}
/** A player's team (-1: no teams in this mode) */
export function teamOf(id: string | null | undefined) {
  const s = useNet.getState()
  if (!rulesOf(s).teams || !id) return -1
  return s.teams[id] ?? 0
}
/** Both in the same team, and teammates can't hit each other here */
export const teammates = (a: string | null | undefined, b: string | null | undefined) => {
  const r = rules()
  return !!r.teams && !r.friendlyFire && teamOf(a) === teamOf(b)
}
/** The teams' names and colours */
export const TEAMS = [
  { name: 'Bleus', color: '#64d2ff' },
  { name: 'Rouges', color: '#ff6b6b' },
]

/** Host only: public (listed) or private (code only) */
export function setVisibility(vis: Visibility) {
  send({ t: 'vis', vis })
}

function roomOf(v: unknown): Pick<NetState, 'roomName' | 'vis' | 'roomState'> {
  const r = (v && typeof v === 'object' ? v : {}) as { name?: unknown; vis?: unknown; state?: unknown }
  return { roomName: str(r.name, 32), vis: r.vis === 'private' ? 'private' : 'public', roomState: r.state === 'waiting' ? 'waiting' : 'playing' }
}

/**
 * The latest message of a kind the game may load too late for (the game's code loads after the
 * menu, and Cache-cache's first round starts at once): it reads it when it loads.
 */
export const lastSeen: { hs?: NetMessage; hsAt?: number } = {}

function receive(msg: NetMessage) {
  const net = useNet.getState()
  if (msg.t === 'welcome') delete lastSeen.hs
  if (msg.t === 'hs') {
    lastSeen.hs = msg
    lastSeen.hsAt = performance.now() / 1000
  }
  if ((REFUSALS as string[]).includes(msg.t)) return refused(msg.t as Refusal)
  switch (msg.t) {
    case 'welcome': {
      if (typeof msg.id !== 'string' || typeof msg.host !== 'string' || !net.room) return
      const players: Record<string, Profile> = {}
      const raw = msg.profiles && typeof msg.profiles === 'object' ? (msg.profiles as Record<string, unknown>) : {}
      for (const [pid, p] of Object.entries(raw).slice(0, MAX_PLAYERS)) players[pid] = profileOf(p)
      // From now on a reconnect (a blip) goes back into this room, never makes a new one
      creating = null
      const seat = typeof msg.seat === 'string' && msg.seat.length <= 64 ? msg.seat : null
      if (seat) sessionStorage.setItem(seatKey(net.room), seat)
      query = { intent: 'join', v: String(PROTOCOL), ...(seat ? { seat } : {}) }
      useNet.setState({ status: 'online', id: msg.id, host: msg.host, mode: isModeId(msg.mode) ? msg.mode : DEFAULT_MODE, players, ...roomOf(msg.room) })
      break
    }
    case 'room':
      useNet.setState(roomOf(msg))
      break
    case 'teams': {
      // only from the server (no 'from'): known players, team 0 or 1
      if (msg.from !== undefined || !msg.teams || typeof msg.teams !== 'object') break
      const teams: Record<string, number> = {}
      for (const [pid, t] of Object.entries(msg.teams as Record<string, unknown>)) if ((t === 0 || t === 1) && pid.length <= 64) teams[pid] = t
      useNet.setState({ teams })
      break
    }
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
        r = { pos: { x: p[0], y: p[1], z: p[2] }, target: { x: 0, y: 0, z: 0 }, yaw: clampNum(msg.y, -10, 10, 0), targetYaw: 0, action: 'idle', actionId: 0, map: 'campus', weapon: null, hp: 100, shielded: false, reviving: null, fresh: true }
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
      r.hp = clampNum(msg.h, 0, 999, r.hp) // gear and perks raise max health above 100
      r.shielded = msg.sh === 1
      r.reviving = typeof msg.rv === 'string' && msg.rv.length <= 64 ? msg.rv : null
      break
    }
  }
  for (const fn of listeners) fn(msg)
}

// Leaving the page closes the socket right away, so the others see you go at once
addEventListener('pagehide', () => socket?.close())

if (import.meta.env.DEV) Object.assign(window, { __net: { get socket() { return socket }, useNet, remotes, onNet, createRoom, joinRoom, disconnect, send, listRooms, checkRoom, startGame, setVisibility } })
