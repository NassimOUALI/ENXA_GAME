import type { Vehicle } from './fleet'

// What the student is riding, shared between the player, the vehicles and the E prompts.
// Kept tiny (no imports at run time) so anything can read it without pulling in the vehicles.

export const ride = {
  /** The vehicle the student is on, or null on foot */
  v: null as Vehicle | null,
  /** Set by the E key (or by the game: someone else took the vehicle); the player handles it next frame */
  request: null as null | 'mount' | 'dismount',
  /** The vehicle to get on with a 'mount' request */
  target: null as Vehicle | null,
}
