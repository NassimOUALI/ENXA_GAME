// Every character model the game can show: the player, and later NPCs, teachers and enemies.
// To add one: drop its .glb in public/models/characters/ and add an entry here.

export type CharacterAction = 'idle' | 'walk' | 'run' | 'jump' | 'punch' | 'death'

/** Actions that play once and hold their last frame instead of looping. */
export const ONE_SHOT: CharacterAction[] = ['punch', 'death']

export type CharacterDef = {
  url: string
  /** Height in metres the model is scaled to (feet at y = 0). */
  height: number
  /**
   * Animation clip names to try for each action, first match wins. Matched case-insensitively
   * against the clip name after any "Armature|" prefix, exactly first, then as a substring.
   */
  clips: Record<CharacterAction, string[]>
}

// Clip names in the Quaternius "Animated Men" pack (CC0): Man_Idle, Man_Walk, Man_Run, Man_Jump,
// Man_RunningJump, Man_Punch, Man_SwordSlash, Man_Death, Man_Sitting, Man_Standing, Man_Clapping.
const MEN_CLIPS: CharacterDef['clips'] = {
  idle: ['man_idle', 'idle'],
  walk: ['man_walk', 'walk'],
  run: ['man_run', 'run'],
  jump: ['man_jump', 'jump'],
  punch: ['man_punch', 'punch'],
  death: ['man_death', 'death'],
}

export const CHARACTERS = {
  // The player: green long-sleeve top, jeans
  'student-male': { url: '/models/characters/student-male.glb', height: 1.78, clips: MEN_CLIPS },
  // Same rig, other outfits: for NPC students, teachers and the Director later
  'man-casual': { url: '/models/characters/man-casual.glb', height: 1.78, clips: MEN_CLIPS },
  'man-shirt': { url: '/models/characters/man-shirt.glb', height: 1.8, clips: MEN_CLIPS },
  'man-suit': { url: '/models/characters/man-suit.glb', height: 1.8, clips: MEN_CLIPS },
} satisfies Record<string, CharacterDef>

export type CharacterId = keyof typeof CHARACTERS
