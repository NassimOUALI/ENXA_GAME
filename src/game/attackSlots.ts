// Taking turns: at most MAX_ATTACKERS enemies go for the same student at once. The others circle at
// a distance (Enemy) until one of the attackers gives its place up: it was knocked out, the student
// got away from it, or it has had its turn while others were waiting. Bosses don't take part.
// Host side only (the host runs the enemies); a student is keyed by their player id, '' for our own.

export const MAX_ATTACKERS = 3
/** m: an enemy closer than this to its student needs a place to keep coming */
export const ENGAGE = 5.5
/** m: the ring the others wait on */
export const CIRCLE = 4.5
/** s an attacker keeps its place while others are waiting */
const TURN = 5
/** s it then waits before asking again, so a waiting one gets the place */
const REST = 2

type Place = { foe: string; since: number }
const attackers = new Map<number, Place>()
const waiting = new Map<number, string>()
/** When each enemy last gave its place up for someone else */
const restUntil = new Map<number, number>()

function count(foe: string) {
  let n = 0
  for (const p of attackers.values()) if (p.foe === foe) n++
  return n
}
function othersWaiting(foe: string, id: number) {
  for (const [k, f] of waiting) if (f === foe && k !== id) return true
  return false
}

/**
 * Called every frame by a living enemy: may it go for `foe` (distance `dist`) right now?
 * `busy`: mid-punch, so it keeps its place until the blow is over.
 */
export function mayAttack(id: number, foe: string, dist: number, now: number, busy: boolean): boolean {
  let place = attackers.get(id)
  // Its student changed, or got well away: the place is free again
  if (place && (place.foe !== foe || dist > ENGAGE + 3)) {
    attackers.delete(id)
    place = undefined
  }
  // Had its turn and others are waiting: step back for a moment
  if (place && !busy && now - place.since > TURN && othersWaiting(foe, id)) {
    attackers.delete(id)
    restUntil.set(id, now + REST)
    place = undefined
  }
  const near = dist < ENGAGE
  if (!place && near && now >= (restUntil.get(id) ?? 0) && count(foe) < MAX_ATTACKERS) {
    place = { foe, since: now }
    attackers.set(id, place)
  }
  if (!place && near) waiting.set(id, foe)
  else waiting.delete(id)
  return !!place
}

/** The enemy is down or gone: its place goes to someone else */
export function leaveAttack(id: number) {
  attackers.delete(id)
  waiting.delete(id)
  restUntil.delete(id)
}

/** Places taken right now (for tests) */
export const attackerCount = () => attackers.size

if (import.meta.env.DEV) (window as unknown as { __slots: unknown }).__slots = { attackers, waiting }
