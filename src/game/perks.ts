import { create } from 'zustand'
import { track } from './telemetry'

// Perks: after each wave the student picks one of three small, lasting upgrades. They hold for the
// rest of the run and are lost when it ends (run.ts). stat() in stats.ts adds them in.
// Kept free of game imports so stats.ts can read it.

export type PerkStat = 'hp' | 'defense' | 'attack' | 'energy'
export type Perk = { id: string; stat: PerkStat | null; value: number; title: string; text: string; icon: string }

/** Everything a wave may offer. `stat: null` is a one-off (handled by whoever applies it) */
export const PERKS: Perk[] = [
  { id: 'hp', stat: 'hp', value: 20, title: 'Bonne santé', text: '+20 santé max', icon: '❤️' },
  { id: 'defense', stat: 'defense', value: 3, title: 'Cuir épais', text: '+3 défense', icon: '🛡️' },
  { id: 'attack', stat: 'attack', value: 3, title: 'Poigne de fer', text: '+3 attaque', icon: '👊' },
  { id: 'energy', stat: 'energy', value: 20, title: 'Deuxième souffle', text: '+20 énergie max', icon: '⚡' },
  { id: 'heal', stat: null, value: 0, title: 'Pause café', text: 'Santé et énergie au maximum', icon: '☕' },
]

type PerkState = {
  /** What the student has taken this run: stat -> total bonus */
  bonus: Partial<Record<PerkStat, number>>
  /** The perks taken this run, in order */
  taken: string[]
  /** The three on offer right now (null: no choice to make) */
  offer: Perk[] | null
}

export const usePerks = create<PerkState>(() => ({ bonus: {}, taken: [], offer: null }))

/** Flat bonus to a stat from this run's perks */
export const perkBonus = (stat: string) => usePerks.getState().bonus[stat as PerkStat] ?? 0

/** Three different perks at random */
export function rollPerks(): Perk[] {
  const pool = [...PERKS]
  const out: Perk[] = []
  while (out.length < 3 && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0])
  return out
}

/** Takes a perk for this run (the one-off ones are applied by the caller) */
export function takePerk(p: Perk) {
  track('perk', { picked: p.id, offered: (usePerks.getState().offer ?? []).map((o) => o.id).join(',') })
  usePerks.setState((s) => ({
    bonus: p.stat ? { ...s.bonus, [p.stat]: (s.bonus[p.stat] ?? 0) + p.value } : s.bonus,
    taken: [...s.taken, p.id],
    offer: null,
  }))
}

/** A new run: no perks */
export function clearPerks() {
  usePerks.setState({ bonus: {}, taken: [], offer: null })
}
