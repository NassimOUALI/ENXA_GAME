import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { AdeRoom, type AdeLayout } from './AdeRoom'
import { MAP_METERS_PER_PIXEL, mapPixelToWorld } from './constants'
import { InteractDoor } from './InteractDoor'
import { tileTexture, uvsInMeters } from './textures'
import { TO_CAMPUS_FROM_AMPHI, useTravel } from './travel'

// ---------------------------------------------------------------------------------------------
// Inside the espace amphi, its own map (campus x/z, hall floor at y = 0), matching the building outside:
// - glazed lobby on the courtyard (west) side, open onto the central hall under the dome
// - 3 amphitheatres (north, big east, south). Students come in from the hall at the back, onto a
//   landing at the top row (N and S: one centred door, E: two centred doors 40 cm apart); the rows
//   step down to the stage and board at the wide outer end. Teachers have their own door on each
//   side of the stage.
// - north-east wing: a corridor from the hall to side doors onto the top landings of N and E
// - south-east wing: the ADE room (club room), its door on the hall opens with E
// Petal sizes are the ones traced on the map for the outside (Amphitheatre.tsx).
// ---------------------------------------------------------------------------------------------
const PX = MAP_METERS_PER_PIXEL
const [CX, CZ] = mapPixelToWorld(616, 484)
const deg = (a: number) => (a * Math.PI) / 180
type V = [number, number] // local x, z (from the centre of the hall)

const INSET = 1.2 // thick structural walls: inside faces this far in from the outline traced outside
const HUB_H = 9 // hall ceiling under the dome
const LOBBY = { r: 66 * PX, h: 4.6 }
const WING_H = 4.4
const ROW = { depth: 0.95, rise: 0.17 } // one row of seats
const LANDING = 2 // m of flat floor inside the student doors, before the first step down
const STAGE_LEN = 6 // flat floor + platform at the bottom, in front of the board
const DOOR = { w: 1.6, h: 2.3 } // amphitheatre double doors on the hall (both leaves; they open with E)
const WC_DOOR = { w: 1, h: 2.2 }
const ADE_DOOR = { w: 1.1, h: 2.25 }
const ENTRANCE = { w: 2.2, h: 2.6 } // glass entrance: open it with E to go back out

type Petal = { name: string; angle: number; r0: number; r1: number; w0: number; w1: number; h0: number; h1: number }
const PETALS: Petal[] = [
  { name: 'N', angle: -90, r0: 28, r1: 134, w0: 26, w1: 47.5, h0: 7.5, h1: 12 },
  { name: 'E', angle: -2, r0: 28, r1: 174, w0: 28, w1: 70, h0: 8.5, h1: 14 },
  { name: 'S', angle: 90, r0: 28, r1: 136, w0: 23, w1: 49, h0: 7.5, h1: 12 },
]

/** A petal's inside, in metres along its axis (s) and across it (side -1 / +1). */
function geom(p: Petal) {
  const a = deg(p.angle)
  const axis: V = [Math.cos(a), Math.sin(a)]
  const n: V = [-axis[1], axis[0]]
  // inside half-width, linear in s: wi(s) = k s + m
  const k = (p.w1 - p.w0) / (p.r1 - p.r0)
  const m = (p.w0 - k * p.r0) * PX - INSET
  const wi = (s: number) => k * s + m
  const front = p.r0 * PX + 0.3
  const back = p.r1 * PX - 1
  const rows0 = front + LANDING
  const rowCount = Math.max(2, Math.floor((back - STAGE_LEN - rows0) / ROW.depth) + 1)
  const rowsEnd = rows0 + (rowCount - 1) * ROW.depth // stage floor from here on
  const D = rowCount * ROW.rise // how far the stage floor is below the hall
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
  return { p, axis, n, wi, front, back, rows0, rowCount, rowsEnd, D, at, P, ceil, hitCircle, yaw: Math.atan2(-axis[1], axis[0]) }
}
type G = ReturnType<typeof geom>

const WINGS = [
  { a: 'N', as: 1, b: 'E', bs: -1, r: 100 * PX }, // north-east
  { a: 'E', as: 1, b: 'S', bs: -1, r: 108 * PX }, // south-east (ADE room)
]

// ---- geometry helpers -------------------------------------------------------------------------
type Wall = { a: V; b: V; y0: number; ha: number; hb: number } // vertical quad, tops at ha / hb above y0
type Box = { center: [number, number, number]; size: [number, number, number]; yaw: number; pitch?: number }
type Opening = { dist: number; width: number; bottom: number; top: number } // dist from a; bottom/top absolute y
const len = (a: V, b: V) => Math.hypot(b[0] - a[0], b[1] - a[1])
const lerpV = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
const yawOf = (a: V, b: V) => Math.atan2(-(b[1] - a[1]), b[0] - a[0])

/** Wall a-b standing on y0 (heights ha / hb above it) with door / window openings cut out. */
function withOpenings(a: V, b: V, y0: number, ha: number, hb: number, openings: Opening[]): Wall[] {
  const L = len(a, b)
  const h = (t: number) => ha + (hb - ha) * t
  const out: Wall[] = []
  let t = 0
  for (const o of [...openings].sort((x, y) => x.dist - y.dist)) {
    const t0 = Math.max(0, (o.dist - o.width / 2) / L)
    const t1 = Math.min(1, (o.dist + o.width / 2) / L)
    const p0 = lerpV(a, b, t0)
    const p1 = lerpV(a, b, t1)
    if (t0 > t) out.push({ a: lerpV(a, b, t), b: p0, y0, ha: h(t), hb: h(t0) })
    if (o.bottom > y0) out.push({ a: p0, b: p1, y0, ha: o.bottom - y0, hb: o.bottom - y0 })
    out.push({ a: p0, b: p1, y0: o.top, ha: y0 + h(t0) - o.top, hb: y0 + h(t1) - o.top })
    t = t1
  }
  if (t < 1) out.push({ a: lerpV(a, b, t), b, y0, ha: h(t), hb })
  return out
}

function arc(R: number, from: number, to: number, step = deg(4)): V[] {
  const n = Math.max(2, Math.ceil(Math.abs(to - from) / step))
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n
    return [Math.cos(a) * R, Math.sin(a) * R] as V
  })
}
const angleOf = (p: V) => Math.atan2(p[1], p[0])
/** Angles from a to b going the short way round */
function sweep(a: V, b: V) {
  const from = angleOf(a)
  let to = angleOf(b)
  while (to - from > Math.PI) to -= Math.PI * 2
  while (to - from < -Math.PI) to += Math.PI * 2
  return [from, to] as const
}

function quad(w: Wall) {
  const g = new THREE.BufferGeometry()
  const [ax, az] = w.a
  const [bx, bz] = w.b
  const v = [ax, w.y0, az, bx, w.y0, bz, bx, w.y0 + w.hb, bz, ax, w.y0, az, bx, w.y0 + w.hb, bz, ax, w.y0 + w.ha, az]
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
  g.computeVertexNormals()
  return g
}
function flat(points: V[], y: number, holes: V[][] = []) {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, z)))
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, z))))
  const g = new THREE.ShapeGeometry(shape)
  g.rotateX(Math.PI / 2) // (x, y) -> (x, 0, y)
  g.translate(0, y, 0)
  return g.toNonIndexed()
}
/** Prism over a floor outline, from y - depth up to y */
function prism(points: V[], y: number, depth: number) {
  const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, z)))
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false })
  g.rotateX(Math.PI / 2) // extrudes downward from y = 0
  g.translate(0, y, 0)
  return g.toNonIndexed()
}
function box(b: Box) {
  const g = new THREE.BoxGeometry(...b.size)
  if (b.pitch) g.rotateZ(b.pitch)
  g.rotateY(b.yaw)
  g.translate(...b.center)
  return g.toNonIndexed()
}
const wallBox = (w: Wall): Box => {
  const [ax, az] = w.a
  const [bx, bz] = w.b
  const h = Math.max(w.ha, w.hb)
  return { center: [(ax + bx) / 2, w.y0 + h / 2, (az + bz) / 2], size: [len(w.a, w.b), h, 0.3], yaw: yawOf(w.a, w.b) }
}
const toWorld = (p: V, y: number): [number, number, number] => [p[0] + CX, y, p[1] + CZ]
type DoorSpot = { pos: [number, number, number]; yaw: number }
/** A door in wall a-b, `dist` from a, its leaf swinging away from the hall centre */
function doorSpot(a: V, b: V, dist: number): DoorSpot {
  const p = lerpV(a, b, dist / len(a, b))
  let yaw = yawOf(a, b)
  if (Math.sin(yaw) * p[0] + Math.cos(yaw) * p[1] < 0) yaw += Math.PI
  return { pos: toWorld(p, 0), yaw }
}

// ---- the whole interior, in one pass ------------------------------------------------------------
function buildLayout() {
  const G = Object.fromEntries(PETALS.map((p) => [p.name, geom(p)])) as Record<string, G>
  const walls: Wall[] = []
  const glassWalls: Wall[] = []
  const ceilings: THREE.BufferGeometry[] = []
  const solids: Box[] = [] // walkable / blocking boxes: stage, aisle ramps
  const doorLeaves: Box[] = [] // closed teachers' doors
  const tiers: THREE.BufferGeometry[] = []
  const lowFloors: THREE.BufferGeometry[] = [] // amphitheatre floors down at stage level
  const aisleSteps: THREE.BufferGeometry[] = []
  const seats: { pos: [number, number, number]; yaw: number }[] = []
  const desks: THREE.BufferGeometry[] = []
  const deskLegs: THREE.BufferGeometry[] = []
  const blockers: Box[] = [] // invisible collision boxes for props drawn separately
  const rugs: { pos: [number, number, number]; rot: number; len: number; w: number }[] = []
  const lecterns: { pos: [number, number, number]; rot: number }[] = []
  const boards: { pos: [number, number, number]; rot: number; w: number }[] = []
  const hallDoors: DoorSpot[] = []
  const lightStrips: Box[] = [] // glowing ceiling strips
  const lamps: [number, number, number][] = [] // a few soft point lights

  for (const g of Object.values(G)) {
    const { front, back, rows0, rowCount, rowsEnd, D, P, at, ceil, wi, yaw, axis } = g
    // Hall wall: student doors onto the top landing (E: two doors 40 cm apart)
    const fl = P(front, -1)
    const fr = P(front, 1)
    const half = len(fl, fr) / 2
    const ow = DOOR.w + 0.12 // opening = leaf + frame
    const doorAt = g.p.name === 'E' ? [half - 0.2 - ow / 2, half + 0.2 + ow / 2] : [half]
    walls.push(...withOpenings(fl, fr, 0, ceil(front), ceil(front), doorAt.map((dist) => ({ dist, width: ow, bottom: 0, top: DOOR.h + 0.06 }))))
    for (const dist of doorAt) hallDoors.push(doorSpot(fl, fr, dist))
    // Light strips across the ceiling every 5 m, two soft lights over the rows, one over the stage
    for (let s = front + 3; s < back - 1; s += 5) {
      const c = at(s, 0)
      lightStrips.push({ center: [c[0], ceil(s) - 0.05, c[1]], size: [0.35, 0.05, wi(s) * 2 - 2], yaw })
    }
    for (const f of [0.35, 0.7]) {
      const s = front + (back - front) * f
      const c = at(s, 0)
      lamps.push([c[0], ceil(s) - 1.5, c[1]])
    }
    const st = at(back - 4, 0)
    lamps.push([st[0], -D + 4.5, st[1]])
    // Back wall behind the stage, with the board
    walls.push({ a: P(back, 1), b: P(back, -1), y0: -D, ha: ceil(back) + D, hb: ceil(back) + D })
    const bp = at(back - 0.16, 0)
    boards.push({ pos: [bp[0], bp[1], -D + 0.3 + 1.7], rot: Math.atan2(-axis[0], -axis[1]), w: Math.min(8, wi(back) * 2 - 8) })
    // Side walls: teachers' door by the stage on both sides, wing door onto the landing where there is one
    for (const side of [-1, 1]) {
      const a = P(front, side)
      const b = P(back, side)
      const distAt = (s: number) => len(a, P(s, side))
      const sT = rowsEnd + 1.4
      const ops: Opening[] = [{ dist: distAt(sT), width: 1.2, bottom: -D, top: -D + 2.3 }]
      const t0 = P(sT - 0.6, side)
      const t1 = P(sT + 0.6, side)
      const tc = lerpV(t0, t1, 0.5)
      doorLeaves.push({ center: [tc[0], -D + 1.15, tc[1]], size: [1.2, 2.3, 0.08], yaw: yawOf(t0, t1) })
      walls.push(...withOpenings(a, b, -D, ceil(front) + D, ceil(back) + D, ops))
    }
    // Sloping ceiling
    const c = [P(front, -1), P(back, -1), P(back, 1), P(front, 1)]
    const cg = new THREE.BufferGeometry()
    const ys = [ceil(front), ceil(back), ceil(back), ceil(front)]
    const v: number[] = []
    for (const i of [0, 1, 2, 0, 2, 3]) v.push(c[i][0], ys[i], c[i][1])
    cg.setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
    cg.computeVertexNormals()
    ceilings.push(cg)

    // Floor down at stage level, stage platform against the back wall
    lowFloors.push(flat([P(rows0, -1), P(back, -1), P(back, 1), P(rows0, 1)], -D))
    const sc = at(back - 1.6, 0)
    solids.push({ center: [sc[0], -D + 0.15, sc[1]], size: [3.2, 0.3, wi(back - 1.6) * 2 - 4.5], yaw })
    // Top landing inside the student doors, full width
    tiers.push(prism([P(front, -1), P(rows0, -1), P(rows0, 1), P(front, 1)], 0, D))
    // Rows between the two aisles: stacked prisms, row j's top at -j * rise
    // Rows in two blocks: an aisle down each side wall and a walkway down the middle
    const aisle = 1.3
    const MID = 1.2
    const edge = (s: number, side: number, outer: boolean) => at(s, side * (outer ? wi(s) - aisle : MID / 2))
    for (let j = 1; j < rowCount; j++) {
      const se = rows0 + j * ROW.depth
      const y = -j * ROW.rise
      const sd = se - 0.18 // desk top at the edge in front of the seats
      const ss = se - 0.62 // seats, facing the stage
      for (const side of [-1, 1]) {
        tiers.push(prism([edge(rows0, side, false), edge(se, side, false), edge(se, side, true), edge(rows0, side, true)], y, ROW.rise))
        const a0 = MID / 2 + 0.1
        const a1 = wi(sd) - aisle - 0.2
        const dc = at(sd, side * (a0 + a1) / 2)
        desks.push(box({ center: [dc[0], y + 0.74, dc[1]], size: [0.34, 0.04, a1 - a0], yaw }))
        desks.push(box({ center: [dc[0], y + 0.44, dc[1]], size: [0.03, 0.6, a1 - a0], yaw }))
        for (const l of [a0 + 0.05, a1 - 0.05]) {
          const lc = at(sd, side * l)
          deskLegs.push(box({ center: [lc[0], y + 0.37, lc[1]], size: [0.06, 0.74, 0.05], yaw }))
        }
        for (let l = MID / 2 + 0.4; l <= wi(ss) - aisle - 0.35; l += 0.6) seats.push({ pos: [...at(ss, side * l), y] as never, yaw })
      }
    }
    // Aisles: steps to look at, a smooth ramp to walk on
    const aisles: [(s: number) => number, number][] = [
      [(s) => -(wi(s) - aisle / 2), aisle],
      [() => 0, MID],
      [(s) => wi(s) - aisle / 2, aisle],
    ]
    for (const [lat, w] of aisles) {
      const p0 = at(rows0, lat(rows0))
      const p1 = at(rowsEnd, lat(rowsEnd))
      const L = len(p0, p1)
      solids.push({ center: [(p0[0] + p1[0]) / 2, -D / 2 - 0.12, (p0[1] + p1[1]) / 2], size: [Math.hypot(L, D), 0.24, w - 0.1], yaw: yawOf(p0, p1), pitch: Math.atan2(-D, L) })
      for (let s = rows0, i = 1; s < rowsEnd; s += ROW.depth / 2, i++) {
        const top = -i * (ROW.rise / 2)
        const c = at(s + ROW.depth / 4, lat(s))
        if (top + D > 0.01) aisleSteps.push(box({ center: [c[0], (top - D) / 2, c[1]], size: [ROW.depth / 2, top + D, w - 0.1], yaw }))
      }
    }
    // Red rug on the stage floor, wooden lectern on it facing the rows
    const rugS0 = rowsEnd + 0.4
    const rugS1 = back - 3.4
    const rc = at((rugS0 + rugS1) / 2, 0)
    rugs.push({ pos: toWorld(rc, -D + 0.012), rot: yaw, len: rugS1 - rugS0, w: Math.min(7.5, wi(rugS0) * 2 - 3) })
    const lc = at(rowsEnd + 2.2, 1.6)
    lecterns.push({ pos: toWorld(lc, -D), rot: Math.atan2(-axis[0], -axis[1]) })
    blockers.push({ center: [lc[0], -D + 0.55, lc[1]], size: [0.5, 1.1, 0.6], yaw })
  }

  // ---- Central hall, lobby, wings -------------------------------------------------------------
  const N = G.N
  const E = G.E
  const S = G.S
  const Nw = N.P(N.front, -1)
  const Ne = N.P(N.front, 1)
  const En = E.P(E.front, -1)
  const Es = E.P(E.front, 1)
  const Se = S.P(S.front, -1)
  const Sw = S.P(S.front, 1)
  // Hall: open to the lobby on the west and to the north-east wing; the ADE room's door on the south-east
  // North-east wing: the bathrooms, behind a closed door
  walls.push(...withOpenings(Ne, En, 0, HUB_H, HUB_H, [{ dist: len(Ne, En) / 2, width: WC_DOOR.w, bottom: 0, top: WC_DOOR.h }]))
  const wcMid = lerpV(Ne, En, 0.5)
  doorLeaves.push({ center: [wcMid[0], WC_DOOR.h / 2, wcMid[1]], size: [WC_DOOR.w, WC_DOOR.h, 0.08], yaw: yawOf(Ne, En) })
  const wcSign = doorSpot(Ne, En, len(Ne, En) / 2)
  walls.push(...withOpenings(Es, Se, 0, HUB_H, HUB_H, [{ dist: len(Es, Se) / 2, width: ADE_DOOR.w + 0.12, bottom: 0, top: ADE_DOOR.h + 0.06 }]))
  const adeMid = lerpV(Es, Se, 0.5)
  let adeYaw = yawOf(Es, Se)
  // the leaf swings toward local +z: make that point into the room (away from the hall centre)
  if (Math.sin(adeYaw) * adeMid[0] + Math.cos(adeYaw) * adeMid[1] < 0) adeYaw += Math.PI
  walls.push({ a: Sw, b: Nw, y0: LOBBY.h, ha: HUB_H - LOBBY.h, hb: HUB_H - LOBBY.h }) // bulkhead over the lobby
  // Petal hall walls only reach their own ceiling: fill up to the hall ceiling above them
  for (const g of [N, E, S]) {
    const top = g.ceil(g.front)
    if (top < HUB_H) walls.push({ a: g.P(g.front, -1), b: g.P(g.front, 1), y0: top, ha: HUB_H - top, hb: HUB_H - top })
  }
  ceilings.push(flat([Nw, Ne, En, Es, Se, Sw], HUB_H))

  // Lobby: between the north and south amphitheatres' west walls and the glass front
  const lobbyA = N.P(N.hitCircle(LOBBY.r), -1)
  const lobbyB = S.P(S.hitCircle(LOBBY.r), 1)
  // From the north end round the west side (through 180 degrees) to the south end
  const la0 = angleOf(lobbyA)
  let la1 = angleOf(lobbyB)
  while (la1 > la0) la1 -= Math.PI * 2
  const lobbyArc = arc(LOBBY.r, la0, la1)
  let entrance: DoorSpot = { pos: toWorld([-LOBBY.r, 0], 0), yaw: Math.PI / 2 }
  // Glass front with the entrance door due west
  for (let i = 0; i < lobbyArc.length - 1; i++) {
    const a = lobbyArc[i]
    const b = lobbyArc[i + 1]
    const mid = angleOf(lerpV(a, b, 0.5))
    const west = Math.abs(Math.abs(mid) - Math.PI) < deg(3)
    if (west) {
      glassWalls.push(...withOpenings(a, b, 0, LOBBY.h, LOBBY.h, [{ dist: len(a, b) / 2, width: ENTRANCE.w + 0.12, bottom: 0, top: ENTRANCE.h + 0.06 }]))
      entrance = doorSpot(a, b, len(a, b) / 2)
    }
    else glassWalls.push({ a, b, y0: 0, ha: LOBBY.h, hb: LOBBY.h })
  }
  ceilings.push(flat([Nw, ...lobbyArc, Sw], LOBBY.h))

  // Wings: between two amphitheatre walls and the curved outer wall
  const wingEnds: Record<string, number> = {}
  for (const w of WINGS) {
    const A = G[w.a]
    const B = G[w.b]
    const sa = A.hitCircle(w.r)
    const sb = B.hitCircle(w.r)
    wingEnds[w.a + w.b] = Math.min(sa, sb)
    const [f, t] = sweep(A.P(sa, w.as), B.P(sb, w.bs))
    const outer = arc(w.r, f, t)
    for (let i = 0; i < outer.length - 1; i++) walls.push({ a: outer[i], b: outer[i + 1], y0: 0, ha: WING_H, hb: WING_H })
    ceilings.push(flat([A.P(A.front, w.as), ...outer, B.P(B.front, w.bs)], WING_H))
  }

  // Hall-level floor: everything inside the building except the sunken amphitheatres
  const holes = [N, E, S].map((g) => [g.P(g.front, -1), g.P(g.back, -1), g.P(g.back, 1), g.P(g.front, 1)])
  const hallFloor = flat(arc(60, 0, Math.PI * 2, deg(6)), 0.001, holes)

  // ADE room furniture spots, in the south-east wing (E's +1 wall, S's -1 wall)
  const wallFrame = (g: G, side: number) => {
    const a = g.P(10, side)
    const b = g.P(11, side)
    const l = len(a, b)
    const t: V = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
    let nrm: V = [-t[1], t[0]]
    if (nrm[0] * g.n[0] * side + nrm[1] * g.n[1] * side < 0) nrm = [-nrm[0], -nrm[1]]
    const at = (s: number, off: number): V => {
      const p = g.P(s, side)
      return [p[0] + nrm[0] * off, p[1] + nrm[1] * off]
    }
    return { at, nrm, len: (s0: number, s1: number) => len(g.P(s0, side), g.P(s1, side)) }
  }
  const wE = wallFrame(E, 1)
  const wS = wallFrame(S, -1)
  const face = (d: V) => Math.atan2(d[0], d[1])
  const mid = deg(44)
  const center: V = [Math.cos(mid) * 17, Math.sin(mid) * 17]
  const end = wingEnds.ES
  const ade: AdeLayout = {
    fridge: { pos: toWorld(wE.at(12, 0.45), 0), yaw: face(wE.nrm) },
    worktable: { pos: toWorld(wE.at(17.5, 0.45), 0), yaw: face(wE.nrm) },
    doodlesE: { pos: toWorld(wE.at((11 + end - 1) / 2, 0.02), 1.6), yaw: face(wE.nrm), w: wE.len(11, end - 1) },
    doodlesS: { pos: toWorld(wS.at((19 + end - 1) / 2, 0.02), 1.6), yaw: face(wS.nrm), w: wS.len(19, end - 1) },
    whiteboard: { pos: toWorld(wS.at(15.5, 0.03), 1.45), yaw: face(wS.nrm) },
    shelf: { pos: toWorld(wS.at(12, 0.25), 0), yaw: face(wS.nrm) },
    lowTable: { pos: toWorld(center, 0), yaw: mid },
    treasure: { pos: toWorld(wS.at(22, 1.1), 0), yaw: face(wS.nrm) },
    lights: [toWorld([Math.cos(mid) * 13, Math.sin(mid) * 13], WING_H - 0.03), toWorld([Math.cos(mid) * 21, Math.sin(mid) * 21], WING_H - 0.03)],
  }
  lamps.push([0, HUB_H - 2, 0], [-LOBBY.r * 0.6, LOBBY.h - 1, 0], [Math.cos(mid) * 17, WING_H - 1, Math.sin(mid) * 17])

  return {
    walls,
    glassWalls,
    ceilings,
    solids,
    doorLeaves,
    tiers,
    lowFloors,
    hallFloor,
    aisleSteps,
    seats,
    desks,
    deskLegs,
    blockers,
    rugs,
    lecterns,
    boards,
    ade,
    adeDoor: { pos: toWorld(adeMid, 0), yaw: adeYaw },
    hallDoors,
    wcSign,
    entrance,
    lightStrips,
    lamps: lamps.map(([x, y, z]) => [x + CX, y, z + CZ] as [number, number, number]),
    deepest: Math.max(N.D, E.D, S.D),
  }
}

// ---- rendering ---------------------------------------------------------------------------------
export function Amphi() {
  const scene = useMemo(() => {
    const L = buildLayout()
    const T = (g: THREE.BufferGeometry) => g.translate(CX, 0, CZ)
    // Merge into one mesh per material (positions and normals only; textured ones get UVs after)
    const merge = (list: THREE.BufferGeometry[]) => {
      if (!list.length) return null
      const clean = list.map((g) => {
        const c = g.index ? g.toNonIndexed() : g
        for (const name of Object.keys(c.attributes)) if (name !== 'position' && name !== 'normal') c.deleteAttribute(name)
        return c
      })
      return T(mergeGeometries(clean)!)
    }
    const withUvs = (g: THREE.BufferGeometry | null) => {
      if (!g) return null
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2))
      return uvsInMeters(g)
    }
    const floorTex = tileTexture({ meters: 1.2, tiles: 2, base: '#cfc8bb', grout: '#b8b0a2', variation: 0.05 })
    const wood = tileTexture({ meters: 0.9, tiles: 1, base: '#9a6a43', grout: '#7d5332', variation: 0.08 })
    const mats = {
      wall: new THREE.MeshStandardMaterial({ color: '#f2efe9', roughness: 0.9, emissive: '#fffaf2', emissiveIntensity: 0.08, side: THREE.DoubleSide }),
      ceiling: new THREE.MeshStandardMaterial({ color: '#f6f4ef', roughness: 1, emissive: '#ffffff', emissiveIntensity: 0.18, side: THREE.DoubleSide }),
      // frosted: daylight comes through, the empty outside doesn't show
      glass: new THREE.MeshStandardMaterial({ color: '#e4eef2', roughness: 0.35, emissive: '#eef6fa', emissiveIntensity: 0.55, side: THREE.DoubleSide }),
      strip: new THREE.MeshBasicMaterial({ color: '#fffdf4' }),
      floor: new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.6, side: THREE.DoubleSide }),
      tier: new THREE.MeshStandardMaterial({ map: wood, roughness: 0.75 }),
      step: new THREE.MeshStandardMaterial({ color: '#b9b2a6', roughness: 0.8 }),
      solid: new THREE.MeshStandardMaterial({ color: '#d7d1c6', roughness: 0.8 }),
      door: new THREE.MeshStandardMaterial({ color: '#6e1f22', roughness: 0.55 }),
      desk: new THREE.MeshStandardMaterial({ color: '#d9b178', roughness: 0.55 }),
      deskLeg: new THREE.MeshStandardMaterial({ color: '#2c2e31', metalness: 0.4, roughness: 0.5 }),
      seat: new THREE.MeshStandardMaterial({ color: '#d9a35a', roughness: 0.6 }),
      board: new THREE.MeshStandardMaterial({ color: '#f9f9f7', roughness: 0.3 }),
      frame: new THREE.MeshStandardMaterial({ color: '#3a3f43', metalness: 0.5, roughness: 0.45 }),
    }
    const tiers = withUvs(merge(L.tiers))
    const floors = withUvs(merge([L.hallFloor, ...L.lowFloors]))
    return {
      L,
      mats,
      floors,
      walls: merge(L.walls.map(quad)),
      glass: merge(L.glassWalls.map(quad)),
      ceilings: merge(L.ceilings),
      solids: merge(L.solids.map(box)),
      doors: merge(L.doorLeaves.map(box)),
      strips: merge(L.lightStrips.map(box)),
      tiers,
      steps: merge(L.aisleSteps),
      desks: merge(L.desks),
      deskLegs: merge(L.deskLegs),
      colliders: [...L.walls, ...L.glassWalls].map(wallBox),
    }
  }, [])
  const { L, mats } = scene

  const seatGeo = useMemo(() => {
    const cushion = new THREE.BoxGeometry(0.48, 0.08, 0.44).translate(0, 0.44, 0)
    const back = new THREE.BoxGeometry(0.48, 0.5, 0.06).translate(0, 0.7, -0.22)
    return mergeGeometries([cushion.toNonIndexed(), back.toNonIndexed()])!
  }, [])
  const seatMesh = useMemo(() => {
    const mesh = new THREE.InstancedMesh(seatGeo, mats.seat, L.seats.length)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    L.seats.forEach((s, i) => {
      // Facing the stage at the outer end: seat backs (local -z) toward the hall
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, s.yaw + Math.PI / 2)
      m.compose(new THREE.Vector3(s.pos[0] + CX, s.pos[2], s.pos[1] + CZ), q, new THREE.Vector3(1, 1, 1))
      mesh.setMatrixAt(i, m)
    })
    return mesh
  }, [seatGeo, mats.seat, L.seats])

  return (
    <>
      <color attach="background" args={['#dfe8ef']} />
      {/* No shadows: soft sky light, two directional lights so walls facing different ways get
          different shades, and a few warm room lights under the ceiling strips */}
      <ambientLight intensity={0.35} />
      <hemisphereLight args={['#fffaf0', '#b8ad9c', 1.05]} />
      <directionalLight position={[CX + 30, 60, CZ + 20]} intensity={0.9} />
      <directionalLight position={[CX - 40, 25, CZ - 30]} intensity={0.4} color="#e8eefc" />
      {L.lamps.map((p, i) => (
        <pointLight key={i} position={p} intensity={45} distance={26} decay={1.6} color="#fff3df" />
      ))}
      {scene.strips && <mesh geometry={scene.strips} material={mats.strip} />}

      {scene.floors && <mesh geometry={scene.floors} material={mats.floor} />}
      {scene.walls && <mesh geometry={scene.walls} material={mats.wall} />}
      {scene.glass && <mesh geometry={scene.glass} material={mats.glass} />}
      {scene.ceilings && <mesh geometry={scene.ceilings} material={mats.ceiling} />}
      {scene.tiers && <mesh geometry={scene.tiers} material={mats.tier} />}
      {scene.steps && <mesh geometry={scene.steps} material={mats.step} />}
      {scene.solids && <mesh geometry={scene.solids} material={mats.solid} />}
      {scene.doors && <mesh geometry={scene.doors} material={mats.door} />}
      {scene.desks && <mesh geometry={scene.desks} material={mats.desk} />}
      {scene.deskLegs && <mesh geometry={scene.deskLegs} material={mats.deskLeg} />}
      {L.rugs.map((r, i) => (
        <Rug key={i} {...r} />
      ))}
      {L.lecterns.map((l, i) => (
        <Lectern key={i} {...l} />
      ))}
      <primitive object={seatMesh} />
      {/* Boards on the back walls, behind the stages */}
      {L.boards.map((b, i) => (
        <group key={i} position={[b.pos[0] + CX, b.pos[2], b.pos[1] + CZ]} rotation-y={b.rot}>
          <mesh position-z={-0.03} material={mats.frame}>
            <boxGeometry args={[b.w + 0.12, 1.42, 0.04]} />
          </mesh>
          <mesh material={mats.board}>
            <planeGeometry args={[b.w, 1.3]} />
          </mesh>
        </group>
      ))}
      {/* Dome light over the hall */}
      <mesh position={[CX, HUB_H - 0.02, CZ]} rotation-x={Math.PI / 2}>
        <circleGeometry args={[5.5, 40]} />
        <meshBasicMaterial color="#eef6fb" side={THREE.DoubleSide} />
      </mesh>

      <AdeRoom layout={L.ade} />
      <InteractDoor position={L.adeDoor.pos} yaw={L.adeDoor.yaw} width={ADE_DOOR.w} height={ADE_DOOR.h} />
      {L.hallDoors.map((d, i) => (
        <InteractDoor key={i} position={d.pos} yaw={d.yaw} width={DOOR.w} height={DOOR.h} color="#7a3b22" frameColor="#3a3f43" double />
      ))}
      <WcSign spot={L.wcSign} />
      {/* Glass entrance: opening it takes you back out to the campus */}
      <InteractDoor position={L.entrance.pos} yaw={L.entrance.yaw} width={ENTRANCE.w} height={ENTRANCE.h} glass frameColor="#3a3f43" onOpen={() => useTravel.getState().travel(TO_CAMPUS_FROM_AMPHI)} />

      <RigidBody type="fixed" colliders={false}>
        {/* safety net under the deepest stage */}
        <CuboidCollider args={[80, 0.5, 80]} position={[CX, -L.deepest - 1.5, CZ]} />
        {scene.colliders.map((c, i) => (
          <CuboidCollider key={`w${i}`} args={[c.size[0] / 2, c.size[1] / 2, c.size[2] / 2]} position={[c.center[0] + CX, c.center[1], c.center[2] + CZ]} rotation={[0, c.yaw, 0]} friction={0} />
        ))}
        {[...L.solids, ...L.doorLeaves, ...L.blockers].map((c, i) => (
          <CuboidCollider key={`s${i}`} args={[c.size[0] / 2, c.size[1] / 2, c.size[2] / 2]} position={[c.center[0] + CX, c.center[1], c.center[2] + CZ]} rotation={[0, c.yaw, c.pitch ?? 0]} friction={0} />
        ))}
      </RigidBody>
      {/* Floors and rows: exact shapes (hidden copies, so the physics includes them) */}
      <RigidBody type="fixed" colliders="trimesh" includeInvisible>
        {scene.floors && <mesh geometry={scene.floors} visible={false} />}
        {scene.tiers && <mesh geometry={scene.tiers} visible={false} />}
      </RigidBody>

    </>
  )
}

/** Blue WC plate on the hall side of the bathroom door */
function WcSign({ spot }: { spot: { pos: [number, number, number]; yaw: number } }) {
  const tex = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = 128
    c.height = 128
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#1f5fa8'
    ctx.fillRect(0, 0, 128, 128)
    ctx.fillStyle = '#ffffff'
    ctx.font = 'bold 56px sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText('WC', 64, 68)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [])
  // leaf swings toward +z (into the wing): the hall side is -z
  return (
    <mesh position={[spot.pos[0] - Math.sin(spot.yaw) * 0.03, WC_DOOR.h + 0.35, spot.pos[2] - Math.cos(spot.yaw) * 0.03]} rotation-y={spot.yaw + Math.PI}>
      <planeGeometry args={[0.35, 0.35]} />
      <meshBasicMaterial map={tex} />
    </mesh>
  )
}

/** Red Moroccan-style rug: deep red field, cream border, a medallion in the middle */
function rugTexture() {
  // landscape: the long side runs across the stage
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 400
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#efe6d4'
  ctx.fillRect(0, 0, 1024, 400)
  ctx.fillStyle = '#8c1d24'
  ctx.fillRect(40, 40, 944, 320)
  ctx.strokeStyle = '#efe6d4'
  ctx.lineWidth = 5
  ctx.strokeRect(58, 58, 908, 284)
  ctx.fillStyle = '#efe6d4'
  for (const [x, r] of [[512, 80], [250, 45], [774, 45]] as const) {
    ctx.beginPath()
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2
      const rr = k % 2 ? r * 0.65 : r
      ctx.lineTo(x + Math.cos(a) * rr, 200 + Math.sin(a) * rr)
    }
    ctx.closePath()
    ctx.fill()
  }
  ctx.fillStyle = '#8c1d24'
  ctx.beginPath()
  ctx.arc(512, 200, 24, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#b8323a'
  for (let x = 20; x < 1024; x += 40) {
    ctx.fillRect(x, 12, 14, 14)
    ctx.fillRect(x, 374, 14, 14)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

function Rug({ pos, rot, len, w }: { pos: [number, number, number]; rot: number; len: number; w: number }) {
  const tex = useMemo(rugTexture, [])
  // plane's height (v) runs along the petal axis
  return (
    <mesh position={pos} rotation={[-Math.PI / 2, 0, rot + Math.PI / 2]}>
      <planeGeometry args={[w, len]} />
      <meshStandardMaterial map={tex} roughness={0.95} />
    </mesh>
  )
}

/** Light wooden lectern with a slanted top and an open shelf, facing the rows */
function Lectern({ pos, rot }: { pos: [number, number, number]; rot: number }) {
  const wood = <meshStandardMaterial color="#c99a5b" roughness={0.55} />
  return (
    <group position={pos} rotation-y={rot}>
      {/* sides and back (the speaker stands on the -z side) */}
      {[-0.24, 0.24].map((x) => (
        <mesh key={x} position={[x, 0.5, 0]}>
          <boxGeometry args={[0.03, 1, 0.5]} />
          {wood}
        </mesh>
      ))}
      <mesh position={[0, 0.5, 0.235]}>
        <boxGeometry args={[0.5, 1, 0.03]} />
        {wood}
      </mesh>
      <mesh position={[0, 0.03, 0]}>
        <boxGeometry args={[0.56, 0.06, 0.56]} />
        {wood}
      </mesh>
      <mesh position={[0, 0.45, 0]}>
        <boxGeometry args={[0.46, 0.02, 0.46]} />
        {wood}
      </mesh>
      {/* slanted top with a lip, laptop on it */}
      <mesh position={[0, 1.06, -0.02]} rotation-x={0.18}>
        <boxGeometry args={[0.6, 0.04, 0.6]} />
        {wood}
      </mesh>
      <mesh position={[0, 1.12, 0.02]} rotation-x={0.18}>
        <boxGeometry args={[0.36, 0.02, 0.24]} />
        <meshStandardMaterial color="#5b5f66" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[0, 1.24, 0.13]} rotation-x={-0.25}>
        <boxGeometry args={[0.36, 0.24, 0.01]} />
        <meshStandardMaterial color="#1a2340" emissive="#2a4a8a" emissiveIntensity={0.6} />
      </mesh>
    </group>
  )
}
