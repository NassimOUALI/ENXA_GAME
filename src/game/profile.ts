import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { LOOKS } from '../../shared/protocol'

// The player's profile, kept between visits on this browser: shirt colour and experience.
// Light on purpose: the start menu reads it before the game has loaded. XP comes in from the game
// (xp.ts): waves cleared and K.O.s. The level is only shown for now; it unlocks nothing.

export const XP = { wave: 10, ko: 2, pvpKo: 5 }

type Profile = {
  /** Shirt colour, 0..LOOKS-1 (character/characters.ts PLAYER_LOOKS) */
  look: number
  /** Experience earned in total */
  xp: number
}

export const useProfile = create<Profile>()(persist((): Profile => ({ look: 0, xp: 0 }), { name: 'enxa.profile' }))

export function setLook(look: number) {
  if (Number.isInteger(look) && look >= 0 && look < LOOKS) useProfile.setState({ look })
}
export function addXp(n: number) {
  if (n > 0) useProfile.setState((s) => ({ xp: s.xp + n }))
}

/** XP needed to go from this level to the next: 100, 150, 200… */
export const xpForLevel = (level: number) => 100 + 50 * (level - 1)

/** Level (from 1) and progress inside it */
export function levelOf(xp: number) {
  let level = 1
  let left = Math.max(0, Math.floor(xp))
  while (left >= xpForLevel(level)) left -= xpForLevel(level++)
  return { level, into: left, need: xpForLevel(level) }
}
