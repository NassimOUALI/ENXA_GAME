// Every character the game can show: the player, NPCs, teachers and enemies.
// They're all built from simple boxes (see Character.tsx) and animated in code: no model files,
// cheap enough for older machines. To add one: add an entry here with its colours.

export type CharacterAction =
  | 'idle' | 'walk' | 'run' | 'jump' | 'windup' | 'death' | 'roll'
  // attacks: fists, then one set per weapon style (see WEAPON_STYLES)
  | 'jab' | 'punch' | 'hook' | 'swing' | 'backswing' | 'chop' | 'slam' | 'bigslam' | 'thrust' | 'lunge' | 'whip' | 'spin'

/** Actions that play once and hold their last pose instead of looping. */
export const ONE_SHOT: CharacterAction[] = ['jab', 'punch', 'hook', 'swing', 'backswing', 'chop', 'slam', 'bigslam', 'thrust', 'lunge', 'whip', 'spin', 'windup', 'death', 'roll']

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
  // Enemy levels (fictional): a class delegate in a maroon sweater, a lab assistant in a white
  // coat, a head of department in a dark plum suit, a bit taller than everyone
  'man-delegate': { height: 1.8, skin: '#a8714b', hair: '#1a1410', top: '#7a2a2e', sleeves: 'long', bottom: '#2b2f38', shoes: '#ececec', extras: ['backpack'], accent: '#3a3d44' },
  'man-labcoat': { height: 1.82, skin: '#c99a72', hair: '#3b2f27', top: '#5b7fa6', sleeves: 'long', bottom: '#33363c', shoes: '#1d1d1f', extras: ['jacket', 'glasses'], accent: '#eef1f3' },
  'man-boss': { height: 1.95, skin: '#b9875f', hair: '#2b2b2b', top: '#e8edf1', sleeves: 'long', bottom: '#2a1f33', shoes: '#111', extras: ['jacket', 'tie', 'glasses'], accent: '#3a2a4a' },
  // Bosses every 5 waves: three teachers (fictional), much taller than everyone
  // computer science: dark navy sweater, glasses
  'prof-info': { height: 2.6, skin: '#c08a63', hair: '#1f1a17', top: '#263a52', sleeves: 'long', bottom: '#33363c', shoes: '#151515', extras: ['glasses'] },
  // mechanics: blue work coat over a grey shirt, grey hair
  'prof-meca': { height: 2.6, skin: '#b98258', hair: '#8d8a86', top: '#6b6f74', sleeves: 'long', bottom: '#2c3440', shoes: '#2a2420', extras: ['jacket', 'glasses'], accent: '#2f5d8a' },
  // project reports: burgundy suit and tie
  'prof-gestion': { height: 2.6, skin: '#d1a27c', hair: '#2b211c', top: '#eceae4', sleeves: 'long', bottom: '#3a1f24', shoes: '#111', extras: ['jacket', 'tie', 'glasses'], accent: '#5a222b' },
  // The same student in other shirts (blue, red, yellow): the looks players pick
  'student-2': { height: 1.78, skin: '#c48d62', hair: '#2a1d14', top: '#3f5f8a', sleeves: 'long', bottom: '#2f3440', shoes: '#ececec', extras: ['backpack'], accent: '#2b2b2e' },
  'student-3': { height: 1.78, skin: '#9c6a45', hair: '#141110', top: '#9a3434', sleeves: 'long', bottom: '#2f4166', shoes: '#ececec', extras: ['backpack'], accent: '#2b2b2e' },
  'student-4': { height: 1.78, skin: '#d0a07a', hair: '#3a2a1e', top: '#c9a23a', sleeves: 'long', bottom: '#3a3a3e', shoes: '#ececec', extras: ['backpack'], accent: '#2b2b2e' },
} satisfies Record<string, CharacterDef>

export type CharacterId = keyof typeof CHARACTERS

/** The players' students, by their look number (green, blue, red, yellow): chosen in Personnaliser */
export const PLAYER_LOOKS = ['student-male', 'student-2', 'student-3', 'student-4'] as const satisfies readonly CharacterId[]
/** A look's shirt colour (menu swatches and portrait) */
export const lookColour = (look: number) => CHARACTERS[PLAYER_LOOKS[look] ?? PLAYER_LOOKS[0]].top
