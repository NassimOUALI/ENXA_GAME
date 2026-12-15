import { create } from 'zustand'
import type { Effect } from './items'
import { useTravel, type MapId } from './travel'

// What the student puts down from the bag: the Arduino Turret (shoots the nearest enemy it can
// see) and the Scaffold Kit (a platform that rises under the student). Drawn by Deployables.tsx.
// Only on this computer: other players don't see them.

export type Deployed =
  | { id: number; kind: 'turret'; map: MapId; x: number; y: number; z: number; until: number; damage: number; every: number }
  | { id: number; kind: 'platform'; map: MapId; x: number; y: number; z: number; until: number; height: number }

export const PLAYER_FEET = 0.9 // m from the student's centre down to their feet
export const RISE = 1.2 // s for a scaffold to go up (and down)

export const useDeployables = create<{ list: Deployed[] }>(() => ({ list: [] }))
let ids = 0

/** Put one down at the student's feet (p: the student's centre) */
export function deploy(e: Effect, p: { x: number; y: number; z: number }) {
  const map = useTravel.getState().map
  const until = performance.now() / 1000 + Math.max(1, e.duration)
  const base = { id: ++ids, map, x: p.x, y: p.y - PLAYER_FEET, z: p.z, until }
  const d: Deployed =
    e.action === 'spawn_turret'
      ? { ...base, kind: 'turret', damage: e.value, every: 1 / Math.max(0.2, e.fire_rate ?? 1) }
      : { ...base, kind: 'platform', height: e.value, until: until + RISE }
  // at most 3 of each at once: the oldest goes
  const same = useDeployables.getState().list.filter((o) => o.kind === d.kind)
  const drop = same.length >= 3 ? same[0].id : -1
  useDeployables.setState((s) => ({ list: [...s.list.filter((o) => o.id !== drop), d] }))
}

/** Take away what has run out, or what belongs to another map than this one */
export function prune(now: number) {
  const map = useTravel.getState().map
  const s = useDeployables.getState().list
  if (s.some((o) => o.until <= now || o.map !== map)) useDeployables.setState({ list: s.filter((o) => o.until > now && o.map === map) })
}
