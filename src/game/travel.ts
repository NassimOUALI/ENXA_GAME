import { create } from 'zustand'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'

// Map travel: which map is loaded, and the trip in progress.
// A trip goes: fadeOut (loading screen covers the view) -> loading (map swapped, player placed and
// waiting to stand on solid ground) -> fadeIn (loading screen fades away) -> idle.

export type MapId = 'campus' | 'library'

/** Where a travel zone sends the player. yaw = camera heading, same convention as ?yaw (0 = north / -z, -PI/2 = east). */
export type Destination = { map: MapId; title: string; position: [number, number, number]; yaw: number }

type Phase = 'idle' | 'fadeOut' | 'loading' | 'fadeIn'

type TravelState = {
  map: MapId
  phase: Phase
  title: string
  /** Changes on every trip (id) so the player knows to move to it */
  arrival: (Destination & { id: number }) | null
  travel: (to: Destination) => void
  /** Called by the player once it stands safely at the arrival point */
  arrived: () => void
}

export const FADE_MS = 400
const MIN_LOADING_MS = 900 // keep the destination name readable even when the map loads instantly

let loadingSince = 0
let arriving = false

export const useTravel = create<TravelState>((set, get) => ({
  map: 'campus',
  phase: 'idle',
  title: '',
  arrival: null,
  travel: (to) => {
    if (get().phase !== 'idle') return
    set({ phase: 'fadeOut', title: to.title })
    setTimeout(() => {
      loadingSince = performance.now()
      arriving = false
      set({ phase: 'loading', map: to.map, arrival: { ...to, id: (get().arrival?.id ?? 0) + 1 } })
    }, FADE_MS)
  },
  arrived: () => {
    if (get().phase !== 'loading' || arriving) return
    arriving = true
    const wait = Math.max(0, MIN_LOADING_MS - (performance.now() - loadingSince))
    setTimeout(() => {
      set({ phase: 'fadeIn' })
      setTimeout(() => set({ phase: 'idle' }), FADE_MS)
    }, wait)
  },
}))

// ---------------------------------------------------------------------------------------------
// Doorways (kept here, not in the map files, so the library code is only downloaded on entry)
// ---------------------------------------------------------------------------------------------
const [libDoorX, libDoorZ] = mapPixelToWorld(341, 705)
const [backX, backZ] = mapPixelToWorld(358, 705)

/** Campus marker: in front of the Médiathèque's courtyard door */
export const CAMPUS_LIBRARY_MARKER: [number, number, number] = [libDoorX, CURB_HEIGHT, libDoorZ]
/** Library marker: just inside its exit (library coordinates, floor at y = 0) */
export const LIBRARY_EXIT_MARKER: [number, number, number] = [16.6, 0, 2.1]

export const TO_LIBRARY: Destination = { map: 'library', title: 'Médiathèque', position: [9.3, 1, 0], yaw: Math.PI / 2 }
/** Back on campus a few metres east of the door marker, facing the courtyard */
export const TO_CAMPUS: Destination = { map: 'campus', title: 'Campus ENSA', position: [backX, CURB_HEIGHT + 1, backZ], yaw: -Math.PI / 2 }

// Dev only: inspect travel state from the browser console (window.__travel.getState())
if (import.meta.env.DEV) (window as unknown as { __travel: typeof useTravel }).__travel = useTravel
