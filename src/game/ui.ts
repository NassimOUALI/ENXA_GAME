import { create } from 'zustand'

// Which full-screen panel is open (shop or inventory). While one is open the player stands still
// and the mouse is free.
type Panel = { kind: 'shop'; shop: string } | { kind: 'inventory' } | null

type UiState = { panel: Panel; open: (p: NonNullable<Panel>) => void; close: () => void; toggleInventory: () => void }

export const useUi = create<UiState>((set, get) => ({
  panel: null,
  open: (panel) => {
    if (document.pointerLockElement) document.exitPointerLock()
    set({ panel })
  },
  close: () => set({ panel: null }),
  toggleInventory: () => (get().panel?.kind === 'inventory' ? get().close() : get().open({ kind: 'inventory' })),
}))
