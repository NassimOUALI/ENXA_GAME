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

/** What the CONTROLES screen lists: the movement keys above, then the other keys the game reads */
export type ControlHelp = { label: string; keys: string[]; touch?: string }
const KEY_NAMES: Record<string, string> = { ShiftLeft: 'Maj', ShiftRight: '', Space: 'Espace', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' }
const keyName = (code: string) => KEY_NAMES[code] ?? code.replace(/^Key|^Digit/, '')
const MOVE_LABELS: Record<Control, [string, string]> = {
  forward: ['Avancer', 'Joystick'],
  back: ['Reculer', 'Joystick'],
  left: ['Gauche', 'Joystick'],
  right: ['Droite', 'Joystick'],
  sprint: ['Courir', 'Joystick poussé à fond'],
  jump: ['Sauter', 'Bouton Saut'],
}
export const CONTROLS_HELP: ControlHelp[] = [
  ...keyMap.map((k) => ({ label: MOVE_LABELS[k.name][0], keys: k.keys.map(keyName).filter(Boolean), touch: MOVE_LABELS[k.name][1] })),
  { label: 'Frapper', keys: ['Clic gauche'], touch: 'Bouton Frapper' },
  { label: 'Roulade (esquive)', keys: ['C', 'Clic droit'], touch: 'Bouton Roulade' },
  { label: 'Regarder', keys: ['Souris'], touch: 'Glisser à droite de l’écran' },
  { label: 'Zoom', keys: ['Molette'] },
  { label: 'Interagir (portes, boutiques, relever)', keys: ['E'], touch: 'Bouton E' },
  { label: 'Sac', keys: ['Tab'], touch: 'Bouton Sac' },
  { label: 'Cache-cache : Flair (prof) ou copies (étudiant)', keys: ['F'], touch: 'Bouton en bas' },
  { label: 'Objets rapides', keys: ['1', '2', '3', '4'], touch: 'Cases en bas' },
  { label: 'Pause / menu', keys: ['P'], touch: 'Bouton II' },
  { label: 'Fermer une fenêtre', keys: ['Échap'], touch: 'Bouton ×' },
]
