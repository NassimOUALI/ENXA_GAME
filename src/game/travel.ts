import { AMPHI_SIDE_DOORS } from './amphiPlan'
import { create } from 'zustand'
import { fToPx } from './buildingPlans'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'
import type { Px } from './Ground'

// Map travel: which map is loaded, and the trip in progress.
// A trip goes: fadeOut (loading screen covers the view) -> loading (map swapped, player placed and
// waiting to stand on solid ground) -> fadeIn (loading screen fades away) -> idle.

export type MapId = 'campus' | 'library' | 'buildings' | 'amphi'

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
const FIRST_LOADING_MS = 1800 // the first load also compiles every shader: give the frame rate time to settle

let loadingSince = performance.now()
let minLoading = FIRST_LOADING_MS
let arriving = false

export const useTravel = create<TravelState>((set, get) => ({
  map: 'campus',
  // The game starts behind the loading screen; the player lifts it once it stands on the ground
  phase: 'loading',
  title: 'Campus ENSA',
  arrival: null,
  travel: (to) => {
    if (get().phase !== 'idle') return
    set({ phase: 'fadeOut', title: to.title })
    setTimeout(() => {
      loadingSince = performance.now()
      minLoading = MIN_LOADING_MS
      arriving = false
      set({ phase: 'loading', map: to.map, arrival: { ...to, id: (get().arrival?.id ?? 0) + 1 } })
    }, FADE_MS)
  },
  arrived: () => {
    if (get().phase !== 'loading' || arriving) return
    arriving = true
    const wait = Math.max(0, minLoading - (performance.now() - loadingSince))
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

// Espace amphi: through the glass lobby door facing the courtyard (due west of the hall centre).
// Inside, the map uses campus x/z with the floor at y = 0.
const [amphiX, amphiZ] = mapPixelToWorld(616, 484)
/** Campus marker: on the entrance terrace in front of the lobby door */
export const CAMPUS_AMPHI_MARKER: [number, number, number] = [amphiX - 19, CURB_HEIGHT + 0.75, amphiZ]
export const TO_AMPHI: Destination = { map: 'amphi', title: 'Espace amphi', position: [amphiX - 13, 1, amphiZ], yaw: -Math.PI / 2 }
export const TO_CAMPUS_FROM_AMPHI: Destination = { map: 'campus', title: 'Campus ENSA', position: [amphiX - 23, CURB_HEIGHT + 1, amphiZ], yaw: Math.PI / 2 }
/** The teachers' doors by each amphitheatre's stage, usable from both sides (see amphiPlan.ts) */
export const AMPHI_DOORS = AMPHI_SIDE_DOORS.map((d) => ({
  ...d,
  toAmphi: { map: 'amphi', title: d.title, ...d.arriveIn } as Destination,
  toCampus: { map: 'campus', title: 'Campus ENSA', ...d.arriveOut } as Destination,
}))

// Doors of H, F and K: a marker outside each, a marker inside by the same door, and where you
// arrive on each side (clear of the other marker). Inside, floor R is at y = 0 with campus x/z.
type BuildingDoor = { id: string; outsideMarker: [number, number, number]; insideMarker: [number, number, number]; toBuilding: Destination; toCampus: Destination }
const at = (p: Px, y: number): [number, number, number] => {
  const [x, z] = mapPixelToWorld(p[0], p[1])
  return [x, y, z]
}
const buildingDoor = (id: string, title: string, outside: Px, outY: number, arriveOut: Px, yawOut: number, inside: Px, arriveIn: Px, yawIn: number): BuildingDoor => ({
  id,
  outsideMarker: at(outside, outY),
  insideMarker: at(inside, 0),
  toBuilding: { map: 'buildings', title, position: at(arriveIn, 1), yaw: yawIn },
  toCampus: { map: 'campus', title: 'Campus ENSA', position: at(arriveOut, outY + 1), yaw: yawOut },
})
const GAP_FLOOR = CURB_HEIGHT + 0.6 // raised floor in the gaps beside H's stair wing
export const BUILDING_DOORS: BuildingDoor[] = [
  buildingDoor('H-west', 'Bâtiment H', [185, 510], GAP_FLOOR, [180, 516], Math.PI, [199, 507], [221.5, 506], 0),
  buildingDoor('H-east', 'Bâtiment H', [258, 510], GAP_FLOOR, [263, 516], Math.PI, [244, 507], [221.5, 506], 0),
  buildingDoor('F', 'Bâtiment F', fToPx(116, 0), CURB_HEIGHT, fToPx(128, 1.5), (-3 * Math.PI) / 4, fToPx(102, 0), fToPx(88, 0), Math.PI / 4),
  buildingDoor('K-south', 'Bâtiment K', [540.5, 227], CURB_HEIGHT, [540.5, 237], Math.PI, [540.5, 214], [553, 212], Math.PI / 2),
]

// Dev only: ?at=amphi | library | H | F | K starts the game inside that building (for checking models)
if (import.meta.env.DEV) {
  const at = new URLSearchParams(location.search).get('at')?.toLowerCase()
  const door = (id: string) => BUILDING_DOORS.find((d) => d.id === id)?.toBuilding
  const start = at === 'amphi' ? TO_AMPHI : at === 'library' ? TO_LIBRARY : at === 'h' ? door('H-west') : at === 'f' ? door('F') : at === 'k' ? door('K-south') : undefined
  if (start) useTravel.setState({ map: start.map, title: start.title, arrival: { ...start, id: 1 } })
}

// Dev only: inspect travel state from the browser console (window.__travel.getState())
if (import.meta.env.DEV) (window as unknown as { __travel: typeof useTravel }).__travel = useTravel
