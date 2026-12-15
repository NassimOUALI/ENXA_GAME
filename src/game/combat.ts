import * as THREE from 'three'
import { create } from 'zustand'
import { popup, sfx, shake, slowMo } from './fx'
import { online } from './net'
import { convertToDh, damageTakenFactor, dodgeChance, hasCheatDeath, hasStatus, pushFactor, type EnemyFx } from './effects'
import { sheltered } from './pause'
import { stat, STRESS_PER_HIT, usePlayer } from './stats'

// Player stats used in fights (base values from student_stats in docs/03_items.json)
export const PLAYER_STATS = { hp: 100, attack: 10, defense: 5 }

type CombatState = {
  hp: number
  maxHp: number
  /** performance.now() / 1000 of the last hit taken (for the red flash) */
  hurtAt: number
  /**
   * Knocked out and lying on the ground (not in PvP, where you respawn at once): can't move, fight
   * or be hurt until a teammate revives you or the run ends (see run.ts and Revive)
   */
  down: boolean
  /**
   * from: where the blow came from (pushes the student away from it).
   * knock: push speed in m/s (4.5 by default); pierce: ignore defense (PvP hits are already balanced);
   * by: what hit (enemy kind, boss, 'pvp'), for the stats when it knocks the student out
   */
  hurt: (damage: number, from?: THREE.Vector3, opts?: { knock?: number; pierce?: boolean; by?: string }) => void
  reset: () => void
}

export const useCombat = create<CombatState>((set, get) => ({
  hp: PLAYER_STATS.hp,
  maxHp: PLAYER_STATS.hp,
  hurtAt: -Infinity,
  down: false,
  hurt: (damage, from, opts) => {
    // Nobody hurts a student who is in a menu (except in PvP), or who is already down
    if (sheltered() || get().down) return
    // Mid-roll: untouchable. Right as it started: a perfect dodge (see dodgeRoll)
    const sinceRoll = performance.now() / 1000 - dodgeRoll.at
    if (sinceRoll < ROLL.time) {
      if (sinceRoll < ROLL.perfect && !dodgeRoll.perfect) {
        dodgeRoll.perfect = true
        dodgeRoll.finisherUntil = performance.now() / 1000 + ROLL.finisherFor
        popup(playerHit.position, 'Esquive parfaite !', 'crit')
        // Solo only: slowing one screen in a shared game would only desync it from the others
        if (!online()) slowMo(0.4, 0.4)
      } else popup(playerHit.position, 'Esquivé', 'hit')
      return
    }
    // Invulnerable (an item): nothing gets through
    if (hasStatus('invulnerable')) {
      popup(playerHit.position, 'Bloqué', 'hit')
      return
    }
    // Gear with dodge_window: a chance to dodge it completely (not in PvP, where hits are balanced)
    if (!opts?.pierce && Math.random() * 100 < dodgeChance()) {
      popup(playerHit.position, 'Esquivé', 'hit')
      return
    }
    // Defense (base + equipment + buffs) is taken off each hit, then gear (damage_taken) and a
    // shield change what is left; every hit adds stress
    const taken = Math.max(1, Math.round((opts?.pierce ? damage : damage - stat('defense')) * damageTakenFactor()))
    let hp = Math.max(0, get().hp - taken)
    // The Legendary Keystone (cheat_death): once per wave, a blow that would knock out leaves 1 HP
    if (hp === 0 && !opts?.pierce && !cheatDeath.used && hasCheatDeath()) {
      cheatDeath.used = true
      hp = 1
      popup(playerHit.position, 'Sauvé !', 'hit')
    }
    set({ hp, hurtAt: performance.now() / 1000 })
    // The Golden Ledger (convert_damage_to_dh): part of the damage taken comes back as DH
    const back = (convertToDh() * taken) / 100
    if (back >= 0.5) usePlayer.getState().earnDH(back, 'Golden Ledger')
    // Health under 20%: a Stop-Loss Order in the bag goes off by itself
    if (hp > 0 && hp < get().maxHp * 0.2) usePlayer.getState().lowHp()
    lastBlow.by = opts?.by ?? 'unknown'
    sfx('hurt')
    shake(0.45)
    popup(playerHit.position, `-${taken}`, 'hurt')
    if (from) playerHit.knock.subVectors(playerHit.position, from).setY(0).normalize().multiplyScalar((opts?.knock ?? 4.5) * pushFactor())
    const p = usePlayer.getState()
    usePlayer.setState({ stress: Math.min(100, p.stress + STRESS_PER_HIT) })
  },
  reset: () => set({ hp: get().maxHp, down: false }),
}))

/**
 * The dodge roll (started by Player): ~4 m in `time` s, untouchable meanwhile, costs energy, then a
 * cooldown. A blow that would have landed in its first `perfect` s is a perfect dodge: the next
 * hit within `finisherFor` s is a free heavy finisher.
 */
export const ROLL = { distance: 4, time: 0.35, energy: 20, cooldown: 0.8, perfect: 0.15, finisherFor: 3 }
export const dodgeRoll = { at: -Infinity, perfect: false, finisherUntil: -Infinity }

/** cheat_death's one charge per wave (Waves gives it back when a new wave starts) */
export const cheatDeath = { used: false }

/** What hit the student last (see `hurt`'s `by`) */
export const lastBlow = { by: '' }

/** The student's side of a hit: where they are (set by Player), the push they get (read by Player), and
 * `lift`: a spot to put them on at once (on top of a Scaffold Kit) */
export const playerHit = { position: new THREE.Vector3(), knock: new THREE.Vector3(), lift: null as THREE.Vector3 | null }

/** Something the player's strikes can hit. Enemies add themselves while alive. */
export type Target = {
  position: THREE.Vector3
  /** Another student (PvP): turrets and the like leave them alone */
  player?: boolean
  /**
   * knock: push speed in m/s; heavy: the last hit of a combo; by: the co-op player who hit (none =
   * us); fx: statuses the blow puts on it (stun, slow...); crit: a critical hit (shown bigger)
   */
  hit: (damage: number, from: THREE.Vector3, knock: number, heavy: boolean, by?: string, fx?: EnemyFx[], crit?: boolean) => void
}
export const targets = new Set<Target>()

const _to = new THREE.Vector3()
/**
 * A melee strike from origin toward forward: hits every target within reach and in front
 * (anything in the front half). Returns how many were hit.
 */
export function strike(origin: THREE.Vector3, forward: THREE.Vector3, damage: number, reach = 1.8, knock = 4, heavy = false, minDot = 0, fx?: EnemyFx[], crit?: boolean) {
  let count = 0
  for (const t of targets) {
    _to.subVectors(t.position, origin).setY(0)
    const d = _to.length()
    if (d > reach || Math.abs(t.position.y - origin.y) > 1.5) continue
    if (d > 0.5 && _to.divideScalar(d).dot(forward) < minDot) continue // front half by default; -1: all around
    t.hit(damage, origin, knock, heavy, undefined, fx, crit)
    count++
  }
  return count
}

const _c = new THREE.Vector3()
/**
 * The target the crosshair is on: seen from the camera, within `angle` (radians, sideways) of the
 * crosshair, between minT and maxT along the camera ray. The one closest to the crosshair wins.
 * Null if the crosshair is on nothing.
 */
export function targetOnRay(origin: THREE.Vector3, dir: THREE.Vector3, minT: number, maxT: number, angle = 0.22) {
  let best: Target | null = null
  let bestOff = Infinity
  const limit = Math.tan(angle)
  for (const t of targets) {
    _c.subVectors(t.position, origin)
    const along = _c.dot(dir)
    if (along < minT || along > maxT) continue
    _c.addScaledVector(dir, -along) // offset from the ray to the target's centre
    const off = Math.hypot(_c.x, _c.z) / along
    if (off > limit || Math.abs(_c.y) > 1.3) continue
    if (off < bestOff) {
      best = t
      bestOff = off
    }
  }
  return best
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

if (import.meta.env.DEV) (window as unknown as { __combat: unknown }).__combat = { useCombat, targets, strike, dodgeRoll }
