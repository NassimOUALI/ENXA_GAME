import * as THREE from 'three'
import { create } from 'zustand'

// The library PC: whether the player is sitting at it, where the camera zooms to, and where its
// screen lands on the page (so the on-screen UI covers exactly the laptop's screen).
export type ScreenRect = { left: number; top: number; width: number; height: number }

type ComputerState = {
  active: boolean
  view: { pos: THREE.Vector3; target: THREE.Vector3 } | null
  rect: ScreenRect | null
  power: 'off' | 'booting' | 'on'
  open: (view: { pos: THREE.Vector3; target: THREE.Vector3 }) => void
  close: () => void
  setRect: (rect: ScreenRect) => void
  setPower: (power: ComputerState['power']) => void
}

export const useComputer = create<ComputerState>((set, get) => ({
  active: false,
  view: null,
  rect: null,
  power: 'off',
  open: (view) => {
    if (document.pointerLockElement) document.exitPointerLock()
    set({ active: true, view, rect: null })
  },
  close: () => set({ active: false, view: null, rect: null }),
  setRect: (rect) => {
    const r = get().rect
    if (r && Math.abs(r.left - rect.left) < 0.5 && Math.abs(r.top - rect.top) < 0.5 && Math.abs(r.width - rect.width) < 0.5 && Math.abs(r.height - rect.height) < 0.5) return
    set({ rect })
  },
  setPower: (power) => set({ power }),
}))
