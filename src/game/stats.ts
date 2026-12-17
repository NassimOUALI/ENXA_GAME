import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { bought } from './achievements'
import { playerHit, useCombat } from './combat'
import { closestTarget, cooldownOf, dhGain, enemyStatusOf, targetsNear, type EnemyFx } from './effects'
import { useUi } from './ui'
import { isUnlocked } from './progress'
import { deploy } from './deployed'
import { useItems, type Effect, type Item, type Slot, type StatId } from './items'
import { perkBonus } from './perks'
import { track } from './telemetry'

// The student's wallet, energy, stress, bag and equipment, and the effects of what they eat or wear.
// Health stays in combat.ts (useCombat); everything here is saved in the browser between visits.

const START_DH = 50
const ENERGY_MAX = 100 // before the item data loads
const STRESS_MAX = 100
const BAG_SLOTS = 12 // stacks the bag holds before any backpack
const SPRINT_COST = 14 // energy per second while sprinting
const ENERGY_REGEN = 9 // per second, once REGEN_DELAY has passed since energy was last spent
const REGEN_DELAY = 0.5 // s
const SPRINT_AGAIN_AT = 20 // after running out, no sprinting until energy is back to this

// When energy was last spent (sprinting, punching), and whether it ran out
let spentAt = -Infinity
let exhausted = false

/** Sprinting needs energy, and after running dry it has to come back up to SPRINT_AGAIN_AT */
export function canSprint() {
  return !exhausted && usePlayer.getState().energy > 0
}

/** Spends energy on an action (a punch). False, and nothing spent, if there isn't enough. */
export function spendEnergy(amount: number) {
  const e = usePlayer.getState().energy
  if (e < amount) return false
  usePlayer.setState({ energy: e - amount })
  spentAt = now()
  return true
}
const STRESS_DECAY = 0.8 // per second
/** Stress at 100: Burnout, every stat -30% for this long (s); stress then drops back to BURNOUT_AFTER */
const BURNOUT_TIME = 15
const BURNOUT_AFTER = 60
const BURNOUT_STATS = new Set<StatId>(['attack', 'defense', 'speed', 'focus', 'luck', 'knowledge'])
/** m: how far an item aimed at an enemy reaches */
const ITEM_RANGE = 12
export const STRESS_PER_HIT = 6

type Buff = { item: string; stat: StatId; value: number; mode: 'flat' | 'percent'; until: number }
type OverTime = { item: string; stat: StatId; perSecond: number; until: number }
type Status = { item: string; name: string; until: number }
export type Toast = { id: number; text: string; color: string }

type PlayerState = {
  dh: number
  energy: number
  stress: number
  /** item id -> how many */
  bag: Record<string, number>
  equipped: Partial<Record<Slot, string>>
  /** Lockers already emptied (ids), so they pay out only once */
  lockers: string[]
  // Not saved: timed effects and messages
  buffs: Buff[]
  overTime: OverTime[]
  statuses: Status[]
  cooldowns: Record<string, number>
  toasts: Toast[]

  earnDH: (amount: number, reason?: string) => void
  /** Spend if there is enough; returns whether it was paid */
  spendDH: (amount: number) => boolean
  buy: (item: Item) => string | null
  use: (id: string) => string | null
  /** Health just dropped under 20%: uses an auto_use item for that from the bag (Stop-Loss Order) */
  lowHp: () => void
  equip: (id: string) => string | null
  unequip: (slot: Slot) => string | null
  /** Called every frame by the player: drains energy while sprinting, runs timed effects */
  tick: (dt: number, sprinting: boolean) => void
  toast: (text: string, color?: string) => void
  openLocker: (id: string, amount: number) => boolean
}

const now = () => performance.now() / 1000
let toastId = 0

/** Base values while the item data is still loading */
const FALLBACK_BASE: Partial<Record<StatId, number>> = { speed: 5, hp: 100, energy: 100, attack: 10, defense: 5 }

/**
 * Base value of a stat from the item data, plus what is equipped, active buffs and this run's
 * perks. For hp and energy this is the maximum (passive "hp" on gear raises max health).
 */
export function stat(id: StatId): number {
  const data = useItems.getState().data
  const base = (data?.student_stats[id]?.base ?? FALLBACK_BASE[id] ?? 0) + perkBonus(id)
  const s = usePlayer.getState()
  let flat = 0
  let percent = 0
  const add = (e: { value: number; mode?: string }) => (e.mode === 'percent' ? (percent += e.value) : (flat += e.value))
  for (const id2 of Object.values(s.equipped)) {
    const item = itemOf(id2)
    for (const e of item?.effects ?? []) if (e.type === 'passive' && e.stat === id) add(e)
    // A weapon's own stats (attack...) count while it is held
    const v = item?.stats?.[id]
    if (typeof v === 'number') flat += v
  }
  const t = now()
  for (const b of s.buffs) if (b.stat === id && b.until > t) add(b)
  const burnout = BURNOUT_STATS.has(id) && s.statuses.some((x) => x.name === 'burnout' && x.until > t)
  return (base + flat) * (1 + percent / 100) * (burnout ? 0.7 : 1)
}

/** Ratio of a stat to its base (1 = unchanged), e.g. for movement speed */
export const statRatio = (id: StatId) => {
  const base = useItems.getState().data?.student_stats[id]?.base ?? 1
  return stat(id) / (base || 1)
}

export function itemOf(id: string | undefined) {
  return id ? useItems.getState().byId[id] : undefined
}

/** Stacks the bag holds: the base plus every equipped item's inventory_slots */
export function bagCapacity(equipped: Partial<Record<Slot, string>> = usePlayer.getState().equipped) {
  let n = BAG_SLOTS
  for (const id of Object.values(equipped)) for (const e of itemOf(id)?.effects ?? []) if (e.type === 'utility' && e.action === 'inventory_slots') n += e.value
  return n
}

/** Stacks the bag uses */
/** What an item costs, with the gear's shop_discount (The Golden Ledger: -20%) */
export function priceOf(item: Item) {
  let off = 0
  for (const id of Object.values(usePlayer.getState().equipped)) for (const e of itemOf(id)?.effects ?? []) if (e.type === 'utility' && e.action === 'shop_discount') off += e.value
  return Math.max(0, Math.round(item.price * (1 - Math.min(90, off) / 100)))
}

export function bagUsed(bag: Record<string, number>) {
  let n = 0
  for (const [id, count] of Object.entries(bag)) n += Math.ceil(count / Math.max(1, itemOf(id)?.max_stack ?? 1))
  return n
}

export const usePlayer = create<PlayerState>()(
  persist(
    (set, get) => {
      /** An item used on enemies: the closest one (target enemy) or all round the student (area) */
      const onEnemies = (e: Effect, damage: number, fx: EnemyFx[]) => {
        const at = playerHit.position
        const hit = e.target === 'area' ? targetsNear(at, e.radius ?? 4) : [closestTarget(at, ITEM_RANGE)].filter((x) => !!x)
        for (const tg of hit) tg!.hit(damage, at, damage ? 5 : 0, false, undefined, fx)
        return hit.length
      }
      const applyNow = (item: Item, e: Effect) => {
        const t = now()
        // Things put down where the student stands (Arduino Turret, Scaffold Kit)
        if (e.type === 'utility' && (e.action === 'spawn_turret' || e.action === 'spawn_platform')) {
          deploy(e, playerHit.position)
          return
        }
        // Effects that land on enemies
        if (e.target === 'enemy' || e.target === 'area') {
          const st = enemyStatusOf(e.status)
          let n = -1
          if (e.type === 'damage' && !e.trigger) n = onEnemies(e, Math.round(e.value), [])
          else if (e.type === 'damage_over_time') n = onEnemies(e, 0, [{ s: 'dot', d: e.duration, v: e.value }])
          else if (e.type === 'debuff_enemy' && e.stat === 'defense') n = onEnemies(e, 0, [{ s: 'weak', d: e.duration, v: Math.abs(e.value) }])
          else if (e.type === 'status' && st) n = onEnemies(e, 0, [{ s: st, d: e.duration, v: e.value }])
          if (n === 0) get().toast('Aucun ennemi assez proche', 'var(--yellow)')
          return
        }
        if (!e.stat && e.type !== 'status') return
        switch (e.type) {
          case 'restore':
            if (e.stat === 'hp') {
              const c = useCombat.getState()
              useCombat.setState({ hp: Math.min(c.maxHp, Math.max(0, c.hp + e.value)) })
            } else if (e.stat === 'energy') set({ energy: clamp(get().energy + e.value, 0, energyMax()) })
            else if (e.stat === 'stress') set({ stress: clamp(get().stress + e.value, 0, STRESS_MAX) })
            else if (e.stat === 'dh') get().earnDH(e.value)
            break
          case 'restore_over_time':
            set({ overTime: [...get().overTime, { item: item.id, stat: e.stat!, perSecond: e.value / Math.max(0.1, e.duration), until: t + e.duration }] })
            break
          case 'buff':
            // The same item does not stack: it refreshes the duration
            set({
              buffs: [...get().buffs.filter((b) => !(b.item === item.id && b.stat === e.stat)), { item: item.id, stat: e.stat!, value: e.value, mode: e.mode ?? 'flat', until: t + e.duration }],
            })
            break
          case 'on_hit':
            // Stop-Loss Order: heals a % of max health when it goes off
            if (e.action === 'restore' && e.stat === 'hp') {
              const c = useCombat.getState()
              const gain = e.mode === 'percent' ? (c.maxHp * e.value) / 100 : e.value
              useCombat.setState({ hp: Math.min(c.maxHp, Math.max(1, Math.round(c.hp + gain))) })
            }
            break
          case 'status':
            set({ statuses: [...get().statuses.filter((s) => !(s.item === item.id && s.name === e.status)), { item: item.id, name: e.status ?? 'status', until: t + e.duration }] })
            break
        }
      }

      return {
        dh: START_DH,
        energy: ENERGY_MAX,
        stress: 0,
        bag: {},
        equipped: {},
        lockers: [],
        buffs: [],
        overTime: [],
        statuses: [],
        cooldowns: {},
        toasts: [],

        earnDH: (amount, reason) => {
          const n = Math.round(amount > 0 ? dhGain(amount) : amount)
          if (!n) return
          set({ dh: get().dh + n })
          get().toast(`+${n} DH${reason ? ` · ${reason}` : ''}`, 'var(--yellow)')
        },
        spendDH: (amount) => {
          if (get().dh < amount) return false
          set({ dh: get().dh - amount })
          return true
        },
        buy: (item) => {
          const s = get()
          if (!isUnlocked(item.unlock)) return 'Pas encore débloqué'
          const price = priceOf(item)
          if (s.dh < price) return 'Pas assez de DH'
          const have = s.bag[item.id] ?? 0
          if (!item.stackable && (have > 0 || Object.values(s.equipped).includes(item.id))) return 'Tu en as déjà un'
          if (have >= item.max_stack * 20) return 'Tu en as assez'
          const bag = { ...s.bag, [item.id]: have + 1 }
          if (bagUsed(bag) > bagCapacity()) return 'Ton sac est plein'
          set({ dh: s.dh - price, bag })
          get().toast(`${item.name} acheté · -${price} DH`, '#64d2ff')
          track('buy', { item: item.id, shop: item.shop, price })
          bought(item.id, item.shop)
          return null
        },
        use: (id) => {
          const s = get()
          const item = itemOf(id)
          if (!item || !s.bag[id]) return null
          if (item.slot) return get().equip(id)
          if (useCombat.getState().down) return 'Tu es K.O.'
          const t = now()
          if ((s.cooldowns[id] ?? 0) > t) return `Attends ${Math.ceil(s.cooldowns[id] - t)} s`
          const bag = { ...s.bag, [id]: s.bag[id] - 1 }
          if (bag[id] <= 0) delete bag[id]
          set({ bag, cooldowns: { ...s.cooldowns, [id]: t + cooldownOf(item.cooldown ?? 0) } })
          for (const e of item.effects) applyNow(item, e)
          get().toast(`${item.name} utilisé`, 'var(--green)')
          return null
        },
        lowHp: () => {
          const s = get()
          const id = Object.keys(s.bag).find((k) => {
            const item = itemOf(k)
            return item?.auto_use && item.effects.some((e) => e.trigger === 'hp_below_20_percent')
          })
          if (!id) return
          const c = useCombat.getState()
          if (c.down || c.hp <= 0 || c.hp >= c.maxHp * 0.2) return
          get().use(id)
        },
        equip: (id) => {
          const s = get()
          const item = itemOf(id)
          if (!item?.slot || !s.bag[id]) return null
          const bag = { ...s.bag, [id]: s.bag[id] - 1 }
          if (bag[id] <= 0) delete bag[id]
          const previous = s.equipped[item.slot]
          if (previous) bag[previous] = (bag[previous] ?? 0) + 1
          set({ bag, equipped: { ...s.equipped, [item.slot]: id } })
          get().toast(`${item.name} équipé`, 'var(--green)')
          return null
        },
        unequip: (slot) => {
          const s = get()
          const id = s.equipped[slot]
          if (!id) return null
          const equipped = { ...s.equipped }
          delete equipped[slot]
          const bag = { ...s.bag, [id]: (s.bag[id] ?? 0) + 1 }
          // Taking the backpack off must leave room for what it carried
          if (bagUsed(bag) > bagCapacity(equipped)) return 'Vide ton sac avant'
          set({ bag, equipped })
          return null
        },
        tick: (dt, sprinting) => {
          const s = get()
          const t = now()
          const maxEnergy = energyMax()
          // Never above the maximum (it drops when a perk or a piece of gear goes)
          let energy = Math.min(s.energy, maxEnergy)
          // Max health follows gear and perks: what is gained is added to health too
          const c = useCombat.getState()
          const maxHp = Math.max(1, Math.round(stat('hp')))
          if (maxHp !== c.maxHp) useCombat.setState({ maxHp, hp: c.down ? c.hp : clamp(c.hp + Math.max(0, maxHp - c.maxHp), 0, maxHp) })
          if (sprinting) {
            energy = Math.max(0, energy - SPRINT_COST * dt)
            spentAt = t
            if (energy === 0) exhausted = true
          } else if (t - spentAt >= REGEN_DELAY) energy = Math.min(maxEnergy, energy + ENERGY_REGEN * dt)
          if (exhausted && energy >= SPRINT_AGAIN_AT) exhausted = false
          let stress = clamp(s.stress - STRESS_DECAY * dt, 0, STRESS_MAX)
          // Burnout: stress hit 100. Every stat -30% for 15 s, then stress comes back down
          let statuses = s.statuses
          const burnt = statuses.find((x) => x.name === 'burnout')
          if (!burnt && s.stress >= STRESS_MAX - 0.01) {
            statuses = [...statuses, { item: 'stress', name: 'burnout', until: t + BURNOUT_TIME }]
            useUi.getState().showAlert('Burnout', 'Stress au max : -30 % sur tout pendant 15 s. Un thé à la menthe aide.', '🔥', 3)
          } else if (burnt && burnt.until <= t) stress = Math.min(stress, BURNOUT_AFTER)
          let hpGain = 0
          for (const o of s.overTime) {
            const step = o.perSecond * dt
            if (o.stat === 'energy') energy = clamp(energy + step, 0, maxEnergy)
            else if (o.stat === 'stress') stress = clamp(stress + step, 0, STRESS_MAX)
            else if (o.stat === 'hp') hpGain += step
          }
          if (hpGain) {
            const c = useCombat.getState()
            if (c.hp > 0) useCombat.setState({ hp: Math.min(c.maxHp, c.hp + hpGain) })
          }
          const patch: Partial<PlayerState> = { energy, stress }
          if (s.overTime.some((o) => o.until <= t)) patch.overTime = s.overTime.filter((o) => o.until > t)
          if (s.buffs.some((b) => b.until <= t)) patch.buffs = s.buffs.filter((b) => b.until > t)
          if (statuses !== s.statuses || statuses.some((b) => b.until <= t)) patch.statuses = statuses.filter((b) => b.until > t)
          set(patch)
        },
        toast: (text, color = '#fff') => {
          const id = ++toastId
          set({ toasts: [...get().toasts.slice(-3), { id, text, color }] })
          setTimeout(() => set({ toasts: get().toasts.filter((x) => x.id !== id) }), 2600)
        },
        openLocker: (id, amount) => {
          if (get().lockers.includes(id)) return false
          set({ lockers: [...get().lockers, id] })
          get().earnDH(amount, 'Casier')
          return true
        },
      }
    },
    {
      name: 'ensa-player',
      partialize: (s) => ({ dh: s.dh, energy: s.energy, stress: s.stress, bag: s.bag, equipped: s.equipped, lockers: s.lockers }),
    },
  ),
)

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v))
}

/** Most energy the student can have: 100, plus gear and perks */
export const energyMax = () => Math.max(1, Math.round(stat('energy')))
export const STRESS = { max: STRESS_MAX }

if (import.meta.env.DEV) (window as unknown as { __playerState: unknown }).__playerState = usePlayer
