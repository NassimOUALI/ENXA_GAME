import PartySocket from 'partysocket'
import * as THREE from 'three'
import { create } from 'zustand'
import type { CharacterAction } from './character/characters'
import type { MapId } from './travel'

// Co-op networking (2-4 players) through the relay in party/index.ts (PartyServer on Cloudflare).
// The host (the first player in the room) runs the enemies and the waves; everyone sends their own
// position about 15 times a second. Other systems listen with onNet() and talk with send().

const HOST = import.meta.env.VITE_PARTYKIT_HOST || `${location.hostname}:8787`
export const MAX_PLAYERS = 4
/** Shirt colours for the other players (yours is always green) */
export const LOOKS = 3

export type Profile = { name: string; look: number }
export type NetStatus = 'off' | 'connecting' | 'online' | 'full' | 'closed'

type NetState = {
  status: NetStatus
  room: string | null
  id: string | null
  host: string | null
  /** The other players in the room */
  players: Record<string, Profile>
}
export const useNet = create<NetState>(() => ({ status: 'off', room: null, id: null, host: null, players: {} }))

/** Latest pose of each other player, smoothed by RemotePlayers */
export type Remote = {
  pos: THREE.Vector3
  target: THREE.Vector3
  yaw: number
  targetYaw: number
  action: CharacterAction
  actionId: number
  map: MapId
  weapon: string | null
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

export function connect(room: string, name: string) {
  disconnect()
  profile = { name, look: Math.floor(Math.random() * LOOKS) }
  useNet.setState({ status: 'connecting', room, id: null, host: null, players: {} })
  const ws = new PartySocket({ host: HOST, party: 'coop-room', room: room.toLowerCase() })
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
  useNet.setState({ status: 'off', room: null, id: null, host: null, players: {} })
}

function receive(msg: NetMessage) {
  const net = useNet.getState()
  switch (msg.t) {
    case 'welcome':
      useNet.setState({ status: 'online', id: msg.id as string, host: msg.host as string, players: (msg.profiles as Record<string, Profile>) ?? {} })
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
        r = { pos: new THREE.Vector3(...p), target: new THREE.Vector3(), yaw: msg.y as number, targetYaw: 0, action: 'idle', actionId: 0, map: 'campus', weapon: null, fresh: true }
        remotes.set(msg.from!, r)
      }
      r.target.set(...p)
      r.targetYaw = msg.y as number
      r.action = msg.a as CharacterAction
      r.actionId = msg.i as number
      r.map = msg.m as MapId
      r.weapon = (msg.w as string) ?? null
      break
    }
  }
  for (const fn of listeners) fn(msg)
}

// Leaving the page closes the socket right away, so the others see you go at once
addEventListener('pagehide', () => socket?.close())

if (import.meta.env.DEV) Object.assign(window, { __net: { useNet, remotes, connect, disconnect, send } })
