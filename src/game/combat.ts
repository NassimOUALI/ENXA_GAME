import * as THREE from 'three'
import { create } from 'zustand'
import { popup, sfx, shake } from './fx'
import { stat, STRESS_PER_HIT, usePlayer } from './stats'

// Player stats used in fights (base values from student_stats in docs/03_items.json)
export const PLAYER_STATS = { hp: 100, attack: 10, defense: 5 }

type CombatState = {
  hp: number
  maxHp: number
  /** performance.now() / 1000 of the last hit taken (for the red flash) */
  hurtAt: number
  /** from: where the blow came from (pushes the student away from it) */
  hurt: (damage: number, from?: THREE.Vector3) => void
  reset: () => void
}

export const useCombat = create<CombatState>((set, get) => ({
  hp: PLAYER_STATS.hp,
  maxHp: PLAYER_STATS.hp,
  hurtAt: -Infinity,
  hurt: (damage, from) => {
    // Defense (base + equipment + buffs) is taken off each hit; every hit adds stress
    const taken = Math.max(1, Math.round(damage - stat('defense')))
    set({ hp: Math.max(0, get().hp - taken), hurtAt: performance.now() / 1000 })
    sfx('hurt')
    shake(0.45)
    popup(playerHit.position, `-${taken}`, 'hurt')
    if (from) playerHit.knock.subVectors(playerHit.position, from).setY(0).normalize().multiplyScalar(4.5)
    const p = usePlayer.getState()
    usePlayer.setState({ stress: Math.min(100, p.stress + STRESS_PER_HIT) })
  },
  reset: () => set({ hp: get().maxHp }),
}))

/** The student's side of a hit: where they are (set by Player) and the push they get (read by Player) */
export const playerHit = { position: new THREE.Vector3(), knock: new THREE.Vector3() }

/** Something the player's strikes can hit. Enemies add themselves while alive. */
export type Target = {
  position: THREE.Vector3
  /** knock: push speed in m/s; heavy: the last hit of a combo */
  hit: (damage: number, from: THREE.Vector3, knock: number, heavy: boolean) => void
}
export const targets = new Set<Target>()

const _to = new THREE.Vector3()
/**
 * A melee strike from origin toward forward: hits every target within reach and in front
 * (within about 70 degrees either side). Returns how many were hit.
 */
export function strike(origin: THREE.Vector3, forward: THREE.Vector3, damage: number, reach = 1.8, knock = 4, heavy = false) {
  let count = 0
  for (const t of targets) {
    _to.subVectors(t.position, origin).setY(0)
    const d = _to.length()
    if (d > reach || Math.abs(t.position.y - origin.y) > 1.5) continue
    if (d > 0.3 && _to.divideScalar(d).dot(forward) < 0.35) continue
    t.hit(damage, origin, knock, heavy)
    count++
  }
  return count
}

/** The closest target within range roughly in front of forward (for aiming the punch), or null */
export function nearestTarget(origin: THREE.Vector3, forward: THREE.Vector3, range = 3.2, minDot = 0.1) {
  let best: Target | null = null
  let bestD = range
  for (const t of targets) {
    _to.subVectors(t.position, origin).setY(0)
    const d = _to.length()
    if (d > bestD || Math.abs(t.position.y - origin.y) > 1.5) continue
    if (d > 0.3 && _to.divideScalar(d).dot(forward) < minDot) continue
    best = t
    bestD = d
  }
  return best
}

if (import.meta.env.DEV) (window as unknown as { __combat: unknown }).__combat = { useCombat, targets, strike }
