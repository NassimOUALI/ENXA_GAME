// What the game and the server (party/index.ts) agree on. Bump PROTOCOL when a change would break
// an older game still open somewhere: the server then answers it with 'outdated'.

export const PROTOCOL = 2

/** The maps, in the order the host's 'e' message numbers them */
export const MAP_ORDER = ['campus', 'library', 'buildings', 'amphi'] as const

/** Room codes: 4 letters (the server sees them in lowercase) */
export const ROOM_CODE = /^[a-z]{4}$/
export const ROOM_NAME_MAX = 24
/** Shirt colours a player can pick (src/game/character/characters.ts PLAYER_LOOKS) */
export const LOOKS = 4
/** A room stays joinable this long after its last player leaves (a reload, a network blip) */
export const ROOM_GRACE_MS = 60_000

export type Visibility = 'public' | 'private'
export type RoomState = 'waiting' | 'playing'

/** Why the server refused a socket: sent as { t: <reason> } just before it closes it */
export type Refusal = 'missing' | 'taken' | 'started' | 'full' | 'outdated' | 'badmode'
export const REFUSALS: Refusal[] = ['missing', 'taken', 'started', 'full', 'outdated', 'badmode']
export const CLOSE_CODES: Record<Refusal, number> = { full: 4000, badmode: 4001, started: 4003, missing: 4004, taken: 4009, outdated: 4010 }

/** A room as the lobby lists it. Every number is counted by the server. */
export type RoomInfo = {
  code: string
  name: string
  mode: string
  players: number
  max: number
  hostName: string
  state: RoomState
  /** Co-op: the wave the host is on (0 before the first) */
  wave: number
  map: string
  joinable: boolean
  /** Why it can't be joined */
  why: 'full' | 'started' | null
  createdAt: number
}
/** The check before joining by code */
export type RoomCheck = { exists: false } | { exists: true; mode: string; full: boolean; started: boolean }
