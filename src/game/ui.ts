import { create } from 'zustand'

// Which full-screen panel is open (shop or inventory). While one is open the player stands still
// and the mouse is free.
type Panel = { kind: 'shop'; shop: string } | { kind: 'inventory' } | null

/** A big message in the middle of the screen (an elevator out of order...) */
type Alert = { id: number; title: string; text?: string; icon?: string } | null

type UiState = {
  panel: Panel
  open: (p: NonNullable<Panel>) => void
  close: () => void
  toggleInventory: () => void
  alert: Alert
  showAlert: (title: string, text?: string, icon?: string, seconds?: number) => void
}
let alertId = 0

export const useUi = create<UiState>((set, get) => ({
  panel: null,
  open: (panel) => {
    if (document.pointerLockElement) document.exitPointerLock()
    set({ panel })
  },
  close: () => set({ panel: null }),
  toggleInventory: () => (get().panel?.kind === 'inventory' ? get().close() : get().open({ kind: 'inventory' })),
  alert: null,
  showAlert: (title, text, icon = '⚠️', seconds = 3) => {
    const id = ++alertId
    set({ alert: { id, title, text, icon } })
    setTimeout(() => get().alert?.id === id && set({ alert: null }), seconds * 1000)
  },
}))
