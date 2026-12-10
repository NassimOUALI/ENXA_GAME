import * as THREE from 'three'
import { create } from 'zustand'
import { stat, STRESS_PER_HIT, usePlayer } from './stats'

// Player stats used in fights (base values from student_stats in docs/03_items.json)
export const PLAYER_STATS = { hp: 100, attack: 10, defense: 5 }

type CombatState = {
  hp: number
  maxHp: number
  /** performance.now() / 1000 of the last hit taken (for the red flash) */
  hurtAt: number
  hurt: (damage: number) => void
  reset: () => void
}

export const useCombat = create<CombatState>((set, get) => ({
  hp: PLAYER_STATS.hp,
  maxHp: PLAYER_STATS.hp,
  hurtAt: -Infinity,
  hurt: (damage) => {
    // Defense (base + equipment + buffs) is taken off each hit; every hit adds stress
    const taken = Math.max(1, Math.round(damage - stat('defense')))
    set({ hp: Math.max(0, get().hp - taken), hurtAt: performance.now() / 1000 })
    const p = usePlayer.getState()
    usePlayer.setState({ stress: Math.min(100, p.stress + STRESS_PER_HIT) })
  },
  reset: () => set({ hp: get().maxHp }),
}))

/** Something the player's strikes can hit. Enemies add themselves while alive. */
export type Target = {
  position: THREE.Vector3
  hit: (damage: number, from: THREE.Vector3) => void
}
export const targets = new Set<Target>()

const _to = new THREE.Vector3()
/**
 * A melee strike from origin toward forward: hits every target within reach and in front
 * (within about 70 degrees either side). Returns how many were hit.
 */
export function strike(origin: THREE.Vector3, forward: THREE.Vector3, damage: number, reach = 1.8) {
  let count = 0
  for (const t of targets) {
    _to.subVectors(t.position, origin).setY(0)
    const d = _to.length()
    if (d > reach || Math.abs(t.position.y - origin.y) > 1.5) continue
    if (d > 0.3 && _to.divideScalar(d).dot(forward) < 0.35) continue
    t.hit(damage, origin)
    count++
  }
  return count
}

if (import.meta.env.DEV) (window as unknown as { __combat: unknown }).__combat = { useCombat, targets, strike }
