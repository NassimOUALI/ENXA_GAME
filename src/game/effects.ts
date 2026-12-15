import * as THREE from 'three'
import { targets, type Target } from './combat'
import { itemOf, stat, usePlayer } from './stats'

// What the items you pay for do in a fight: the weapon's on-hit statuses, critical hits, the
// passive stats on gear (crit_chance, lifesteal, dh_gain, damage_dealt, damage_taken,
// cooldown_reduction), and the statuses that land on enemies (stun, slow, armour break...).

/** A status put on an enemy. Durations in s; v: strength (slow %, extra damage % taken, damage/s) */
export type EnemyFx = { s: EnemyStatus; d: number; v?: number }
export type EnemyStatus = 'stun' | 'shock' | 'knockdown' | 'freeze' | 'root' | 'slow' | 'confused' | 'armor_break' | 'weak' | 'dot'
export const ENEMY_STATUSES = new Set<EnemyStatus>(['stun', 'shock', 'knockdown', 'freeze', 'root', 'slow', 'confused', 'armor_break', 'weak', 'dot'])
/** Can't move or attack while one of these lasts */
export const HOLDS = new Set<EnemyStatus>(['stun', 'shock', 'knockdown', 'freeze'])
/** What each status shows over the enemy when it lands */
export const FX_LABELS: Record<EnemyStatus, string> = {
  stun: 'Étourdi',
  shock: 'Électrocuté',
  knockdown: 'Renversé',
  freeze: 'Gelé',
  root: 'Bloqué',
  slow: 'Ralenti',
  confused: 'Confus',
  armor_break: 'Armure brisée',
  weak: 'Défense -',
  dot: 'Infecté',
}
const DEFAULT_V: Partial<Record<EnemyStatus, number>> = { slow: 40, armor_break: 30, weak: 40 }
/** Limits for statuses that come over the network */
export const FX_MAX_DURATION = 15
export const FX_MAX_V = 100
/** Set while a coin from the Coin Launcher lands, so a co-op hit is sent as a ranged one */
export const hitContext = { ranged: false }

/** Points of a passive stat that isn't one of the student's base stats (crit_chance, lifesteal...) */
export function passive(name: string) {
  let n = 0
  for (const id of Object.values(usePlayer.getState().equipped)) for (const e of itemOf(id)?.effects ?? []) if (e.type === 'passive' && e.stat === name) n += e.value
  return n
}

/** % chance to dodge a hit completely: dodge_window, less with heavy gear (dodge_distance < 0) */
export const dodgeChance = () => Math.min(60, Math.max(0, passive('dodge_window') * (1 + passive('dodge_distance') / 100)))
/** Share of the push from a hit the student still gets: knockback_resistance and stun_resistance (at most -90%) */
export const pushFactor = () => Math.max(0.1, (1 - Math.min(90, passive('knockback_resistance')) / 100) * (1 - Math.min(90, passive('stun_resistance')) / 100))
/** % of the damage taken that comes back as DH (convert_damage_to_dh) */
export function convertToDh() {
  let n = 0
  for (const id of Object.values(usePlayer.getState().equipped)) for (const e of itemOf(id)?.effects ?? []) if (e.action === 'convert_damage_to_dh') n += e.value
  return n
}
/** Whether the gear can save the student from a K.O. (cheat_death, once per wave) */
export function hasCheatDeath() {
  for (const id of Object.values(usePlayer.getState().equipped)) for (const e of itemOf(id)?.effects ?? []) if (e.type === 'passive' && e.action === 'cheat_death') return true
  return false
}

/** Whether the student has a status from something they used (shield, invulnerable, aggro_up...) */
export function hasStatus(name: string) {
  const t = performance.now() / 1000
  return usePlayer.getState().statuses.some((s) => s.name === name && s.until > t)
}

/** % chance of a critical hit: gear (crit_chance), plus Focus (50 base: 5%) and Luck */
export const critChance = () => passive('crit_chance') + stat('focus') / 10 + stat('luck') / 5
/** On-hit chances grow with Luck (+10 luck: x1.2) */
const luckFactor = () => 1 + stat('luck') / 50
export const CRIT = 1.5

/**
 * One of the student's blows: final damage (gear's damage_dealt, crits) and the statuses the
 * held weapon may put on what it hits.
 */
export function rollHit(base: number): { damage: number; crit: boolean; fx: EnemyFx[] } {
  const crit = Math.random() * 100 < critChance()
  const damage = Math.round(base * (1 + passive('damage_dealt') / 100) * (crit ? CRIT : 1))
  const fx: EnemyFx[] = []
  const weapon = itemOf(usePlayer.getState().equipped.weapon)
  for (const e of weapon?.effects ?? []) {
    if (e.type !== 'on_hit' || !e.status || !ENEMY_STATUSES.has(e.status as EnemyStatus)) continue
    if (Math.random() < (e.chance ?? 1) * luckFactor()) fx.push({ s: e.status as EnemyStatus, d: e.duration, v: e.value ?? DEFAULT_V[e.status as EnemyStatus] })
  }
  return { damage, crit, fx }
}

/** After a blow lands: lifesteal heals a share of the damage dealt */
export function afterHit(dealt: number, heal: (hp: number) => void) {
  const ls = passive('lifesteal')
  if (ls > 0 && dealt > 0) heal((dealt * ls) / 100)
}

/** DH earned, with the gear's dh_gain */
export const dhGain = (amount: number) => amount * (1 + passive('dh_gain') / 100)
/** An item's cooldown, shortened by cooldown_reduction (at most -75%) */
export const cooldownOf = (s: number) => s * (1 - Math.min(75, passive('cooldown_reduction')) / 100)
/** Damage the student takes, raised or lowered by gear (damage_taken) and the shield status */
export function damageTakenFactor() {
  let f = 1 + passive('damage_taken') / 100
  if (hasStatus('shield')) f *= 0.5
  return Math.max(0, f)
}

/** Default strength of a status, when the item data doesn't say */
export const fxValue = (s: EnemyStatus, v?: number) => v ?? DEFAULT_V[s]

const _d = new THREE.Vector3()
/** Every target within `radius` of `at` (on about the same level) */
export function targetsNear(at: THREE.Vector3, radius: number): Target[] {
  const out: Target[] = []
  for (const t of targets) {
    _d.subVectors(t.position, at)
    if (Math.hypot(_d.x, _d.z) <= radius && Math.abs(_d.y) < 3) out.push(t)
  }
  return out
}
/** The closest target within range, or none */
export function closestTarget(at: THREE.Vector3, range: number): Target | null {
  let best: Target | null = null
  let bestD = range
  for (const t of targets) {
    const d = t.position.distanceTo(at)
    if (d < bestD) {
      best = t
      bestD = d
    }
  }
  return best
}

/** Status name in an item -> what it does to an enemy */
export function enemyStatusOf(name: string | undefined): EnemyStatus | null {
  return name && ENEMY_STATUSES.has(name as EnemyStatus) ? (name as EnemyStatus) : null
}
