// Cache-cache (hide and seek): numbers shared by the game and the server.

export const HIDE_SEEK = {
  /** ms the students have to hide while the teacher can't see */
  hideMs: 25_000,
  /** ms the teacher has to catch everyone */
  seekMs: 150_000,
  /** ms the round's result stays on screen before the next round */
  resultMs: 8_000,
  /** m: the teacher catches a student this close (going by the last positions sent, so some lag) */
  catchReach: 3.5,
  /** Piles of exam papers each student may drop per round */
  trapsPerRound: 2,
  /** m: a pile must be dropped this close to where the student is */
  trapReach: 4,
  /** Points: per student caught (teacher), all caught (teacher bonus), lasting to the end (student) */
  catchPoints: 1,
  allCaughtBonus: 2,
  survivePoints: 3,
} as const

export type HideSeekPhase = 'hide' | 'seek' | 'end' | 'over'
/** Why a round ended */
export type HideSeekEnd = 'all' | 'time' | 'left'
