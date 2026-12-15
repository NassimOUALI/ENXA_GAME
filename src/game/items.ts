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
  trigger?: string // damage: what sets it off (charged_attack, ability_button)
  radius?: number // m, area effects
  fire_rate?: number // spawn_turret: shots per second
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
  auto_use?: boolean // used by itself when its trigger happens (Stop-Loss Order)
  unlock?: string // sold only once this story step is reached (the shop's own unlock still applies)
  stats?: Record<string, number | string> // weapons: attack, attack_speed, range...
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


export const STAT_LABELS: Record<string, string> = {
  stun_resistance: 'Résistance aux coups',
  lifesteal: 'Vol de vie',
  knockback_resistance: 'Résistance au recul',
  dodge_window: 'Esquive',
  dodge_distance: 'Esquive',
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

// What the player must do before an item or shop unlocks
export const UNLOCK_LABELS: Record<string, string> = {
  boss_mechanical_defeated: 'Bats le prof de Génie Mécanique',
  boss_finance_defeated: 'Bats le prof de Finance',
  boss_software_defeated: 'Bats le prof de Génie Logiciel',
  boss_electronics_defeated: "Bats le prof d'Électronique",
  boss_btp_defeated: 'Bats le prof de BTP',
  interlude_start: "Atteins l'Interlude",
}

export const RARITY_LABELS: Record<string, string> = {
  common: 'commun',
  uncommon: 'peu commun',
  rare: 'rare',
  epic: 'épique',
  legendary: 'légendaire',
}

export const STATUS_LABELS: Record<string, string> = {
  aggro_up: 'Attire les ennemis',
  burnout: 'Burnout',
  armor_break: 'Brise l\'armure',
  barrier: 'Barrière',
  confused: 'Confusion',
  corruption_immunity: 'Immunité à la corruption',
  freeze: 'Gel',
  invulnerable: 'Invulnérable',
  knockdown: 'Renversement',
  reveal: 'Révèle',
  root: 'Immobilise',
  shield: 'Bouclier',
  shock: 'Électrocution',
  slow: 'Ralentit',
  stun: 'Étourdit',
  invisible: 'Invisible',
}

/** The engineering branch (filière) an item belongs to */
export const FILIERE_LABELS: Record<string, string> = {
  general: 'Tronc commun',
  software: 'Génie Informatique',
  mechanical: 'Génie Mécanique',
  electronics: 'Génie Électrique',
  finance: 'Finance & Ingénierie Décisionnelle',
  btp: 'Génie Civil (BTP)',
  all: 'Toutes filières',
}
/** Order of the filières in lists */
export const FILIERE_ORDER = ['general', 'software', 'mechanical', 'electronics', 'finance', 'btp', 'all']

export const CATEGORY_LABELS: Record<string, string> = {
  consumable: 'consommable',
  equipment: 'équipement',
  weapon: 'arme',
  throwable: 'à lancer',
  gadget: 'gadget',
  accessory: 'accessoire',
  deployable: 'à poser',
  key_item: 'objet clé',
  material: 'matériau',
}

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
      // on gear, health and energy are the maximum
      if (e.action === 'cheat_death') return 'Une fois par vague : survit à un K.O. avec 1 PV'
      return e.stat ? `${amount} ${e.stat === 'hp' || e.stat === 'energy' ? `${label} max` : label} (équipé)` : (e.description ?? 'Passif')
    case 'status':
      return `${STATUS_LABELS[e.status ?? ''] ?? e.status ?? 'Statut'}${time}`
    case 'on_hit': {
      if (e.trigger === 'hp_below_20_percent') return `Tout seul sous 20 % de santé : ${amount} ${label}`
      if (e.action === 'convert_damage_to_dh') return `${e.value} % des dégâts reçus rendus en DH`
      const what = e.status ? STATUS_LABELS[e.status] ?? e.status : e.description ?? 'Effet'
      const chance = e.chance != null && e.chance < 1 ? `${Math.round(e.chance * 100)} % de chance : ` : ''
      return `À l'impact : ${chance}${what.toLowerCase()}${time}`
    }
    case 'utility':
      if (e.action === 'spawn_turret') return `Pose une tourelle : ${e.value} dégâts, ${e.fire_rate ?? 1} tirs/s pendant ${e.duration} s`
      if (e.action === 'spawn_platform') return `Monte un échafaudage de ${e.value} m sous tes pieds pendant ${e.duration} s`
      if (e.action === 'shop_discount') return `-${e.value} % dans les boutiques`
      return e.action === 'inventory_slots' ? `+${e.value} places dans le sac` : (e.description ?? e.action ?? 'Utilitaire')
    case 'damage': {
      const when = e.trigger === 'charged_attack' ? 'Attaque chargée : ' : e.trigger === 'ability_button' ? 'Capacité : ' : ''
      const dmg = typeof e.value === 'number' ? `${e.value} dégâts` : 'dégâts stockés'
      return `${when}${dmg}${e.radius ? ` autour (${e.radius} m)` : ''}`
    }
    case 'damage_over_time':
      return `${e.value} dégâts par seconde${time}`
    case 'debuff_enemy':
      return `Ennemis : ${amount} ${label}${time}`
    default:
      return e.description ?? e.type
  }
}

if (import.meta.env.DEV) Object.assign(window, { __items: useItems })
