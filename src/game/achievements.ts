import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { useItems } from './items'
import { addXp } from './profile'
import { track } from './telemetry'

// Succès (achievements): one list, saved in this browser like the profile. Light on purpose, like
// profile.ts: the start menu's Succès screen reads it before the game has loaded. What unlocks each
// one is watched in achievementChecks.ts (and a few one-line hooks: run.ts, stats.ts, Revive, pvp.ts).
// An unlock gives its XP to the profile, is sent to the stats, and waits in `queue` for the HUD banner.

export type Achievement = {
  id: string
  name: string
  /** How to get it (shown greyed out while locked) */
  text: string
  icon: string
  xp: number
  /** Shown as "???" until unlocked */
  secret?: boolean
}

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'wave_1', name: 'Première vague', text: 'Terminer une vague', icon: '🌊', xp: 20 },
  { id: 'wave_10', name: 'Dixième vague', text: 'Terminer la vague 10', icon: '🔟', xp: 100 },
  { id: 'wave_20', name: 'Indestructible', text: 'Terminer la vague 20', icon: '🏰', xp: 250, secret: true },
  { id: 'survie_10', name: 'Survivant', text: 'Terminer la vague 10 en Survie sans tomber', icon: '🫀', xp: 200 },
  { id: 'boss_1', name: 'Premier prof', text: 'Battre un prof', icon: '👨‍🏫', xp: 50 },
  { id: 'boss_3', name: 'Toutes les filières', text: 'Battre les trois profs (Informatique, Mécanique, Gestion)', icon: '🎓', xp: 150 },
  { id: 'boss_clean', name: 'Sans une égratignure', text: 'Terminer une vague avec un prof sans prendre un seul coup', icon: '🛡️', xp: 150 },
  { id: 'examen', name: 'Diplômé', text: 'Réussir l’Examen final', icon: '📜', xp: 150 },
  { id: 'examen_5min', name: 'Major de promo', text: 'Réussir l’Examen final en moins de 5 min', icon: '⏱️', xp: 300, secret: true },
  { id: 'ko_run_50', name: 'Carnage', text: '50 K.O. dans une seule partie', icon: '💥', xp: 100 },
  { id: 'ko_100', name: 'Cent K.O.', text: '100 K.O. d’ennemis au total', icon: '👊', xp: 100 },
  { id: 'buy_1', name: 'Premier achat', text: 'Acheter quelque chose dans une boutique', icon: '🛒', xp: 10 },
  { id: 'cafeteria', name: 'Habitué de la cafét’', text: 'Acheter au moins une fois tout ce que vend la cafétéria', icon: '☕', xp: 100 },
  { id: 'perks_all', name: 'Touche-à-tout', text: 'Prendre les 5 bonus différents dans une même partie', icon: '🃏', xp: 100, secret: true },
  { id: 'revive_5', name: 'Secouriste', text: 'Relever 5 coéquipiers en Coop', icon: '⛑️', xp: 100 },
  { id: 'pvp_1', name: 'Premier sang', text: 'Mettre un joueur K.O. en PvP', icon: '🥊', xp: 20 },
  { id: 'pvp_10', name: 'Terreur du campus', text: '10 K.O. en PvP dans une même partie', icon: '😈', xp: 150 },
  { id: 'team_win', name: 'Esprit d’équipe', text: 'Gagner une manche de PvP en équipes', icon: '🤝', xp: 100 },
  { id: 'hide_safe', name: 'Introuvable', text: 'Cache-cache : rester caché jusqu’à la fin d’une manche', icon: '🫥', xp: 50 },
  { id: 'hide_all', name: 'Surveillant général', text: 'Cache-cache : attraper tout le monde quand tu es le prof', icon: '🔦', xp: 100, secret: true },
]
const BY_ID = new Map(ACHIEVEMENTS.map((a) => [a.id, a]))

type AchState = {
  /** id -> when it was unlocked (ms since 1970) */
  got: Record<string, number>
  /** Counts kept between games for the "in total" ones */
  kos: number
  revives: number
  /** Cafeteria items bought at least once */
  cafe: string[]
  /** Unlocked but not shown yet (the HUD banner takes them in turn; not saved) */
  queue: string[]
}

export const useAchievements = create<AchState>()(
  persist((): AchState => ({ got: {}, kos: 0, revives: 0, cafe: [], queue: [] }), {
    name: 'enxa.achievements',
    partialize: ({ queue: _, ...s }) => s,
  }),
)

export const achievementOf = (id: string) => BY_ID.get(id)

/** Unlocks one (nothing if it's already there): XP, stats, and the banner */
export function unlock(id: string) {
  const a = BY_ID.get(id)
  const s = useAchievements.getState()
  if (!a || s.got[id]) return
  useAchievements.setState({ got: { ...s.got, [id]: Date.now() }, queue: [...s.queue, id] })
  addXp(a.xp)
  track('achievement', { id })
}

/** Something was bought (stats.ts buy) */
export function bought(item: string, shop: string) {
  unlock('buy_1')
  if (shop !== 'shop_cafeteria') return
  const s = useAchievements.getState()
  const cafe = s.cafe.includes(item) ? s.cafe : [...s.cafe, item]
  useAchievements.setState({ cafe })
  const all = (useItems.getState().data?.items ?? []).filter((i) => i.shop === 'shop_cafeteria')
  if (all.length && all.every((i) => cafe.includes(i.id))) unlock('cafeteria')
}

/** We got a downed teammate back up (Revive) */
export function revived() {
  const revives = useAchievements.getState().revives + 1
  useAchievements.setState({ revives })
  if (revives >= 5) unlock('revive_5')
}

if (import.meta.env.DEV) (window as unknown as { __achievements: unknown }).__achievements = { store: useAchievements, unlock }
