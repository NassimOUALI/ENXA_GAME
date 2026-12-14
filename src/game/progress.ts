import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { send } from './net'
import { track } from './telemetry'
import { useUi } from './ui'
import { useWaves } from './Waves'

// Story flags reached (saved in the browser): the prologue from the start, and one more for each
// boss beaten, which opens that branch's shop and its weapons at the Imprimerie.

/** Each boss -> the flag beating it sets, the shop it opens and what the announcement says */
export const BOSS_UNLOCKS: Record<string, { flag: string; shop: string; text: string }> = {
  'boss-info': { flag: 'boss_software_defeated', shop: 'shop_terminal', text: "Le Hacker's Terminal ouvre, et l'Imprimerie a de nouvelles armes" },
  'boss-meca': { flag: 'boss_mechanical_defeated', shop: 'shop_workshop', text: "Le Workshop Shop ouvre, et l'Imprimerie a de nouvelles armes" },
  'boss-gestion': { flag: 'boss_finance_defeated', shop: 'shop_exchange', text: "L'Exchange Office ouvre, et l'Imprimerie a de nouvelles armes" },
}
const KNOWN = new Set(Object.values(BOSS_UNLOCKS).map((b) => b.flag))

type ProgressState = { flags: string[]; unlock: (flag: string) => boolean }

export const useProgress = create<ProgressState>()(
  persist(
    (set, get) => ({
      flags: ['prologue_start'],
      unlock: (flag) => {
        if (get().flags.includes(flag)) return false
        set({ flags: [...get().flags, flag] })
        return true
      },
    }),
    { name: 'ensa-progress', partialize: (s) => ({ flags: s.flags }) },
  ),
)

export const isUnlocked = (flag: string | undefined | null) => !flag || useProgress.getState().flags.includes(flag)

/** A boss was knocked out (host or solo): unlock its branch here and in every game in the room */
export function bossBeaten(kind: string) {
  const b = BOSS_UNLOCKS[kind]
  if (!b) return
  track('boss_beaten', { boss: kind, wave: useWaves.getState().wave })
  if (useProgress.getState().unlock(b.flag)) useUi.getState().showAlert('Filière débloquée', b.text, '🔓', 5)
  send({ t: 'alert', title: 'Filière débloquée', text: b.text, icon: '🔓', s: 5, bonus: 0, reason: '', u: b.flag })
}

/** Another game's announcement carried a flag (co-op): only known boss flags count */
export function unlockFromNet(flag: unknown) {
  if (typeof flag === 'string' && KNOWN.has(flag)) useProgress.getState().unlock(flag)
}

/** The branch shops already open, to show as tabs at the Imprimerie */
export const openBranchShops = (flags: string[]) => Object.values(BOSS_UNLOCKS).filter((b) => flags.includes(b.flag)).map((b) => b.shop)

if (import.meta.env.DEV) (window as unknown as { __progress: unknown }).__progress = useProgress
