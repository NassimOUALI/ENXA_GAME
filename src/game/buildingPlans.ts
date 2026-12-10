import type { Px } from './Ground'

// ---------------------------------------------------------------------------------------------
// Floor plans of the teaching buildings H, F, K, their links and stair wings, in map pixels.
// Shared by the campus (outside shells) and the interior map (Buildings.tsx), so doors, stairs
// and links line up inside and out.
// ---------------------------------------------------------------------------------------------
export const FLOOR_H = 3.6 // m per storey
export const rect = (x1: number, y1: number, x2: number, y2: number): Px[] => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]

// F is turned 45 degrees and mirror-symmetric across the line from its north-west end to the
// glass entrance. Its plan is written in that turned frame: u runs north-west -> south-east
// (towards the entrance), v runs south-west -> north-east, both in pixels from the atrium centre.
export const F_CENTRE: Px = [205, 184.5]
const R = Math.SQRT1_2
export const fToPx = (u: number, v: number): Px => [F_CENTRE[0] + (u + v) * R, F_CENTRE[1] + (u - v) * R]
const F_HALF: [number, number][] = [[-81.5, 28], [-63, 28], [-63, 42], [-30, 75], [37.5, 75], [63, 49.5], [63, 39.5], [108, 39.5]]
export const F_FOOTPRINT: Px[] = [...F_HALF, ...F_HALF.slice().reverse().map(([u, v]): [number, number] => [u, -v])].map(([u, v]) => fToPx(u, v))
/** The glass entrance face (u = 108), north-east end first */
export const F_ENTRANCE: [Px, Px] = [fToPx(108, 39.5), fToPx(108, -39.5)]
export const F_ATRIUM = { hu: 20.5, hv: 31.5 } // half sizes of the skylit atrium, pixels
const fRect = (hu: number, hv: number): Px[] => [fToPx(-hu, hv), fToPx(hu, hv), fToPx(hu, -hv), fToPx(-hu, -hv)]

/** Gallery (walkway round the atrium) width, pixels (3 m) */
const GALLERY = 11
/** Passages through H's ring and the H-F link: as wide as a double door (2 m), pixels */
const PASSAGE = 7.3
/** H's centre line (x): the passages to F and to the stair wing, and the H-F link, sit on it */
const H_MID = 238

export type Corridor = {
  /** A point on the corridor's centre line inside the atrium, and the direction it runs out */
  at: Px
  dir: Px
  width: number // pixels
  /** Floors where the corridor's far end opens into a link or stair wing (otherwise a window) */
  open: number[]
}

export type BuildingPlan = {
  id: 'H' | 'F' | 'K'
  floors: number
  outer: Px[]
  /** Open well through all floors (H, F). Without one (K), every floor is a full slab. */
  atrium?: Px[]
  /** Walkway inside the ring of classrooms: the gallery round the atrium, or K's central hall */
  gallery: Px[]
  corridors: Corridor[]
  /** Raised glass lantern over the atrium (H); otherwise the roof is closed over it */
  lantern?: boolean
  /** Classroom doors on every floor, placed by hand: where, and which way the walkway is */
  doors?: { at: Px; inward: Px }[]
  /** K's top floor: roofless patio in the middle of the hall, walled with windows (offices round it) */
  patio?: Px[]
}

export const PLANS: BuildingPlan[] = [
  {
    id: 'H',
    floors: 3,
    outer: rect(146, 345, 330, 500),
    atrium: rect(195, 394, 281, 451),
    gallery: rect(195 - GALLERY, 394 - GALLERY, 281 + GALLERY, 451 + GALLERY),
    lantern: true,
    // 6 classes round the gallery: 1 and 2 either side of the passage to F (a door on the gallery
    // and a second one at the link end of the passage), 3 and 4 down the long sides (a door at
    // each end), 5 and 6 either side of the passage to the stair wing
    doors: [
      { at: [205, 383], inward: [0, 1] }, // 1
      { at: [H_MID - PASSAGE / 2, 352], inward: [1, 0] }, // 1, in the passage by the link
      { at: [271, 383], inward: [0, 1] }, // 2
      { at: [H_MID + PASSAGE / 2, 352], inward: [-1, 0] }, // 2, in the passage by the link
      { at: [184, 390], inward: [1, 0] }, // 3
      { at: [184, 455], inward: [1, 0] }, // 3
      { at: [292, 390], inward: [-1, 0] }, // 4
      { at: [292, 455], inward: [-1, 0] }, // 4
      { at: [210, 462], inward: [0, -1] }, // 5
      { at: [266, 462], inward: [0, -1] }, // 6
    ],
    corridors: [
      { at: [H_MID, 420], dir: [0, -1], width: PASSAGE, open: [0, 1, 2] }, // north, to the H-F link
      { at: [H_MID, 420], dir: [0, 1], width: PASSAGE, open: [0, 1, 2] }, // south, to the stair wing
    ],
  },
  {
    id: 'F',
    floors: 4,
    outer: F_FOOTPRINT,
    atrium: fRect(F_ATRIUM.hu, F_ATRIUM.hv),
    gallery: fRect(F_ATRIUM.hu + GALLERY, F_ATRIUM.hv + GALLERY),
    corridors: [
      { at: F_CENTRE, dir: [R, R], width: 22, open: [] }, // to the glass entrance
      { at: [205, 176], dir: [1, 0], width: 15, open: [0, 1, 2, 3] }, // east, to the F-K link
      { at: [H_MID, 190], dir: [0, 1], width: PASSAGE, open: [0, 1, 2, 3] }, // south, to the H-F link
    ],
  },
  {
    id: 'K',
    floors: 3,
    outer: rect(365, 95, 535, 258),
    // Like H: a big open hall in the middle with classrooms all round (same ring depth as H),
    // but every floor is closed over it (no atrium void)
    gallery: rect(394, 124, 506, 229),
    patio: rect(408, 138, 492, 215),
    corridors: [
      { at: [450, 180], dir: [-1, 0], width: 15, open: [0, 1, 2] }, // west, to the F-K link
      { at: [450, 177.5], dir: [1, 0], width: 15, open: [0, 1, 2] }, // east, to the stair wing
    ],
  },
]

// Links between the buildings: glazed halls on every floor (R+3 too, to reach F's top floor)
export const LINKS = [
  // Thin (4.4 m), centred on H; its north end follows F's diagonal wall (x - y = -35.4)
  { id: 'H-F', floors: 4, footprint: [[H_MID - 8, H_MID - 8 + 35.4], [H_MID + 8, H_MID + 8 + 35.4], [H_MID + 8, 345], [H_MID - 8, 345]] as Px[] },
  { id: 'F-K', floors: 4, footprint: rect(284, 150, 367, 210) },
]

// Stair wings: a U staircase (flight up, half landing, flight back above it) per storey.
// `axis` is the direction the stairs climb away from the near landing, which opens onto the
// building or link the wing serves.
export type StairWing = {
  id: string
  floors: number
  footprint: Px[]
  box: { x1: number; y1: number; x2: number; y2: number }
  axis: 'x' | 'y' // climbing along +x or +y from the near landing at x1 / y1
  near: number // near landing depth, pixels
  far: number // far (half) landing depth, pixels
}
const wing = (id: string, floors: number, x1: number, y1: number, x2: number, y2: number, axis: 'x' | 'y', near: number): StairWing => ({
  id, floors, footprint: rect(x1, y1, x2, y2), box: { x1, y1, x2, y2 }, axis, near, far: 7.3,
})
export const STAIR_WINGS: StairWing[] = [
  wing('H', 3, 210, 500, 265, 540, 'y', 14.5), // red glass stairs on H's south side
  wing('K', 3, 535, 160, 600, 195, 'x', 40), // red glass stairs east of K (cafeteria side); doors on its long sides
  wing('H-F link', 4, H_MID - 27, 292, H_MID - 8, 332, 'y', 14.5), // on the link's outer (west) side
  wing('F-K link', 4, 315, 128, 350, 150, 'x', 14.5), // on the link's outer (north) side
]

/** Elevator shafts standing outside a link, and the wall of the link their doors open in */
export const ELEVATORS = [
  { id: 'H-F', floors: 4, footprint: rect(H_MID + 8, 299, H_MID + 16, 309), door: [[H_MID + 8, 299], [H_MID + 8, 309]] as [Px, Px], facing: [-1, 0] as Px },
]

/** F's T staircase in the atrium, along the mirror line: stem from the entrance side, then two arms. */
export const F_STAIRS = {
  stemFrom: 18, // u where the ground-floor stem starts (after the curved first steps)
  stemTo: -8, // u of the half landing's near edge
  landingTo: -16, // u of the half landing's far edge
  stemHalfWidth: 5, // v
  armFrom: 6, // v where the arms leave the landing
  floors: [0, 1], // R -> R+1 and R+1 -> R+2
}
