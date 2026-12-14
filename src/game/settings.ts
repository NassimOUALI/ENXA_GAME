import { create } from 'zustand'
import { persist } from 'zustand/middleware'

// Player settings from the pause menu, kept between visits.

type Settings = {
  /** Camera speed multiplier (1 = default) */
  sensitivity: number
  /** Sound volume, 0..1 */
  volume: number
  /** Mouse up looks down */
  invertY: boolean
  /** Send anonymous stats to the owner's dashboard (src/game/telemetry.ts) */
  telemetry: boolean
}

export const SENSITIVITY = { min: 0.3, max: 3 }

export const useSettings = create<Settings>()(persist((): Settings => ({ sensitivity: 1, volume: 0.8, invertY: false, telemetry: true }), { name: 'ensa-settings' }))
