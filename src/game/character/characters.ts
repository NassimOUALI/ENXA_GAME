// Every character the game can show: the player, NPCs, teachers and enemies.
// They're all built from simple boxes (see Character.tsx) and animated in code: no model files,
// cheap enough for older machines. To add one: add an entry here with its colours.

export type CharacterAction =
  | 'idle' | 'walk' | 'run' | 'jump' | 'windup' | 'death'
  // attacks: fists, then one set per weapon style (see WEAPON_STYLES)
  | 'jab' | 'punch' | 'hook' | 'swing' | 'backswing' | 'chop' | 'slam' | 'bigslam' | 'thrust' | 'lunge' | 'whip' | 'spin'

/** Actions that play once and hold their last pose instead of looping. */
export const ONE_SHOT: CharacterAction[] = ['jab', 'punch', 'hook', 'swing', 'backswing', 'chop', 'slam', 'bigslam', 'thrust', 'lunge', 'whip', 'spin', 'windup', 'death']

export type Extra = 'backpack' | 'tie' | 'glasses' | 'jacket'

export type CharacterDef = {
  /** Height in metres (feet at y = 0). */
  height: number
  skin: string
  hair: string
  top: string
  /** Sleeves the colour of the top down to the wrist (long) or only the upper arm (short). */
  sleeves: 'long' | 'short'
  bottom: string
  shoes: string
  extras?: Extra[]
  /** Colour of the jacket / tie / backpack when there is one. */
  accent?: string
}

export const CHARACTERS = {
  // The player: green long-sleeve top, jeans, white trainers, backpack
  'student-male': { height: 1.78, skin: '#b07a52', hair: '#1d1612', top: '#55703f', sleeves: 'long', bottom: '#2f4166', shoes: '#ececec', extras: ['backpack'], accent: '#2b2b2e' },
  // Grey hoodie, dark trousers: the Graded students (enemies)
  'man-casual': { height: 1.78, skin: '#c48d62', hair: '#2a211b', top: '#6d7176', sleeves: 'long', bottom: '#37393d', shoes: '#25262a' },
  // White shirt, tie, glasses: a teacher (fictional)
  'man-shirt': { height: 1.8, skin: '#d2a27a', hair: '#5e5a55', top: '#e8edf1', sleeves: 'short', bottom: '#3b3f48', shoes: '#1d1d1f', extras: ['tie', 'glasses'], accent: '#7a2430' },
  // Dark suit: for the Director later
  'man-suit': { height: 1.8, skin: '#c9966c', hair: '#151515', top: '#e8edf1', sleeves: 'long', bottom: '#24272d', shoes: '#111', extras: ['jacket', 'tie'], accent: '#24272d' },
} satisfies Record<string, CharacterDef>

export type CharacterId = keyof typeof CHARACTERS
