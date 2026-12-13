import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { AdeRoom, type AdeLayout } from './AdeRoom'
import { MAP_METERS_PER_PIXEL, mapPixelToWorld } from './constants'
import { InteractDoor } from './InteractDoor'
import { perforatedTexture, terrazzoTexture, tileTexture, uvsInMeters } from './textures'
import { TO_CAMPUS_FROM_AMPHI, useTravel } from './travel'

// ---------------------------------------------------------------------------------------------
// Inside the espace amphi, its own map (campus x/z, hall floor at y = 0), matching the building outside:
// - glazed lobby on the courtyard (west) side. The entrance (where you arrive) is a vestibule: a pair
//   of glass doors to the campus, one shared space, a pair of glass doors into the lobby
// - round central hall: a ring of 10 tall grey columns carrying a white drum with a band of windows,
//   a lower ceiling with round lights outside the ring, beige terrazzo with dark grey inlays
// - 3 amphitheatres (north, big east, south). Students come in from the hall at the back, onto a
//   landing at the top row (N and S: one double door, E: two doors 40 cm apart up 6 curved steps);
//   the rows step down to the stage and board at the wide outer end. Teachers have their own door
//   on each side of the stage. Maroon sunburst doors with a red "Amphi" plate.
// - north-east wing: an open corridor off the hall, the WC door at its end
// - south-east wing: the ADE room (club room), its double door on the hall opens with E, a small
//   closed door beside it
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
const DOOR = { w: 1.8, h: 2.3 } // amphitheatre double doors on the hall (both leaves; they open with E)
const WC_DOOR = { w: 1, h: 2.2 }
const ADE_DOOR = { w: 1.8, h: 2.3 } // double
const SMALL_DOOR = { w: 0.85, h: 2.2 } // closed, beside the ADE door
const CORRIDOR = { w: 1.8, h: 2.6 } // open doorway onto the north-east corridor
const ENTRANCE = { w: 1.8, h: 2.6 } // one glass double door; two side by side on each layer
const VESTIBULE = { w: 4.6, depth: 2.6 }
const ENTRANCE_OFF = 0.15 + (ENTRANCE.w + 0.12) / 2 // each door's centre from the vestibule's middle
const RING_H = 4.6 // hall ceiling outside the column ring (same as the lobby)
const DRUM_R = 4.6 // radius of the column ring and the drum it carries
const COLUMNS = 10
const STEP = { rise: 0.17, depth: 0.3, count: 6 } // curved steps up to amphi E
const E_LIFT = STEP.rise * STEP.count // amphi E's doors and whole interior sit this high
const LAND_R = 6.8 // the landing's curved front edge, from the hall centre
const polar = (r: number, a: number): V => [Math.cos(a) * r, Math.sin(a) * r]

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
  const amphiCeilings: THREE.BufferGeometry[] = [] // perforated acoustic panels
  const darkBits: Box[] = [] // black wall slits, speakers, projector rods
  const projectors: Box[] = []
  const rails: Box[] = []
  const hallSteps: THREE.BufferGeometry[] = []
  const ramps: THREE.BufferGeometry[] = [] // hidden: what you actually walk on over the curved steps
  const plates: { pos: [number, number, number]; yaw: number; label: string }[] = []
  const flags: { pos: [number, number, number]; rot: number }[] = []
  const chairs: { pos: [number, number, number]; rot: number }[] = []
  const boards: { pos: [number, number, number]; rot: number; w: number }[] = []
  const hallDoors: DoorSpot[] = []
  const lightStrips: Box[] = [] // glowing ceiling strips
  const lamps: [number, number, number][] = [] // a few soft point lights

  for (const g of Object.values(G)) {
    const { front, back, rows0, rowCount, rowsEnd, D, P, at, ceil, wi, yaw, axis } = g
    const b = g.p.name === 'E' ? E_LIFT : 0 // E's whole interior sits up on the landing
    const face = Math.atan2(-axis[0], -axis[1]) // looking back at the rows from the stage
    // Hall wall: student doors onto the top landing (E: two doors 40 cm apart)
    const fl = P(front, -1)
    const fr = P(front, 1)
    const half = len(fl, fr) / 2
    const ow = DOOR.w + 0.12 // opening = leaf + frame
    const doorAt = g.p.name === 'E' ? [half - 0.2 - ow / 2, half + 0.2 + ow / 2] : [half]
    walls.push(...withOpenings(fl, fr, 0, ceil(front) + b, ceil(front) + b, doorAt.map((dist) => ({ dist, width: ow, bottom: b, top: b + DOOR.h + 0.06 }))))
    for (const dist of doorAt) {
      const d = doorSpot(fl, fr, dist)
      d.pos[1] = b
      hallDoors.push(d)
      // red "Amphi" plate beside the door (outside the pair for E)
      const out = dist < half - 0.01 ? -1 : 1
      const ps = doorSpot(fl, fr, dist + out * (ow / 2 + 0.4))
      plates.push({ pos: [ps.pos[0], b + 1.55, ps.pos[2]], yaw: ps.yaw, label: g.p.name })
    }
    // Light strips across the ceiling every 5 m, two soft lights over the rows, one over the stage
    for (let s = front + 3; s < back - 1; s += 5) {
      const c = at(s, 0)
      lightStrips.push({ center: [c[0], ceil(s) + b - 0.05, c[1]], size: [0.35, 0.05, wi(s) * 2 - 2], yaw })
    }
    for (const f of [0.35, 0.7]) {
      const s = front + (back - front) * f
      const c = at(s, 0)
      lamps.push([c[0], ceil(s) + b - 1.5, c[1]])
    }
    const st = at(back - 4, 0)
    lamps.push([st[0], -D + b + 4.5, st[1]])
    // Projector hanging over the middle of the rows, aimed at the board
    const pj = front + (back - front) * 0.45
    const pc = at(pj, 0)
    projectors.push({ center: [pc[0], ceil(pj) + b - 0.75, pc[1]], size: [0.45, 0.18, 0.4], yaw })
    darkBits.push({ center: [pc[0], ceil(pj) + b - 0.35, pc[1]], size: [0.05, 0.7, 0.05], yaw })
    // Back wall behind the stage, with the board (green strip under it), a flag and a chair
    walls.push({ a: P(back, 1), b: P(back, -1), y0: -D + b, ha: ceil(back) + D, hb: ceil(back) + D })
    const bp = at(back - 0.16, 0)
    boards.push({ pos: [bp[0], bp[1], -D + b + 0.3 + 1.7], rot: face, w: Math.min(8, wi(back) * 2 - 8) })
    const fp = at(back - 0.9, wi(back) - 3)
    flags.push({ pos: toWorld(fp, -D + b + 0.3), rot: face })
    blockers.push({ center: [fp[0], -D + b + 1.3, fp[1]], size: [0.3, 2, 0.3], yaw })
    const cp = at(back - 2.6, -2.2)
    chairs.push({ pos: toWorld(cp, -D + b + 0.3), rot: face })
    // Side walls: teachers' door by the stage on both sides, tall black slits, speakers near the stage
    for (const side of [-1, 1]) {
      const a = P(front, side)
      const e = P(back, side)
      const wy = yawOf(a, e)
      const distAt = (s: number) => len(a, P(s, side))
      const sT = rowsEnd + 1.4
      const ops: Opening[] = [{ dist: distAt(sT), width: 1.2, bottom: -D + b, top: -D + b + 2.3 }]
      const t0 = P(sT - 0.6, side)
      const t1 = P(sT + 0.6, side)
      const tc = lerpV(t0, t1, 0.5)
      doorLeaves.push({ center: [tc[0], -D + b + 1.15, tc[1]], size: [1.2, 2.3, 0.08], yaw: wy })
      walls.push(...withOpenings(a, e, -D + b, ceil(front) + D, ceil(back) + D, ops))
      const floorAt = (s: number) => Math.max(-D, -Math.max(0, Math.round((s - rows0) / ROW.depth)) * ROW.rise)
      for (let s = rows0 + 2; s < rowsEnd - 1; s += 4) {
        const c = at(s, side * (wi(s) - 0.03))
        const y0 = floorAt(s) + b + 1.3
        const h = Math.min(3.6, ceil(s) + b - 0.6 - y0)
        darkBits.push({ center: [c[0], y0 + h / 2, c[1]], size: [0.16, h, 0.04], yaw: wy })
      }
      const sp = at(rowsEnd + 0.6, side * (wi(rowsEnd + 0.6) - 0.3))
      darkBits.push({ center: [sp[0], -D + b + 4.4, sp[1]], size: [0.4, 0.6, 0.35], yaw: wy })
    }
    // Sloping ceiling: perforated acoustic panels
    const c = [P(front, -1), P(back, -1), P(back, 1), P(front, 1)]
    const cg = new THREE.BufferGeometry()
    const ys = [ceil(front), ceil(back), ceil(back), ceil(front)].map((y) => y + b)
    const v: number[] = []
    for (const i of [0, 1, 2, 0, 2, 3]) v.push(c[i][0], ys[i], c[i][1])
    cg.setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
    cg.computeVertexNormals()
    amphiCeilings.push(cg)

    // Floor down at stage level, stage platform against the back wall
    lowFloors.push(flat([P(rows0, -1), P(back, -1), P(back, 1), P(rows0, 1)], -D + b))
    const sc = at(back - 1.6, 0)
    solids.push({ center: [sc[0], -D + b + 0.15, sc[1]], size: [3.2, 0.3, wi(back - 1.6) * 2 - 4.5], yaw })
    // Top landing inside the student doors, full width
    tiers.push(prism([P(front, -1), P(rows0, -1), P(rows0, 1), P(front, 1)], b, D + b))
    // Rows in two blocks: an aisle down each side wall and a walkway down the middle
    const aisle = 1.3
    const MID = 1.2
    const edge = (s: number, side: number, outer: boolean) => at(s, side * (outer ? wi(s) - aisle : MID / 2))
    for (let j = 1; j < rowCount; j++) {
      const se = rows0 + j * ROW.depth
      const y = -j * ROW.rise + b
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
      solids.push({ center: [(p0[0] + p1[0]) / 2, -D / 2 - 0.12 + b, (p0[1] + p1[1]) / 2], size: [Math.hypot(L, D), 0.24, w - 0.1], yaw: yawOf(p0, p1), pitch: Math.atan2(-D, L) })
      for (let s = rows0, i = 1; s < rowsEnd; s += ROW.depth / 2, i++) {
        const top = -i * (ROW.rise / 2)
        const c = at(s + ROW.depth / 4, lat(s))
        if (top + D > 0.01) aisleSteps.push(box({ center: [c[0], (top - D) / 2 + b, c[1]], size: [ROW.depth / 2, top + D, w - 0.1], yaw }))
      }
    }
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
  // Hall: open to the lobby on the west and, through a doorway, to the north-east corridor
  walls.push(...withOpenings(Ne, En, 0, RING_H, RING_H, [{ dist: len(Ne, En) / 2, width: CORRIDOR.w, bottom: 0, top: CORRIDOR.h }]))
  // South-east: the ADE room's double door next to the steps, a small closed door beside it
  const adeDist = 0.2 + (ADE_DOOR.w + 0.12) / 2
  const smallDist = 0.2 + ADE_DOOR.w + 0.12 + 0.25 + (SMALL_DOOR.w + 0.12) / 2
  walls.push(...withOpenings(Es, Se, 0, RING_H, RING_H, [
    { dist: adeDist, width: ADE_DOOR.w + 0.12, bottom: 0, top: ADE_DOOR.h + 0.06 },
    { dist: smallDist, width: SMALL_DOOR.w + 0.12, bottom: 0, top: SMALL_DOOR.h + 0.06 },
  ]))
  const adeDoor = doorSpot(Es, Se, adeDist)
  const sm = lerpV(Es, Se, smallDist / len(Es, Se))
  doorLeaves.push({ center: [sm[0], SMALL_DOOR.h / 2, sm[1]], size: [SMALL_DOOR.w, SMALL_DOOR.h, 0.08], yaw: yawOf(Es, Se) })

  // Column ring and drum: a white band, a band of windows, a white band up to the top ceiling
  const columns: V[] = Array.from({ length: COLUMNS }, (_, i) => polar(DRUM_R, deg(18) + (i * Math.PI * 2) / COLUMNS))
  for (const c of columns) blockers.push({ center: [c[0], RING_H / 2, c[1]], size: [0.6, RING_H, 0.6], yaw: 0 })
  const drum = arc(DRUM_R, 0, Math.PI * 2, deg(9))
  for (let i = 0; i < drum.length - 1; i++) {
    const a = drum[i]
    const e = drum[i + 1]
    walls.push({ a, b: e, y0: RING_H, ha: 1.7, hb: 1.7 }, { a, b: e, y0: 8, ha: HUB_H - 8, hb: HUB_H - 8 })
    glassWalls.push({ a, b: e, y0: RING_H + 1.7, ha: 8 - RING_H - 1.7, hb: 8 - RING_H - 1.7 })
  }
  ceilings.push(flat([Nw, Ne, En, Es, Se, Sw], RING_H, [arc(DRUM_R, 0, Math.PI * 2, deg(9))]))
  ceilings.push(flat(arc(DRUM_R, 0, Math.PI * 2, deg(9)), HUB_H))
  // Round lights in the ring ceiling
  const roundLights: V[] = Array.from({ length: 12 }, (_, i) => polar(7.2, (i * Math.PI * 2) / 12))

  // Curved steps up to amphi E, between the corridor doorway and the ADE door, and its landing
  const aN = angleOf(En)
  const aS = angleOf(Es)
  const rIn = LAND_R - (STEP.count - 1) * STEP.depth
  const band = (r0: number, r1: number): V[] => [...arc(r1, aN, aS, deg(3)), ...arc(r0, aS, aN, deg(3))]
  for (let k = 1; k < STEP.count; k++) hallSteps.push(prism(band(LAND_R - (STEP.count - k) * STEP.depth, LAND_R), k * STEP.rise, k * STEP.rise))
  const landing: V[] = [...arc(LAND_R, aN, aS, deg(3)), Es, En]
  hallSteps.push(prism(landing, E_LIFT, E_LIFT))
  {
    // walk on a smooth ramp over the steps (no step climbing in the controller)
    const inner = arc(rIn - 0.15, aN, aS, deg(3))
    const outer = arc(LAND_R, aN, aS, deg(3))
    const v: number[] = []
    for (let i = 0; i < inner.length - 1; i++) {
      const q = [
        [inner[i], 0],
        [outer[i], E_LIFT],
        [outer[i + 1], E_LIFT],
        [inner[i + 1], 0],
      ] as const
      for (const j of [0, 1, 2, 0, 2, 3]) v.push(q[j][0][0], q[j][1], q[j][0][1])
    }
    const rg = new THREE.BufferGeometry()
    rg.setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
    rg.computeVertexNormals()
    ramps.push(rg, flat(landing, E_LIFT + 0.001))
  }
  // Steel railings along both ends of the steps and landing (also keep you from walking under them)
  for (const [a, corner] of [[aN, En], [aS, Es]] as const) {
    const p0 = polar(rIn, a)
    const L = len(p0, corner)
    const hAt = (t: number) => Math.min(E_LIFT, Math.max(0, (t * L) / (LAND_R - rIn)) * E_LIFT)
    const ry = yawOf(p0, corner)
    for (let t = 0; t <= 1.001; t += 1 / Math.max(2, Math.round(L / 0.9))) {
      const q = lerpV(p0, corner, t)
      rails.push({ center: [q[0], hAt(t) + 0.5, q[1]], size: [0.05, 1, 0.05], yaw: ry })
    }
    const steps = 8
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps
      const t1 = (i + 1) / steps
      const q0 = lerpV(p0, corner, t0)
      const q1 = lerpV(p0, corner, t1)
      const y0 = hAt(t0) + 1
      const y1 = hAt(t1) + 1
      const l = len(q0, q1)
      rails.push({ center: [(q0[0] + q1[0]) / 2, (y0 + y1) / 2, (q0[1] + q1[1]) / 2], size: [Math.hypot(l, y1 - y0) + 0.02, 0.05, 0.06], yaw: ry, pitch: Math.atan2(y1 - y0, l) })
      // keeps you from walking under the steps; only as tall as the railing here, so the camera isn't squeezed
      blockers.push({ center: [(q0[0] + q1[0]) / 2, y1 / 2, (q0[1] + q1[1]) / 2], size: [l, y1, 0.12], yaw: ry })
    }
  }

  // Lobby: between the north and south amphitheatres' west walls and the glass front
  const lobbyA = N.P(N.hitCircle(LOBBY.r), -1)
  const lobbyB = S.P(S.hitCircle(LOBBY.r), 1)
  // From the north end round the west side to the south end, with a gap due west for the vestibule
  const la0 = angleOf(lobbyA)
  let la1 = angleOf(lobbyB)
  while (la1 > la0) la1 -= Math.PI * 2
  const h = Math.asin(VESTIBULE.w / 2 / LOBBY.r)
  const lobbyN = arc(LOBBY.r, la0, -Math.PI + h)
  const lobbyS = arc(LOBBY.r, -Math.PI - h, la1)
  for (const part of [lobbyN, lobbyS]) for (let i = 0; i < part.length - 1; i++) glassWalls.push({ a: part[i], b: part[i + 1], y0: 0, ha: LOBBY.h, hb: LOBBY.h })
  // Vestibule (where you arrive): outer glass doors to the campus, inner glass doors to the lobby
  const O1 = lobbyN[lobbyN.length - 1]
  const O2 = lobbyS[0]
  const I1: V = [O1[0] + VESTIBULE.depth, O1[1]]
  const I2: V = [O2[0] + VESTIBULE.depth, O2[1]]
  const vDoors = [VESTIBULE.w / 2 - ENTRANCE_OFF, VESTIBULE.w / 2 + ENTRANCE_OFF]
  const vOpen = vDoors.map((dist) => ({ dist, width: ENTRANCE.w + 0.12, bottom: 0, top: ENTRANCE.h + 0.06 }))
  glassWalls.push(...withOpenings(O1, O2, 0, LOBBY.h, LOBBY.h, vOpen), ...withOpenings(I1, I2, 0, LOBBY.h, LOBBY.h, vOpen))
  glassWalls.push({ a: O1, b: I1, y0: 0, ha: LOBBY.h, hb: LOBBY.h }, { a: O2, b: I2, y0: 0, ha: LOBBY.h, hb: LOBBY.h })
  const entrances = vDoors.map((d) => doorSpot(O1, O2, d))
  const innerDoors = vDoors.map((d) => doorSpot(I1, I2, d))
  ceilings.push(flat([Nw, ...lobbyN, ...lobbyS, Sw], LOBBY.h))

  // Wings: between two amphitheatre walls and the curved outer wall
  const wingEnds: Record<string, number> = {}
  const wingOuter: Record<string, V[]> = {}
  for (const w of WINGS) {
    const A = G[w.a]
    const B = G[w.b]
    const sa = A.hitCircle(w.r)
    const sb = B.hitCircle(w.r)
    wingEnds[w.a + w.b] = Math.min(sa, sb)
    const [f, t] = sweep(A.P(sa, w.as), B.P(sb, w.bs))
    const outer = arc(w.r, f, t)
    wingOuter[w.a + w.b] = outer
    for (let i = 0; i < outer.length - 1; i++) walls.push({ a: outer[i], b: outer[i + 1], y0: 0, ha: WING_H, hb: WING_H })
    ceilings.push(flat([A.P(A.front, w.as), ...outer, B.P(B.front, w.bs)], WING_H))
  }

  // WC door against the far wall of the north-east corridor
  const ne = wingOuter.NE
  const wi0 = Math.floor((ne.length - 1) / 2)
  const wcSign = doorSpot(ne[wi0], ne[wi0 + 1], len(ne[wi0], ne[wi0 + 1]) / 2)
  const wcAt = lerpV(ne[wi0], ne[wi0 + 1], 0.5)
  const wcIn: V = [wcAt[0] * (1 - 0.06 / len([0, 0], wcAt)), wcAt[1] * (1 - 0.06 / len([0, 0], wcAt))]
  doorLeaves.push({ center: [wcIn[0], WC_DOOR.h / 2, wcIn[1]], size: [WC_DOOR.w, WC_DOOR.h, 0.08], yaw: yawOf(ne[wi0], ne[wi0 + 1]) })
  wcSign.pos = toWorld([wcAt[0] * (1 - 0.12 / len([0, 0], wcAt)), wcAt[1] * (1 - 0.12 / len([0, 0], wcAt))], 0)

  // Black skirting boards along the walls that stand on a floor
  const skirting: Box[] = walls
    .filter((w) => w.y0 < 1.1 && Math.min(w.ha, w.hb) > 1.8 && len(w.a, w.b) > 0.05)
    .map((w) => ({ center: [(w.a[0] + w.b[0]) / 2, w.y0 + 0.06, (w.a[1] + w.b[1]) / 2], size: [len(w.a, w.b), 0.12, 0.04], yaw: yawOf(w.a, w.b) }))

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
    lights: [toWorld([Math.cos(mid) * 13, Math.sin(mid) * 13], WING_H - 0.03), toWorld([Math.cos(mid) * 21, Math.sin(mid) * 21], WING_H - 0.03)],
  }
  blockers.push({ center: [0, 0.4, 0], size: [0.9, 0.8, 0.9], yaw: 0 }) // the palm's pot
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
    amphiCeilings,
    darkBits,
    projectors,
    rails,
    hallSteps,
    ramps,
    plates,
    flags,
    chairs,
    columns: columns.map((c) => toWorld(c, 0)),
    roundLights: roundLights.map((c) => toWorld(c, RING_H - 0.02)),
    boards,
    ade,
    adeDoor,
    hallDoors,
    wcSign,
    entrances,
    innerDoors,
    skirting,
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
    const floorTex = terrazzoTexture()
    const wood = tileTexture({ meters: 0.9, tiles: 1, base: '#9a6a43', grout: '#7d5332', variation: 0.08 })
    const mats = {
      wall: new THREE.MeshStandardMaterial({ color: '#f2efe9', roughness: 0.9, emissive: '#fffaf2', emissiveIntensity: 0.08, side: THREE.DoubleSide }),
      ceiling: new THREE.MeshStandardMaterial({ color: '#f6f4ef', roughness: 1, emissive: '#ffffff', emissiveIntensity: 0.18, side: THREE.DoubleSide }),
      acoustic: new THREE.MeshStandardMaterial({ map: perforatedTexture(), roughness: 1, emissive: '#ffffff', emissiveIntensity: 0.12, side: THREE.DoubleSide }),
      column: new THREE.MeshStandardMaterial({ color: '#a9adb1', roughness: 0.6 }),
      dark: new THREE.MeshStandardMaterial({ color: '#16171a', roughness: 0.7 }),
      projector: new THREE.MeshStandardMaterial({ color: '#d9dcdf', roughness: 0.5 }),
      rail: new THREE.MeshStandardMaterial({ color: '#9aa0a6', metalness: 0.7, roughness: 0.35 }),
      hallStep: new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.35 }),
      skirting: new THREE.MeshStandardMaterial({ color: '#1b1c1e', roughness: 0.5 }),
      // frosted: daylight comes through, the empty outside doesn't show
      glass: new THREE.MeshStandardMaterial({ color: '#e4eef2', roughness: 0.35, emissive: '#eef6fa', emissiveIntensity: 0.55, side: THREE.DoubleSide }),
      strip: new THREE.MeshBasicMaterial({ color: '#fffdf4' }),
      floor: new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.3, side: THREE.DoubleSide }), // polished terrazzo
      tier: new THREE.MeshStandardMaterial({ map: wood, roughness: 0.75 }),
      step: new THREE.MeshStandardMaterial({ color: '#b9b2a6', roughness: 0.8 }),
      solid: new THREE.MeshStandardMaterial({ color: '#d7d1c6', roughness: 0.8 }),
      door: new THREE.MeshStandardMaterial({ color: '#6e1f22', roughness: 0.55 }),
      desk: new THREE.MeshStandardMaterial({ color: '#d6b27c', roughness: 0.55 }),
      deskLeg: new THREE.MeshStandardMaterial({ color: '#2c2e31', metalness: 0.4, roughness: 0.5 }),
      seat: new THREE.MeshStandardMaterial({ color: '#c0612b', roughness: 0.6 }),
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
      acoustic: withUvs(merge(L.amphiCeilings)),
      dark: merge(L.darkBits.map(box)),
      projectors: merge(L.projectors.map(box)),
      rails: merge(L.rails.map(box)),
      skirting: merge(L.skirting.map(box)),
      hallSteps: withUvs(merge(L.hallSteps)),
      ramps: merge(L.ramps),
      roundLights: merge(L.roundLights.map((p) => new THREE.CircleGeometry(0.28, 20).rotateX(Math.PI / 2).translate(p[0] - CX, p[1], p[2] - CZ).toNonIndexed())),
      solids: merge(L.solids.map(box)),
      doors: merge(L.doorLeaves.map(box)),
      strips: merge([...L.lightStrips.map(box)]),
      tiers,
      steps: merge(L.aisleSteps),
      desks: merge(L.desks),
      deskLegs: merge(L.deskLegs),
      colliders: [...L.walls, ...L.glassWalls].map(wallBox),
    }
  }, [])
  const { L, mats } = scene

  // Soft reflections (polished floor, steel, glass) from a room map generated here: nothing to download
  const gl = useThree((st) => st.gl)
  const root = useThree((st) => st.scene)
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl)
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    const before = { env: root.environment, k: root.environmentIntensity }
    root.environment = env
    root.environmentIntensity = 0.35
    return () => {
      root.environment = before.env
      root.environmentIntensity = before.k
      env.dispose()
      pmrem.dispose()
    }
  }, [gl, root])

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
      <ambientLight intensity={0.2} />
      <hemisphereLight args={['#fffaf0', '#a89c8a', 0.9]} />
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
      {scene.acoustic && <mesh geometry={scene.acoustic} material={mats.acoustic} />}
      {scene.dark && <mesh geometry={scene.dark} material={mats.dark} />}
      {scene.projectors && <mesh geometry={scene.projectors} material={mats.projector} />}
      {scene.rails && <mesh geometry={scene.rails} material={mats.rail} />}
      {scene.skirting && <mesh geometry={scene.skirting} material={mats.skirting} />}
      <LightPools spots={L.roundLights} />
      <Palm />
      {scene.hallSteps && <mesh geometry={scene.hallSteps} material={mats.hallStep} />}
      {scene.roundLights && <mesh geometry={scene.roundLights} material={mats.strip} />}
      {L.columns.map((c, i) => (
        <group key={i} position={[c[0], 0, c[2]]}>
          <mesh position-y={RING_H / 2} material={mats.column}>
            <cylinderGeometry args={[0.28, 0.28, RING_H, 20]} />
          </mesh>
          {/* base and top ring */}
          <mesh position-y={0.07} material={mats.column}>
            <cylinderGeometry args={[0.38, 0.4, 0.14, 20]} />
          </mesh>
          <mesh position-y={RING_H - 0.09} material={mats.column}>
            <cylinderGeometry args={[0.38, 0.3, 0.18, 20]} />
          </mesh>
        </group>
      ))}
      <HallInlays />
      {L.plates.map((p, i) => (
        <AmphiPlate key={i} {...p} />
      ))}
      {L.flags.map((f, i) => (
        <Flag key={i} {...f} />
      ))}
      {L.chairs.map((c, i) => (
        <Chair key={i} {...c} />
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
          {/* green strip along the bottom of the board */}
          <mesh position={[0, -0.82, -0.01]}>
            <boxGeometry args={[b.w + 0.12, 0.22, 0.04]} />
            <meshStandardMaterial color="#1f6b45" roughness={0.6} />
          </mesh>
        </group>
      ))}
      {/* Dome light over the hall */}
      <mesh position={[CX, HUB_H - 0.02, CZ]} rotation-x={Math.PI / 2}>
        <circleGeometry args={[DRUM_R - 0.2, 40]} />
        <meshBasicMaterial color="#eef6fb" side={THREE.DoubleSide} />
      </mesh>

      <AdeRoom layout={L.ade} />
      <InteractDoor position={L.adeDoor.pos} yaw={L.adeDoor.yaw} width={ADE_DOOR.w} height={ADE_DOOR.h} color="#6e1f22" frameColor="#3a3f43" double sunburst />
      {L.hallDoors.map((d, i) => (
        <InteractDoor key={i} position={d.pos} yaw={d.yaw} width={DOOR.w} height={DOOR.h} color="#6e1f22" frameColor="#3a3f43" double sunburst />
      ))}
      <WcSign spot={L.wcSign} />
      {/* Entrance vestibule: the outer glass doors take you back out to the campus, the inner ones open onto the lobby */}
      {L.entrances.map((d, i) => (
        <InteractDoor key={`o${i}`} position={d.pos} yaw={d.yaw} width={ENTRANCE.w} height={ENTRANCE.h} glass double frameColor="#3a3f43" onOpen={() => useTravel.getState().travel(TO_CAMPUS_FROM_AMPHI)} />
      ))}
      {L.innerDoors.map((d, i) => (
        <InteractDoor key={`i${i}`} position={d.pos} yaw={d.yaw} width={ENTRANCE.w} height={ENTRANCE.h} glass double frameColor="#3a3f43" />
      ))}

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
        {scene.ramps && <mesh geometry={scene.ramps} visible={false} />}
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

/** Red plate beside each amphitheatre door (no portrait: the real plates honour real people) */
function AmphiPlate({ pos, yaw, label }: { pos: [number, number, number]; yaw: number; label: string }) {
  const tex = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = 128
    c.height = 160
    const g = c.getContext('2d')!
    g.fillStyle = '#b3202a'
    g.fillRect(0, 0, 128, 160)
    g.strokeStyle = '#f3d9a4'
    g.lineWidth = 4
    g.strokeRect(8, 8, 112, 144)
    g.fillStyle = '#ffffff'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = 'bold 26px sans-serif'
    g.fillText('AMPHI', 64, 52)
    g.font = 'bold 54px sans-serif'
    g.fillText(label, 64, 108)
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [label])
  // doorSpot yaw points away from the hall: the plate faces the hall (-z side)
  return (
    <mesh position={[pos[0] - Math.sin(yaw) * 0.03, pos[1], pos[2] - Math.cos(yaw) * 0.03]} rotation-y={yaw + Math.PI}>
      <planeGeometry args={[0.32, 0.4]} />
      <meshBasicMaterial map={tex} />
    </mesh>
  )
}

/** Dark grey inlays in the hall's terrazzo: rings, panels between the columns, a star in the middle */
function HallInlays() {
  const tex = useMemo(() => {
    const S = 1024
    const R = 10 // metres from the centre to the edge of the canvas
    const m = S / 2 / R
    const c = document.createElement('canvas')
    c.width = S
    c.height = S
    const g = c.getContext('2d')!
    g.translate(S / 2, S / 2)
    g.strokeStyle = '#55524d'
    g.fillStyle = '#55524d'
    const ring = (r: number, w: number) => {
      g.lineWidth = w * m
      g.beginPath()
      g.arc(0, 0, r * m, 0, Math.PI * 2)
      g.stroke()
    }
    ring(DRUM_R + 0.55, 0.14)
    ring(DRUM_R - 0.55, 0.14)
    ring(2.6, 0.1)
    ring(1.0, 0.1)
    // panels between the columns, just inside the ring
    for (let i = 0; i < COLUMNS; i++) {
      const a = deg(18) + ((i + 0.5) * Math.PI * 2) / COLUMNS
      g.save()
      g.rotate(a)
      g.fillRect((DRUM_R - 0.35) * m, -0.45 * m, 0.7 * m, 0.9 * m)
      g.restore()
    }
    // eight-point star of triangles in the middle
    for (let i = 0; i < 8; i++) {
      g.save()
      g.rotate((i * Math.PI) / 4)
      g.beginPath()
      g.moveTo(1.0 * m, -0.32 * m)
      g.lineTo(2.5 * m, 0)
      g.lineTo(1.0 * m, 0.32 * m)
      g.closePath()
      g.fill()
      g.restore()
    }
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 4
    return t
  }, [])
  return (
    <mesh position={[CX, 0.004, CZ]} rotation-x={-Math.PI / 2}>
      <planeGeometry args={[20, 20]} />
      <meshStandardMaterial map={tex} transparent depthWrite={false} roughness={0.6} />
    </mesh>
  )
}

/** Moroccan flag on a pole, on the stage */
function Flag({ pos, rot }: { pos: [number, number, number]; rot: number }) {
  const tex = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = 192
    c.height = 128
    const g = c.getContext('2d')!
    g.fillStyle = '#c1272d'
    g.fillRect(0, 0, 192, 128)
    g.strokeStyle = '#006233'
    g.lineWidth = 5
    g.beginPath()
    for (let k = 0; k <= 5; k++) {
      const a = -Math.PI / 2 + (k * 4 * Math.PI) / 5
      g.lineTo(96 + Math.cos(a) * 34, 66 + Math.sin(a) * 34)
    }
    g.stroke()
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [])
  return (
    <group position={pos} rotation-y={rot}>
      <mesh position={[0, 0.03, 0]}>
        <cylinderGeometry args={[0.18, 0.2, 0.06, 16]} />
        <meshStandardMaterial color="#2c2e31" metalness={0.5} roughness={0.4} />
      </mesh>
      <mesh position={[0, 1.2, 0]}>
        <cylinderGeometry args={[0.02, 0.02, 2.4, 8]} />
        <meshStandardMaterial color="#c9a227" metalness={0.7} roughness={0.3} />
      </mesh>
      <mesh position={[0.36, 1.85, 0]}>
        <planeGeometry args={[0.7, 0.5]} />
        <meshStandardMaterial map={tex} side={THREE.DoubleSide} roughness={0.8} />
      </mesh>
    </group>
  )
}

/** The teacher's chair on the stage: black seat and back on a chrome stand */
function Chair({ pos, rot }: { pos: [number, number, number]; rot: number }) {
  const black = <meshStandardMaterial color="#1d1e21" roughness={0.6} />
  return (
    <group position={pos} rotation-y={rot}>
      <mesh position={[0, 0.47, 0]}>
        <boxGeometry args={[0.5, 0.08, 0.5]} />
        {black}
      </mesh>
      <mesh position={[0, 0.85, -0.23]}>
        <boxGeometry args={[0.48, 0.65, 0.06]} />
        {black}
      </mesh>
      <mesh position={[0, 0.22, 0]}>
        <cylinderGeometry args={[0.03, 0.03, 0.45, 8]} />
        <meshStandardMaterial color="#b8bcc0" metalness={0.8} roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.03, 0]}>
        <cylinderGeometry args={[0.28, 0.28, 0.04, 12]} />
        <meshStandardMaterial color="#b8bcc0" metalness={0.8} roughness={0.3} />
      </mesh>
    </group>
  )
}

/** Soft pools of light on the floor under the round ceiling lights (additive, no real lights: cheap) */
function LightPools({ spots }: { spots: [number, number, number][] }) {
  const { geo, tex } = useMemo(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 128
    const g = c.getContext('2d')!
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    grad.addColorStop(0, 'rgba(255,240,210,0.28)')
    grad.addColorStop(0.5, 'rgba(255,240,210,0.1)')
    grad.addColorStop(1, 'rgba(255,240,210,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 128, 128)
    const tex = new THREE.CanvasTexture(c)
    const parts = [
      ...spots.map(([x, , z]) => new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2).translate(x, 0.006, z)),
      new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2).translate(CX, 0.005, CZ), // daylight from the drum
    ]
    return { geo: mergeGeometries(parts)!, tex }
  }, [spots])
  return (
    <mesh geometry={geo} renderOrder={1}>
      <meshBasicMaterial map={tex} transparent blending={THREE.AdditiveBlending} depthWrite={false} />
    </mesh>
  )
}

/** Potted palm in the middle of the hall */
function Palm() {
  const leaves = useMemo(() => Array.from({ length: 9 }, (_, i) => ({ a: (i / 9) * Math.PI * 2, tilt: 0.55 + (i % 3) * 0.18 })), [])
  const green = <meshStandardMaterial color="#3f7a3a" roughness={0.7} side={THREE.DoubleSide} />
  return (
    <group position={[CX, 0, CZ]}>
      <mesh position-y={0.4}>
        <cylinderGeometry args={[0.45, 0.35, 0.8, 24]} />
        <meshStandardMaterial color="#f1eee8" roughness={0.4} />
      </mesh>
      <mesh position-y={0.79}>
        <cylinderGeometry args={[0.42, 0.42, 0.02, 24]} />
        <meshStandardMaterial color="#4a3826" roughness={1} />
      </mesh>
      <mesh position-y={1.5}>
        <cylinderGeometry args={[0.07, 0.1, 1.5, 10]} />
        <meshStandardMaterial color="#7a5a3a" roughness={0.9} />
      </mesh>
      {leaves.map((l, i) => (
        <group key={i} position-y={2.2} rotation-y={l.a}>
          <mesh position={[0.55, -0.12, 0]} rotation-z={-l.tilt}>
            <boxGeometry args={[1.2, 0.02, 0.28]} />
            {green}
          </mesh>
        </group>
      ))}
    </group>
  )
}
