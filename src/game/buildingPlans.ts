import type { Px } from './Ground'

// ---------------------------------------------------------------------------------------------
// Floor plans of the teaching buildings H, F, K, their links and stair wings, in map pixels.
// Shared by the campus (outside shells) and the interior map (Buildings.tsx), so doors, stairs
// and links line up inside and out.
// ---------------------------------------------------------------------------------------------
export const FLOOR_H = 3.6 // m per storey
// The Imprimerie: a 16 m x 6 m corner cut out of K on every floor (open to the sky), at its
// north-west corner beside the prayer container; the door is on the back wall, in the inner corner
export const IMPRIMERIE = { x1: 365, x2: 365 + 16 / 0.275, y: 120, depth: 6 / 0.275 }

export const rect = (x1: number, y1: number, x2: number, y2: number): Px[] => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]

// F is turned 45 degrees and mirror-symmetric across the line from its north-west end to the
// glass entrance. Its plan is written in that turned frame: u runs north-west -> south-east
// (towards the entrance), v runs south-west -> north-east, both in pixels from the atrium centre.
export const F_CENTRE: Px = [205, 184.5]
const R = Math.SQRT1_2
export const fToPx = (u: number, v: number): Px => [F_CENTRE[0] + (u + v) * R, F_CENTRE[1] + (u - v) * R]
const F_HALF: [number, number][] = [[-81.5, 28], [-63, 28], [-63, 42], [-30, 75], [37.5, 75], [63, 49.5], [63, 39.5], [108, 39.5]]
const mirrorHalf = (half: [number, number][]): Px[] =>
  [...half, ...half.slice().reverse().map(([u, v]): [number, number] => [u, -v])].map(([u, v]) => fToPx(u, v))
export const F_FOOTPRINT: Px[] = mirrorHalf(F_HALF)
/** F's north-west porch: a recess across the whole ground floor of that end, open at both sides; `depth` in pixels */
export const F_PORCH = { hv: 28, depth: 11.6 }
/** F's ground floor: the footprint with the porch cut out of its north-west end */
export const F_GROUND: Px[] = mirrorHalf([[-81.5 + F_PORCH.depth, F_PORCH.hv], ...F_HALF.slice(1)])
/** The glass entrance face (u = 108), north-east end first */
export const F_ENTRANCE: [Px, Px] = [fToPx(108, 39.5), fToPx(108, -39.5)]
export const F_ATRIUM = { hu: 20.5, hv: 31.5 } // half sizes of the skylit atrium, pixels
const fRect = (hu: number, hv: number): Px[] => [fToPx(-hu, hv), fToPx(hu, hv), fToPx(hu, -hv), fToPx(-hu, -hv)]

/** Gallery (walkway round the atrium) width, pixels (3 m) */
const GALLERY = 11
/** Passages through H's ring to the H-F link and the stair wing: as wide as the link (4.4 m), pixels */
const PASSAGE = 16
/** H's centre line (x): the passages to F and to the stair wing, and the H-F link, sit on it */
const H_MID = 222
/** The F-K link's centre line (y): from F's inner east corner, mirror of the H-F link */
const F_K_MID = 201.5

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
  /** Classroom doors on every floor, placed by hand: where, which way the walkway is, and which
   *  class of the floor they open into (doors of the same class share its number) */
  doors?: { at: Px; inward: Px; room: number }[]
  /** K's top floor: roofless patio in the middle of the hall, walled with windows (offices round it) */
  patio?: Px[]
}

export const PLANS: BuildingPlan[] = [
  {
    id: 'H',
    floors: 3,
    outer: rect(130, 345, 314, 500),
    atrium: rect(179, 394, 265, 451),
    gallery: rect(179 - GALLERY, 394 - GALLERY, 265 + GALLERY, 451 + GALLERY),
    lantern: true,
    // 6 classes per floor, numbered H1-H6 on the ground floor, H7-H12 on the 1st, H13-H18 on the
    // 2nd. On each floor: the pair by the stair wing (left, right), the pair by the link (a door on
    // the gallery and one at the link end of the passage; H9 / H10 on the 1st floor), then the two
    // long sides (a door at each end). Left = west.
    doors: [
      { at: [194, 462], inward: [0, -1], room: 1 },
      { at: [250, 462], inward: [0, -1], room: 2 },
      { at: [189, 383], inward: [0, 1], room: 3 },
      { at: [H_MID - PASSAGE / 2, 352], inward: [1, 0], room: 3 },
      { at: [255, 383], inward: [0, 1], room: 4 },
      { at: [H_MID + PASSAGE / 2, 352], inward: [-1, 0], room: 4 },
      { at: [168, 390], inward: [1, 0], room: 5 },
      { at: [168, 455], inward: [1, 0], room: 5 },
      { at: [276, 390], inward: [-1, 0], room: 6 },
      { at: [276, 455], inward: [-1, 0], room: 6 },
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
      { at: [205, F_K_MID], dir: [1, 0], width: PASSAGE, open: [0, 1, 2, 3] }, // east, to the F-K link
      { at: [H_MID, 180], dir: [0, 1], width: PASSAGE, open: [0, 1, 2, 3] }, // south, to the H-F link
    ],
  },
  {
    id: 'K',
    floors: 3,
    outer: rect(365, 120, 535, 283), // centred on the F-K link's line (y 201.5)
    // Like H: a big open hall in the middle with classrooms all round (same ring depth as H),
    // but every floor is closed over it (no atrium void)
    gallery: rect(394, 149, 506, 254),
    patio: rect(408, 163, 492, 240),
    corridors: [
      { at: [450, F_K_MID], dir: [-1, 0], width: PASSAGE, open: [0, 1, 2] }, // west, to the F-K link
      { at: [450, F_K_MID], dir: [1, 0], width: 15, open: [0, 1, 2] }, // east, to the stair wing
    ],
  },
]

// Links between the buildings: glazed halls on every floor (R+3 too, to reach F's top floor)
export const LINKS = [
  // Thin (4.4 m), centred on H; its north end fits into F's inner corner by its entrance wing
  { id: 'H-F', floors: 4, footprint: [[H_MID - 8, 264], fToPx(63, -49.5), fToPx(63, -39.5), [H_MID + 8, H_MID + 8 + 35.4], [H_MID + 8, 345], [H_MID - 8, 345]] as Px[] },
  // The mirror of it on F's east side, running to K
  { id: 'F-K', floors: 4, footprint: [[284.5, F_K_MID - 8], [365, F_K_MID - 8], [365, F_K_MID + 8], [F_K_MID + 8 + 76.4, F_K_MID + 8], fToPx(63, 39.5), fToPx(63, 49.5)] as Px[] },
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
  /** Near landing at x2 / y2, climbing towards x1 / y1 */
  reverse?: boolean
}
const wing = (id: string, floors: number, x1: number, y1: number, x2: number, y2: number, axis: 'x' | 'y', near: number, reverse = false): StairWing => ({
  id, floors, footprint: rect(x1, y1, x2, y2), box: { x1, y1, x2, y2 }, axis, near, far: 7.3, reverse,
})
export const STAIR_WINGS: StairWing[] = [
  wing('H', 3, 194, 500, 249, 540, 'y', 14.5), // red glass stairs on H's south side
  wing('K', 3, 535, 184, 600, 219, 'x', 40), // red glass stairs east of K (cafeteria side); doors on its long sides
  wing('H-F link', 4, H_MID - 48, 302, H_MID - 8, 321, 'x', 14.5, true), // on the link's west side, lying east-west, entered from the link
  wing('F-K link', 4, 316, F_K_MID - 48, 335, F_K_MID - 8, 'y', 14.5, true), // on the link's north side, lying north-south, entered from the link
]

/** Double door (2.4 m) between a link and its stair wing: the doorway, and the yaw that swings
 *  the leaves into the stairs */
const STAIR_DOOR_HALF = 4.35
/** K's top-floor patio: a door in its west and east walls, on the line of the F-K link and the stair wing */
export const K_PATIO_DOORS: { a: Px; b: Px; yaw: number }[] = [
  { a: [408, F_K_MID - 3.3], b: [408, F_K_MID + 3.3], yaw: Math.PI / 2 },
  { a: [492, F_K_MID - 3.3], b: [492, F_K_MID + 3.3], yaw: -Math.PI / 2 },
]

export function linkStairDoor(w: StairWing): { a: Px; b: Px; yaw: number } | null {
  const { x1, y1, x2, y2 } = w.box
  if (w.id === 'H-F link') return { a: [x2, (y1 + y2) / 2 - STAIR_DOOR_HALF], b: [x2, (y1 + y2) / 2 + STAIR_DOOR_HALF], yaw: -Math.PI / 2 }
  if (w.id === 'F-K link') return { a: [(x1 + x2) / 2 - STAIR_DOOR_HALF, y2], b: [(x1 + x2) / 2 + STAIR_DOOR_HALF, y2], yaw: Math.PI }
  return null
}

/** Elevator shafts standing outside a link, and the wall of the link their doors open in */
export const ELEVATORS = [
  { id: 'H-F', floors: 4, footprint: rect(H_MID + 8, 299, H_MID + 16, 309), door: [[H_MID + 8, 299], [H_MID + 8, 309]] as [Px, Px], facing: [-1, 0] as Px },
  { id: 'F-K', floors: 4, footprint: rect(321, F_K_MID + 8, 331, F_K_MID + 16), door: [[321, F_K_MID + 8], [331, F_K_MID + 8]] as [Px, Px], facing: [0, -1] as Px },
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
