import * as THREE from 'three'
import { create } from 'zustand'
import { HIDE_SEEK, type HideSeekEnd, type HideSeekPhase } from '../../shared/hideSeek'
import type { CharacterId } from './character/characters'
import { playerHit } from './combat'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'
import { popup, sfx } from './fx'
import { MAP_ORDER } from '../../shared/protocol'
import { lastSeen, num, onNet, remotes, rules, send, useNet, vec3, type NetMessage } from './net'
import { useTravel, type MapId } from './travel'
import { useUi } from './ui'

// Cache-cache: one player is the teacher and hunts the others at night. The server runs the rounds
// (party/index.ts: hsRound, hsCatch); this keeps what it says, and the two abilities:
//  - the teacher's Flair (F): shows the students within FLAIR_RANGE through walls for a moment
//  - a student's pile of exam papers (F): dropped where they stand; the teacher slows down crossing it

/** s between two Flairs */
export const FLAIR_EVERY = 20
/** s a Flair shows the students */
export const FLAIR_TIME = 3
/** m a Flair reaches */
export const FLAIR_RANGE = 30
/** The teacher is this much faster than a student */
export const SEEKER_SPEED = 1.15
/** m from a pile of papers that counts as crossing it */
const TRAP_RADIUS = 1.3
/** s a pile slows the teacher, and how much (speed x) */
export const TRAP_SLOW_TIME = 3
export const TRAP_SLOW = 0.5
/** How the teacher of the round is drawn (a fictional teacher, a head taller than the students) */
export const SEEKER_LOOK: CharacterId = 'prof-gestion'
/** Where a round starts: the campus gate, everyone a little apart */
const START_PX: [number, number] = [490, 880]

export type Trap = { key: string; x: number; y: number; z: number; map: MapId }
type HsState = {
  phase: HideSeekPhase | null
  round: number
  rounds: number
  seeker: string | null
  /** performance.now() / 1000 when the phase ends */
  endsAt: number
  caught: string[]
  scores: Record<string, number>
  reason: HideSeekEnd | null
  traps: Trap[]
  /** Piles left for us this round */
  papers: number
  /** Teacher: when the next Flair is ready, and until when the current one shows */
  flairReadyAt: number
  flairUntil: number
  /** Teacher: slowed by a pile until */
  slowUntil: number
}
const now = () => performance.now() / 1000
const EMPTY = { phase: null, round: 0, rounds: 0, seeker: null, endsAt: 0, caught: [], scores: {}, reason: null, traps: [], papers: 0, flairReadyAt: 0, flairUntil: 0, slowUntil: 0 } satisfies HsState
export const useHs = create<HsState>(() => ({ ...EMPTY }))

/** In a Cache-cache room with a round going (or its results) */
export const hsOn = () => rules().hideSeek && useHs.getState().phase !== null
const me = () => useNet.getState().id
export const isSeeker = (id: string | null | undefined) => !!id && hsOn() && useHs.getState().seeker === id
export const amSeeker = () => isSeeker(me())
export const isCaught = (id: string | null | undefined) => !!id && hsOn() && useHs.getState().caught.includes(id)
export const amCaught = () => isCaught(me())
/** The teacher, while the students hide: can't see or move */
export const seekerBlind = () => amSeeker() && useHs.getState().phase === 'hide'
/** The teacher's speed right now (1 for a student) */
export function hsSpeed() {
  if (!amSeeker()) return 1
  return SEEKER_SPEED * (now() < useHs.getState().slowUntil ? TRAP_SLOW : 1)
}
/** May the teacher catch this player now? */
export function catchable(id: string) {
  const s = useHs.getState()
  return amSeeker() && s.phase === 'seek' && id !== s.seeker && !s.caught.includes(id)
}
/** The Flair is showing (teacher only) */
export const flairOn = () => amSeeker() && now() < useHs.getState().flairUntil

/** Where a round starts for us: the gate, spread out by our place in the room */
function startSpot(): [number, number, number] {
  const ids = [me(), ...Object.keys(useNet.getState().players)].filter(Boolean).sort() as string[]
  const i = Math.max(0, ids.indexOf(me()!))
  const [x, z] = mapPixelToWorld(...START_PX)
  return [x + (i - (ids.length - 1) / 2) * 2.2, CURB_HEIGHT + 1.2, z]
}

/** Back to the start for a new round (out of a building first, behind the loading screen) */
function toStart() {
  const p = startSpot()
  const travel = useTravel.getState()
  if (travel.map !== 'campus') travel.travel({ map: 'campus', title: 'Campus ENSA', position: p, yaw: 0 })
  else playerHit.lift = new THREE.Vector3(...p)
}

/** F: the teacher's Flair, or a student's pile of papers */
export function hsAbility() {
  const s = useHs.getState()
  if (!hsOn() || (s.phase !== 'hide' && s.phase !== 'seek')) return
  const t = now()
  if (amSeeker()) {
    if (s.phase !== 'seek' || t < s.flairReadyAt) return
    useHs.setState({ flairUntil: t + FLAIR_TIME, flairReadyAt: t + FLAIR_EVERY })
    sfx('windup')
    return
  }
  if (amCaught() || s.papers <= 0 || useTravel.getState().phase !== 'idle') return
  const p = playerHit.position
  const k = Math.floor(Math.random() * 1e9)
  const map = useTravel.getState().map
  useHs.setState({ papers: s.papers - 1, traps: [...s.traps, { key: `${me()}:${k}`, x: p.x, y: p.y, z: p.z, map }] })
  send({ t: 'trap', p: [p.x, p.y, p.z].map((v) => Math.round(v * 100) / 100), k, m: MAP_ORDER.indexOf(map) })
  sfx('click')
}

/** Every frame (HideSeekWorld): the teacher crossing a pile slows down; every game removes it */
export function crossTraps() {
  const s = useHs.getState()
  if (!s.traps.length || !s.seeker) return
  const seeker = s.seeker === me() ? { ...playerHit.position, map: useTravel.getState().map } : (() => {
    const r = remotes.get(s.seeker!)
    return r ? { x: r.pos.x, y: r.pos.y, z: r.pos.z, map: r.map } : null
  })()
  if (!seeker) return
  const hit = s.traps.find((t) => t.map === seeker.map && Math.hypot(t.x - seeker.x, t.z - seeker.z) < TRAP_RADIUS && Math.abs(t.y - seeker.y) < 1.5)
  if (!hit) return
  const out: Partial<HsState> = { traps: s.traps.filter((t) => t !== hit) }
  if (s.seeker === me()) {
    out.slowUntil = now() + TRAP_SLOW_TIME
    popup(playerHit.position.clone().setY(playerHit.position.y + 0.8), 'Copies !', 'status')
    sfx('hit')
  }
  useHs.setState(out)
}

const PHASES = new Set<HideSeekPhase>(['hide', 'seek', 'end', 'over'])
const ENDS = new Set<HideSeekEnd>(['all', 'time', 'left'])
/** Where the round is: only from the server (it has no 'from') */
function roundNews(msg: NetMessage, age = 0) {
  if (msg.from !== undefined || !rules().hideSeek || !PHASES.has(msg.phase as HideSeekPhase)) return
  const phase = msg.phase as HideSeekPhase
  const prev = useHs.getState()
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length <= 64).slice(0, 8) : [])
  const scores: Record<string, number> = {}
  if (msg.scores && typeof msg.scores === 'object') for (const [id, v] of Object.entries(msg.scores as Record<string, unknown>)) if (id.length <= 64 && num(v, 0, 1e4) !== null) scores[id] = v as number
  const seeker = typeof msg.seeker === 'string' && msg.seeker.length <= 64 ? msg.seeker : null
  const round = num(msg.round, 0, 64) ?? 0
  const caught = ids(msg.caught)
  const left = num(msg.left, 0, 600_000) ?? 0
  const newRound = phase === 'hide' && (prev.phase !== 'hide' || prev.round !== round)
  useHs.setState({
    phase,
    round,
    rounds: num(msg.rounds, 0, 64) ?? 0,
    seeker,
    caught,
    scores,
    reason: ENDS.has(msg.reason as HideSeekEnd) ? (msg.reason as HideSeekEnd) : null,
    endsAt: now() + left / 1000 - age,
    ...(newRound ? { traps: [], papers: HIDE_SEEK.trapsPerRound, flairReadyAt: 0, flairUntil: 0, slowUntil: 0 } : {}),
  })
  const id = me()
  if (newRound) {
    toStart()
    if (seeker === id) useUi.getState().showAlert('Tu es le prof', 'Compte jusqu’à 25… puis attrape-les tous', '👨‍🏫', 4)
    else useUi.getState().showAlert('Cache-toi !', 'Le prof compte jusqu’à 25', '🙈', 4)
  }
  if (phase === 'seek' && prev.phase === 'hide') useUi.getState().showAlert(seeker === id ? 'À toi de chercher' : 'Le prof arrive…', '', seeker === id ? '🔦' : '🤫', 2)
  if (id && caught.includes(id) && !prev.caught.includes(id)) useUi.getState().showAlert('Attrapé !', 'Tu es invisible jusqu’à la fin de la manche', '🫣', 3)
}

onNet((msg) => {
  switch (msg.t) {
    case 'welcome':
      useHs.setState({ ...EMPTY })
      break
    case 'hs':
      roundNews(msg)
      break
    // Another student's pile of papers (the server checked it)
    case 'trap': {
      const p = vec3(msg.p)
      const m = num(msg.m, 0, MAP_ORDER.length - 1)
      if (!p || !msg.from || m === null || !rules().hideSeek) break
      const s = useHs.getState()
      const key = `${msg.from}:${msg.k}`
      if (s.traps.some((t) => t.key === key) || s.traps.length >= 40) break
      useHs.setState({ traps: [...s.traps, { key, x: p[0], y: p[1], z: p[2], map: MAP_ORDER[Math.floor(m)] as MapId }] })
      break
    }
  }
})

// The first round may have started before this code loaded
if (lastSeen.hs) roundNews(lastSeen.hs, now() - (lastSeen.hsAt ?? now()))

if (import.meta.env.DEV) Object.assign(window, { __hs: useHs })
