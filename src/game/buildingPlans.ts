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
    atrium: rect(186, 385, 290, 460),
    gallery: rect(186 - GALLERY, 385 - GALLERY, 290 + GALLERY, 460 + GALLERY),
    lantern: true,
    // 6 classes round the gallery: 1 and 2 either side of the passage to F (a door on the gallery
    // and one inside the passage), 3 and 4 down the long sides (a door at each end), 5 and 6
    // either side of the passage to the stair wing
    doors: [
      { at: [184, 374], inward: [0, 1] },
      { at: [197.5, 361], inward: [1, 0] },
      { at: [264, 374], inward: [0, 1] },
      { at: [212.5, 361], inward: [-1, 0] },
      { at: [175, 384], inward: [1, 0] },
      { at: [175, 461], inward: [1, 0] },
      { at: [301, 384], inward: [-1, 0] },
      { at: [301, 461], inward: [-1, 0] },
      { at: [199, 471], inward: [0, -1] },
      { at: [276, 471], inward: [0, -1] },
    ],
    corridors: [
      { at: [205, 420], dir: [0, -1], width: 15, open: [0, 1, 2] }, // north, to the H-F link
      { at: [237.5, 420], dir: [0, 1], width: 15, open: [0, 1, 2] }, // south, to the stair wing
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
      { at: [205, 184.5], dir: [0, 1], width: 15, open: [0, 1, 2, 3] }, // south, to the H-F link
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
  { id: 'H-F', floors: 4, footprint: rect(165, 262, 245, 349) },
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
  wing('H-F link', 4, 146, 292, 165, 332, 'y', 14.5), // on the link's outer (west) side
  wing('F-K link', 4, 315, 128, 350, 150, 'x', 14.5), // on the link's outer (north) side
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
