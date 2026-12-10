import { create } from 'zustand'

// The shop and item data, read at runtime from data/items.json (a copy of docs/03_items.json made by
// `npm run items` before dev and build). Nothing about items is hard-coded: edit the JSON.

export type StatId = 'hp' | 'energy' | 'focus' | 'knowledge' | 'attack' | 'defense' | 'speed' | 'stress' | 'luck' | 'dh'
export type Slot = 'weapon' | 'offhand' | 'head' | 'body' | 'gadget' | 'accessory_1' | 'accessory_2'
export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary'

export type Effect = {
  type: 'restore' | 'restore_over_time' | 'buff' | 'debuff_enemy' | 'damage' | 'damage_over_time' | 'status' | 'passive' | 'on_hit' | 'utility'
  stat?: StatId | null
  status?: string
  value: number
  mode?: 'flat' | 'percent'
  duration: number // s; 0 = instant, -1 = while equipped / owned
  target?: 'self' | 'enemy' | 'area'
  element?: string
  chance?: number
  action?: string // utility: what it does, e.g. inventory_slots
  description?: string
}

export type Item = {
  id: string
  name: string
  branch: string
  category: string // consumable | equipment | ...
  rarity: Rarity
  price: number
  shop: string
  stackable: boolean
  max_stack: number
  slot: Slot | null
  description: string
  effects: Effect[]
  cooldown?: number
}

export type Shop = { id: string; name: string; keeper: string; branch: string; unlock: string; location: string }

export type ItemsData = {
  meta: { currency: string }
  student_stats: Record<StatId, { label: string; base: number; max: number; description?: string }>
  rarities: Record<Rarity, { color: string; drop_weight: number }>
  equipment_slots: Slot[]
  shops: Shop[]
  items: Item[]
}

type ItemsState = { data: ItemsData | null; byId: Record<string, Item>; error: string | null }

export const useItems = create<ItemsState>(() => ({ data: null, byId: {}, error: null }))

/** Fetch the item data once (called at start-up). */
export function loadItems() {
  if (useItems.getState().data) return
  fetch(`${import.meta.env.BASE_URL}data/items.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`items.json: HTTP ${r.status}`)
      return r.json() as Promise<ItemsData>
    })
    .then((data) => useItems.setState({ data, byId: Object.fromEntries(data.items.map((i) => [i.id, i])) }))
    .catch((e: Error) => useItems.setState({ error: e.message }))
}

/** Story flags that unlock shops; only the prologue is reached so far. */
export const UNLOCKED = new Set(['prologue_start'])

export const STAT_LABELS: Record<string, string> = {
  hp: 'Santé',
  energy: 'Énergie',
  focus: 'Concentration',
  knowledge: 'Savoir',
  attack: 'Attaque',
  defense: 'Défense',
  speed: 'Vitesse',
  stress: 'Stress',
  luck: 'Chance',
  dh: 'DH',
}

export const RARITY_LABELS: Record<string, string> = {
  common: 'commun',
  uncommon: 'peu commun',
  rare: 'rare',
  epic: 'épique',
  legendary: 'légendaire',
}

export const STATUS_LABELS: Record<string, string> = { aggro_up: 'Attire les ennemis', shield: 'Bouclier', invisible: 'Invisible', reveal: 'Révèle' }

/** One line per effect, for the shop and the inventory: "+30 Santé", "+20% Vitesse (30 s)" */
export function describeEffect(e: Effect): string {
  const label = e.stat ? STAT_LABELS[e.stat] ?? e.stat : ''
  const amount = `${e.value > 0 ? '+' : ''}${e.value}${e.mode === 'percent' ? '%' : ''}`
  const time = e.duration > 0 ? ` (${e.duration} s)` : ''
  switch (e.type) {
    case 'restore':
      return `${amount} ${label}`
    case 'restore_over_time':
      return `${amount} ${label} en ${e.duration} s`
    case 'buff':
      return `${amount} ${label}${time}`
    case 'passive':
      return e.stat ? `${amount} ${label} (équipé)` : (e.description ?? 'Passif')
    case 'status':
      return `${STATUS_LABELS[e.status ?? ''] ?? e.status ?? 'Statut'}${time}`
    case 'utility':
      return e.action === 'inventory_slots' ? `+${e.value} places dans le sac` : (e.description ?? e.action ?? 'Utilitaire')
    default:
      return e.description ?? e.type
  }
}

if (import.meta.env.DEV) Object.assign(window, { __items: useItems })
