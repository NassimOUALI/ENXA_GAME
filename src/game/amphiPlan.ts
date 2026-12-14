import { CURB_HEIGHT, MAP_METERS_PER_PIXEL, mapPixelToWorld } from './constants'

// ---------------------------------------------------------------------------------------------
// Shared plan of the espace amphi: the outside (Amphitheatre.tsx, campus map), the inside
// (Amphi.tsx, its own map) and the doors between them (travel.ts) all read their sizes here,
// so a door outside always lands by the same door inside.
// Local x, z are metres from the centre of the round hall (map pixel 616, 484); angles are
// measured on the map image (0 = east, 90 = south).
// ---------------------------------------------------------------------------------------------
export const PX = MAP_METERS_PER_PIXEL
export const [CX, CZ] = mapPixelToWorld(616, 484)
export const deg = (a: number) => (a * Math.PI) / 180
export type V = [number, number]

export const INSET = 1.2 // thick structural walls: inside faces this far in from the outline traced outside
export const ROW = { depth: 0.95, rise: 0.17 } // one row of seats
export const LANDING = 2 // m of flat floor inside the student doors, before the first step down
export const STAGE_LEN = 6 // flat floor + platform at the bottom, in front of the board
export const STEP = { rise: 0.17, depth: 0.3, count: 6 } // curved steps up to amphi E
export const E_LIFT = STEP.rise * STEP.count // amphi E's doors and whole interior sit this high
export const LOBBY_R = 66 * PX // the glass front of the lobby
export const ENTRANCE = { w: 1.8, h: 2.6 } // one glass double door; two side by side on each layer
export const VESTIBULE = { w: 4.6, depth: 2.6 }
export const ENTRANCE_OFF = 0.15 + (ENTRANCE.w + 0.12) / 2 // each door's centre from the vestibule's middle
export const PODIUM = 0.75 // the entrance terrace outside, above the campus ground
export const TEACHER_DOOR = { w: 1.2, h: 2.3 }
export const SLIT = { w: 0.25, every: 4 } // tall narrow windows along the amphitheatres' side walls

export type Petal = { name: string; angle: number; r0: number; r1: number; w0: number; w1: number; h0: number; h1: number }
// r = distance from the centre, w = half-width (map pixels), h = roof height at each end
export const PETALS: Petal[] = [
  { name: 'N', angle: -90, r0: 28, r1: 134, w0: 26, w1: 47.5, h0: 7.5, h1: 12 },
  { name: 'E', angle: -2, r0: 28, r1: 174, w0: 28, w1: 70, h0: 8.5, h1: 14 },
  { name: 'S', angle: 90, r0: 28, r1: 136, w0: 23, w1: 49, h0: 7.5, h1: 12 },
]

/** A petal's inside, in metres along its axis (s) and across it (side -1 / +1). */
export function geom(p: Petal) {
  const a = deg(p.angle)
  const axis: V = [Math.cos(a), Math.sin(a)]
  const n: V = [-axis[1], axis[0]]
  // half-widths, linear in s: outside face wo(s), inside face wi(s)
  const k = (p.w1 - p.w0) / (p.r1 - p.r0)
  const wo = (s: number) => k * s + (p.w0 - k * p.r0) * PX
  const wi = (s: number) => wo(s) - INSET
  const m = (p.w0 - k * p.r0) * PX - INSET
  const front = p.r0 * PX + 0.3
  const back = p.r1 * PX - 1
  const rows0 = front + LANDING
  const rowCount = Math.max(2, Math.floor((back - STAGE_LEN - rows0) / ROW.depth) + 1)
  const rowsEnd = rows0 + (rowCount - 1) * ROW.depth // stage floor from here on
  const D = rowCount * ROW.rise // how far the stage floor is below the hall
  const lift = p.name === 'E' ? E_LIFT : 0 // E's whole interior sits up on the landing
  const teacherS = rowsEnd + 1.4 // the teachers' doors, one in each side wall by the stage
  const at = (s: number, lateral: number): V => [axis[0] * s + n[0] * lateral, axis[1] * s + n[1] * lateral]
  const P = (s: number, side: number) => at(s, side * wi(s))
  const ceil = (s: number) => p.h0 + ((p.h1 - p.h0) * (s - front)) / (back - front)
  /** s where the inside wall on this side meets a circle of radius R around the hall centre */
  const hitCircle = (R: number) => {
    const A = 1 + k * k
    const B = 2 * k * m
    const C = m * m - R * R
    return (-B + Math.sqrt(B * B - 4 * A * C)) / (2 * A)
  }
  /** s of each window slit along the side walls, over the rows */
  const slits: number[] = []
  for (let s = rows0 + 2; s < rowsEnd - 1; s += SLIT.every) slits.push(s)
  return { p, axis, n, wi, wo, front, back, rows0, rowCount, rowsEnd, D, lift, teacherS, slits, at, P, ceil, hitCircle, yaw: Math.atan2(-axis[1], axis[0]) }
}
export type G = ReturnType<typeof geom>
export const GEOMS: G[] = PETALS.map(geom)

/** Facing yaw (player and camera convention: yaw -PI/2 looks toward +x) for a direction on the ground */
const facing = (d: V) => Math.atan2(-d[0], -d[1])
/** Door yaw for a wall along `along`, its leaf swinging toward `swing` */
function doorYaw(along: V, swing: V) {
  let yaw = Math.atan2(-along[1], along[0])
  if (Math.sin(yaw) * swing[0] + Math.cos(yaw) * swing[1] < 0) yaw += Math.PI
  return yaw
}
const world = (p: V, y: number): [number, number, number] => [p[0] + CX, y, p[1] + CZ]

/** The teachers' doors by each stage: the same door seen from inside and from outside */
export const AMPHI_SIDE_DOORS = GEOMS.flatMap((g) =>
  [-1, 1].map((side) => {
    const s = g.teacherS
    const out: V = [g.n[0] * side, g.n[1] * side] // away from the amphitheatre's middle
    const along: V = [g.axis[0] + g.n[0] * side * (g.wo(1) - g.wo(0)), g.axis[1] + g.n[1] * side * (g.wo(1) - g.wo(0))]
    const stage = -g.D + g.lift
    return {
      id: `${g.p.name}${side < 0 ? 'L' : 'R'}`,
      title: `Amphi ${g.p.name}`,
      inside: { pos: world(g.at(s, side * g.wi(s)), stage), yaw: doorYaw(along, out) },
      outside: { pos: world(g.at(s, side * (g.wo(s) + 0.04)), CURB_HEIGHT), yaw: doorYaw(along, out) },
      arriveIn: { position: world(g.at(s, side * (g.wi(s) - 1.3)), stage + 1), yaw: facing([-out[0], -out[1]]) },
      arriveOut: { position: world(g.at(s, side * (g.wo(s) + 1.6)), CURB_HEIGHT + 1), yaw: facing(out) },
    }
  }),
)

/** Where a wave's enemies come in when you are inside the espace amphi: the lobby's ends, each stage */
export const AMPHI_SPAWNS: [number, number, number][] = [
  world([-14, -9], 0),
  world([-14, 9], 0),
  ...GEOMS.map((g) => world(g.at(g.back - 4.5, 0), -g.D + g.lift)),
]
