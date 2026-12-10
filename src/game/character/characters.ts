// Every character model the game can show: the player, and later NPCs, teachers and enemies.
// To add one: drop its .glb in public/models/characters/ and add an entry here.

export type CharacterAction = 'idle' | 'walk' | 'run' | 'jump'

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

export const CHARACTERS = {
  'student-male': {
    url: '/models/characters/student-male.glb',
    height: 1.78,
    clips: {
      idle: ['idle', 'idle_neutral'],
      walk: ['walk'],
      run: ['run'],
      jump: ['jump_idle', 'jump', 'idle'],
    },
  },
} satisfies Record<string, CharacterDef>

export type CharacterId = keyof typeof CHARACTERS
