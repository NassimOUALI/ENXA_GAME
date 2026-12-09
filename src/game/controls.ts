import type { KeyboardControlsEntry } from '@react-three/drei'

export type Control = 'forward' | 'back' | 'left' | 'right' | 'sprint' | 'jump'

// Both AZERTY (ZQSD) and QWERTY (WASD) work out of the box.
export const keyMap: KeyboardControlsEntry<Control>[] = [
  { name: 'forward', keys: ['KeyW', 'KeyZ', 'ArrowUp'] },
  { name: 'back', keys: ['KeyS', 'ArrowDown'] },
  { name: 'left', keys: ['KeyA', 'KeyQ', 'ArrowLeft'] },
  { name: 'right', keys: ['KeyD', 'ArrowRight'] },
  { name: 'sprint', keys: ['ShiftLeft', 'ShiftRight'] },
  { name: 'jump', keys: ['Space'] },
]
