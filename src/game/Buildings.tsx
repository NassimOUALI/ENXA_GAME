import { InteractDoor } from './InteractDoor'
import { CuboidCollider, CylinderCollider, RigidBody } from '@react-three/rapier'
import { useMemo, useRef, useState } from 'react'
import { sfx } from './fx'
import { Interact } from './Interact'
import { usePlayer } from './stats'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import {
  ELEVATORS, K_PATIO_DOORS, linkStairDoor, F_ATRIUM, F_ENTRANCE, F_STAIRS, FLOOR_H, fToPx, LINKS, PLANS, STAIR_WINGS, type BuildingPlan, type StairWing,
} from './buildingPlans'
import { MAP_METERS_PER_PIXEL, mapPixelToWorld } from './constants'
import { toShape, type Px } from './Ground'
import { tileTexture, uvsInMeters } from './textures'
import { AtriumGuard } from './AtriumGuard'
import { BUILDING_DOORS } from './travel'
import { TravelZone } from './TravelZone'

// ---------------------------------------------------------------------------------------------
// Inside H, F, K and their links, as one map (same x/z as the campus, floor R at y = 0).
// From the H photo: an open atrium (closed roof; H has a glass lantern over it), galleries round it on every floor with glass
// railings on steel posts and thick white edge bands, white walls with maroon double doors and
// red room plates, square ceiling grilles, corridors through the ring of classrooms to the
// links and stair wings. Classrooms stay closed. F has a T staircase in its atrium; the stair
// wings and the link wings have U staircases. Plans are in buildingPlans.ts.
// ---------------------------------------------------------------------------------------------
const M = MAP_METERS_PER_PIXEL
const SLAB = 0.3
const WALL_T = 0.2
/** Height of the double doors between the links and their stairs, m */
const STAIR_DOOR_H = 2.35
const CLEAR = FLOOR_H - SLAB // floor-to-ceiling height
const PIX_TOL = 6 // an opening counts as on a wall when within this many pixels of it

type Seg = [Px, Px]
type Wall = { a: Px; b: Px; y0: number; h: number; glass?: boolean; t?: number }
type Box = { center: [number, number, number]; size: [number, number, number]; yaw: number }
type Ramp = { from: [number, number, number]; to: [number, number, number]; width: number }

const W = (p: Px) => mapPixelToWorld(p[0], p[1])
const sub = (a: Px, b: Px): Px => [a[0] - b[0], a[1] - b[1]]
const add = (a: Px, b: Px): Px => [a[0] + b[0], a[1] + b[1]]
const mul = (a: Px, k: number): Px => [a[0] * k, a[1] * k]
const dot = (a: Px, b: Px) => a[0] * b[0] + a[1] * b[1]
const len = (a: Px) => Math.hypot(a[0], a[1])
const lerp = (a: Px, b: Px, t: number): Px => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
const centroid = (poly: Px[]): Px => mul(poly.reduce((s, p) => add(s, p), [0, 0] as Px), 1 / poly.length)
const edges = (poly: Px[]): Seg[] => poly.map((p, i) => [p, poly[(i + 1) % poly.length]])

/** First point where a ray from `o` along `d` leaves the polygon. */
function hit(poly: Px[], o: Px, d: Px): Px {
  let best = Infinity
  for (const [a, b] of edges(poly)) {
    const e = sub(b, a)
    const den = d[0] * e[1] - d[1] * e[0]
    if (Math.abs(den) < 1e-9) continue
    const ao = sub(a, o)
    const t = (ao[0] * e[1] - ao[1] * e[0]) / den
    const s = (ao[0] * d[1] - ao[1] * d[0]) / den
    if (t > 1e-6 && s >= -1e-6 && s <= 1 + 1e-6) best = Math.min(best, t)
  }
  return add(o, mul(d, best))
}

/** Pieces of segment a-b left after cutting out the openings that lie along it. */
function cut(a: Px, b: Px, openings: Seg[]): Seg[] {
  const e = sub(b, a)
  const L2 = dot(e, e)
  const n: Px = mul([-e[1], e[0]], 1 / Math.sqrt(L2))
  const holes: [number, number][] = []
  for (const [p, q] of openings) {
    if (Math.abs(dot(sub(p, a), n)) > PIX_TOL || Math.abs(dot(sub(q, a), n)) > PIX_TOL) continue
    const t1 = dot(sub(p, a), e) / L2
    const t2 = dot(sub(q, a), e) / L2
    const lo = Math.max(0, Math.min(t1, t2))
    const hi = Math.min(1, Math.max(t1, t2))
    if (hi > lo) holes.push([lo, hi])
  }
  return splitByHoles(a, b, holes)
}

/** Pieces of segment a-b left after removing the parameter ranges in holes (0..1 along the segment). */
function splitByHoles(a: Px, b: Px, holes: [number, number][]): Seg[] {
  holes.sort((x, y) => x[0] - y[0])
  const out: Seg[] = []
  let t = 0
  for (const [lo, hi] of holes) {
    if (lo > t) out.push([lerp(a, b, t), lerp(a, b, lo)])
    t = Math.max(t, hi)
  }
  if (t < 1) out.push([lerp(a, b, t), b])
  return out.filter(([p, q]) => len(sub(q, p)) * M > 0.05)
}

/**
 * Pieces of segment a-b left after removing where it crosses corridors (each a strip of the given
 * width running from c.at in direction c.dir). Works even when a corridor crosses a corner.
 */
function cutCorridors(a: Px, b: Px, corridors: BuildingPlan['corridors']): Seg[] {
  const e = sub(b, a)
  const holes: [number, number][] = []
  for (const c of corridors) {
    const d = mul(c.dir, 1 / len(c.dir))
    const n: Px = [-d[1], d[0]]
    // Inside the strip when |dot(p - at, n)| < width / 2 and dot(p - at, d) > 0, with p = a + e t
    let lo = 0
    let hi = 1
    const clip = (f0: number, f1: number, min: number, max: number) => {
      // f(t) = f0 + f1 t must lie in (min, max)
      if (Math.abs(f1) < 1e-9) {
        if (f0 <= min || f0 >= max) hi = -1
        return
      }
      const t1 = (min - f0) / f1
      const t2 = (max - f0) / f1
      lo = Math.max(lo, Math.min(t1, t2))
      hi = Math.min(hi, Math.max(t1, t2))
    }
    const ao = sub(a, c.at)
    clip(dot(ao, n), dot(e, n), -c.width / 2, c.width / 2)
    clip(dot(ao, d), dot(e, d), 0, Infinity)
    if (hi > lo) holes.push([lo, hi])
  }
  return splitByHoles(a, b, holes)
}

/** Corridor through the classroom ring: gap in the gallery wall, two side walls, the far end. */
function corridorGeometry(plan: BuildingPlan, c: BuildingPlan['corridors'][number]) {
  const d = mul(c.dir, 1 / len(c.dir))
  const n: Px = [-d[1], d[0]]
  const sides = [-1, 1].map((s) => {
    const o = add(c.at, mul(n, (s * c.width) / 2))
    return { g: hit(plan.gallery, o, d), o: hit(plan.outer, o, d) }
  })
  return { gap: [sides[0].g, sides[1].g] as Seg, walls: sides.map((s) => [s.g, s.o] as Seg), end: [sides[0].o, sides[1].o] as Seg }
}

/** Everything that makes up the interior, in one pass. */
function buildLayout() {
  const walls: Wall[] = []
  const slabs: { outer: Px[]; hole?: Px[]; top: number }[] = []
  const grounds: Px[][] = []
  const railings: { a: Px; b: Px; y: number }[] = []
  const boxes: Box[] = [] // landings
  const ramps: Ramp[] = []
  const doors: { at: Px; inward: Px; y: number; label: string }[] = []
  const grilles: [number, number, number][] = []
  const discs: { center: Px; r: number; top: number }[] = []

  // Which corridor ends are open on each floor (shared with the links and wings)
  const openEnds: Seg[][] = [[], [], [], []]
  const windowEnds: Seg[][] = [[], [], [], []]
  for (const plan of PLANS) {
    for (const c of plan.corridors) {
      const g = corridorGeometry(plan, c)
      for (let k = 0; k < plan.floors; k++) (c.open.includes(k) ? openEnds : windowEnds)[k].push(g.end)
    }
  }
  // Wing near landings open onto what they serve
  const wingOpening = (w: StairWing): Seg => {
    const { x1, y1, x2, y2 } = w.box
    const door = linkStairDoor(w) // links: a double door onto the near landing
    if (door) return [door.a, door.b]
    return w.axis === 'y' ? [[x1, y1], [x2, y1]] : [[x1, y1], [x1, y2]]
  }
  for (const w of STAIR_WINGS) for (let k = 0; k < w.floors; k++) if (w.id.includes('link')) openEnds[k].push(wingOpening(w))
  // Where a link meets a building, every link edge lying on the building's outline is open
  // (the links fit into F's inner corners, so that boundary has several edges)
  const onLine = (s: Seg, t: Seg) => {
    const e = sub(t[1], t[0])
    const n: Px = mul([-e[1], e[0]], 1 / len(e))
    return Math.abs(dot(sub(s[0], t[0]), n)) < PIX_TOL && Math.abs(dot(sub(s[1], t[0]), n)) < PIX_TOL
  }
  for (const link of LINKS)
    for (const edge of edges(link.footprint))
      if (PLANS.some((plan) => edges(plan.outer).some((o) => onLine(edge, o))))
        for (let k = 0; k < link.floors; k++) openEnds[k].push(edge)

  // ---- Buildings ----
  for (const plan of PLANS) {
    grounds.push(plan.outer)
    const corridors = plan.corridors.map((c) => corridorGeometry(plan, c))
    const inwardOf = (a: Px, b: Px): Px => {
      const e = sub(b, a)
      const nrm: Px = mul([-e[1], e[0]], 1 / len(e))
      return dot(sub(centroid(plan.gallery), a), nrm) > 0 ? nrm : mul(nrm, -1)
    }
    // F's stairs need gaps in the railings where they arrive and leave
    const railGaps = (k: number): Seg[] => {
      if (plan.id !== 'F') return []
      const { hu, hv } = F_ATRIUM
      const arms: Seg[] = [[fToPx(F_STAIRS.landingTo - 0.5, hv), fToPx(F_STAIRS.stemTo + 0.5, hv)], [fToPx(F_STAIRS.landingTo - 0.5, -hv), fToPx(F_STAIRS.stemTo + 0.5, -hv)]]
      if (k === 1) return [...arms, [fToPx(hu, F_STAIRS.stemHalfWidth + 0.5), fToPx(hu, -F_STAIRS.stemHalfWidth - 0.5)]]
      if (k === 2) return arms
      return []
    }
    let room = 1
    for (let k = 0; k < plan.floors; k++) {
      const y0 = k * FLOOR_H
      // F's ground floor has no classrooms: one open hall round the atrium
      const openHall = plan.id === 'F' && k === 0
      // F's top floor: the atrium is closed by full-height glass instead of a railing
      const glassAtrium = plan.id === 'F' && k === plan.floors - 1
      // Gallery wall with corridor gaps, and the classroom doors along it
      if (!openHall) for (const [a, b] of edges(plan.gallery)) {
        for (const [p, q] of cutCorridors(a, b, plan.corridors)) {
          walls.push({ a: p, b: q, y0, h: CLEAR })
          if (plan.doors) continue // placed by hand below
          const L = len(sub(q, p)) * M
          const count = L > 3 ? Math.max(1, Math.floor(L / 7.5)) : 0
          for (let i = 0; i < count; i++) doors.push({ at: lerp(p, q, (i + 0.5) / count), inward: inwardOf(a, b), y: y0, label: `${plan.id}${room++}` })
        }
      }
      if (plan.doors) {
        const perFloor = Math.max(...plan.doors.map((d) => d.room))
        for (const d of plan.doors) doors.push({ at: d.at, inward: d.inward, y: y0, label: `${plan.id}${k * perFloor + d.room}` })
      }
      // K's top floor (teachers' offices): a roofless patio in the middle, walls with a band of windows
      const patioHere = plan.patio && k === plan.floors - 1
      if (patioHere) {
        const doorGaps: Seg[] = K_PATIO_DOORS.map((d) => [d.a, d.b])
        for (const [a, b] of edges(plan.patio!)) {
          for (const [p, q] of cut(a, b, doorGaps)) {
            walls.push({ a: p, b: q, y0, h: 1 })
            walls.push({ a: p, b: q, y0: y0 + 1, h: 1.5, glass: true })
          }
          walls.push({ a, b, y0: y0 + 2.5, h: CLEAR - 2.5 })
        }
      }
      // Corridor side walls; outer wall with openings where the corridors meet links and wings
      // Corridor side walls, opened where another corridor crosses them (F's corridors cross, it is turned 45°)
      if (!openHall) corridors.forEach((c, ci) => {
        const others = plan.corridors.filter((_, oi) => oi !== ci)
        for (const [p, q] of c.walls) for (const [s0, s1] of cutCorridors(p, q, others)) walls.push({ a: s0, b: s1, y0, h: CLEAR })
      })
      for (const [a, b] of edges(plan.outer)) {
        for (const [p, q] of cut(a, b, [...openEnds[k], ...windowEnds[k]])) walls.push({ a: p, b: q, y0, h: CLEAR })
      }
      for (const [p, q] of windowEnds[k]) if (plan.corridors.some((c) => sameSeg(corridorGeometry(plan, c).end, [p, q]))) walls.push({ a: p, b: q, y0, h: CLEAR, glass: true })
      // Slab above this floor (gallery ceiling) or the roof, with the atrium left open
      const top = (k + 1) * FLOOR_H
      const roof = k === plan.floors - 1
      // Slab above: open over the atrium, except the roof, which is closed (H: open under its lantern)
      slabs.push({ outer: plan.outer, hole: plan.atrium && (!roof || plan.lantern) ? plan.atrium : roof && plan.patio ? plan.patio : undefined, top })
      if (plan.atrium) {
        // Thick white band round the atrium edge under each slab (open where F's stairs arrive)
        if (!roof) for (const [a, b] of edges(plan.atrium)) for (const [p, q] of cut(a, b, railGaps(k + 1))) walls.push({ a: p, b: q, y0: top - SLAB - 0.6, h: 0.6, t: 0.3 })
        // Railings on the upper galleries
        if (glassAtrium) for (const [a, b] of edges(plan.atrium)) walls.push({ a, b, y0, h: CLEAR, glass: true })
        else if (k > 0) for (const [a, b] of edges(plan.atrium)) for (const [p, q] of cut(a, b, railGaps(k))) railings.push({ a: p, b: q, y: y0 })
      }
      // Ceiling grilles along the middle of the gallery (or of K's hall)
      const c0 = centroid(plan.gallery)
      const inner = plan.atrium ?? (patioHere ? plan.patio : undefined)
      const mid = inner ? inner.map((p, i) => lerp(p, plan.gallery[i], 0.5)) : plan.gallery.map((p) => lerp(p, c0, 0.5))
      for (const [a, b] of edges(mid)) {
        const L = len(sub(b, a)) * M
        const n = Math.max(1, Math.round(L / 3.2))
        for (let i = 0; i < n; i++) {
          const [x, z] = W(lerp(a, b, (i + 0.5) / n))
          grilles.push([x, top - SLAB - 0.005, z])
        }
      }
    }
    // H's lantern: four glass walls standing on the roof round the atrium, and a roof on top
    if (plan.atrium && plan.lantern) {
      const roofTop = plan.floors * FLOOR_H
      for (const [a, b] of edges(plan.atrium)) walls.push({ a, b, y0: roofTop, h: 2.4, glass: true })
      slabs.push({ outer: plan.atrium, top: roofTop + 2.4 + SLAB })
    }
  }

  // ---- Links: glazed halls, white where they meet the buildings ----
  for (const link of LINKS) {
    grounds.push(link.footprint)
    for (let k = 0; k < link.floors; k++) {
      const y0 = k * FLOOR_H
      // Glazed along the long sides; solid where an elevator door opens into the link
      const lifts = ELEVATORS.filter((e) => e.id === link.id && k < e.floors).map((e) => e.door)
      for (const [p, q] of lifts) walls.push({ a: p, b: q, y0, h: CLEAR })
      edges(link.footprint).forEach(([a, b]) => {
        const glass = link.id === 'H-F' ? Math.abs(b[0] - a[0]) < 0.01 : Math.abs(b[1] - a[1]) < 0.01
        for (const [p, q] of cut(a, b, [...openEnds[k], ...lifts])) walls.push({ a: p, b: q, y0, h: CLEAR, glass })
      })
      slabs.push({ outer: link.footprint, top: (k + 1) * FLOOR_H })
      const [x, z] = W(centroid(link.footprint))
      grilles.push([x, (k + 1) * FLOOR_H - SLAB - 0.005, z])
    }
  }

  // ---- Stair wings: U staircases ----
  for (const w of STAIR_WINGS) {
    grounds.push(w.footprint)
    const { x1, y1, x2, y2 } = w.box
    const opening = wingOpening(w)
    const farEnd: Seg = w.axis === 'y' ? (w.reverse ? [[x1, y1], [x2, y1]] : [[x1, y2], [x2, y2]]) : w.reverse ? [[x1, y1], [x1, y2]] : [[x2, y1], [x2, y2]]
    const stairDoor = linkStairDoor(w)
    for (let k = 0; k < w.floors; k++) {
      // Wall over the double door, up to the slab
      if (stairDoor) walls.push({ a: stairDoor.a, b: stairDoor.b, y0: k * FLOOR_H + STAIR_DOOR_H, h: FLOOR_H - STAIR_DOOR_H })
      for (const [a, b] of edges(w.footprint)) {
        const glass = sameSeg([a, b], farEnd)
        for (const [p, q] of cut(a, b, [opening, ...openEnds[k]])) walls.push({ a: p, b: q, y0: k * FLOOR_H, h: FLOOR_H, glass })
      }
    }
    slabs.push({ outer: w.footprint, top: w.floors * FLOOR_H })
    // Along the climb: s = position along the axis, c = across it
    const P = (s: number, c: number): Px => (w.axis === 'y' ? [c, s] : [s, c])
    const [s1, s2, c1, c2] = w.axis === 'y' ? [y1, y2, x1, x2] : [x1, x2, y1, y2]
    const cm = (c1 + c2) / 2
    // Near landing at s1 climbing to s2, or the other way round
    const [sNear, sFar, dir] = w.reverse ? [s2, s1, -1] : [s1, s2, 1]
    const runFrom = sNear + dir * w.near
    const runTo = sFar - dir * w.far
    const halfW = ((c2 - c1) / 2) * M - 0.15
    const landing = (sa: number, sb: number, top: number) => {
      const [xa, za] = W(P(sa, c1))
      const [xb, zb] = W(P(sb, c2))
      boxes.push({ center: [(xa + xb) / 2, top - SLAB / 2, (za + zb) / 2], size: [Math.abs(xb - xa), SLAB, Math.abs(zb - za)], yaw: 0 })
    }
    for (let k = 0; k < w.floors - 1; k++) {
      const base = k * FLOOR_H
      const [ax, az] = W(P(runFrom, (c1 + cm) / 2))
      const [bx, bz] = W(P(runTo, (c1 + cm) / 2))
      ramps.push({ from: [ax, base, az], to: [bx, base + FLOOR_H / 2, bz], width: halfW })
      const [cx, cz] = W(P(runTo, (cm + c2) / 2))
      const [dx, dz] = W(P(runFrom, (cm + c2) / 2))
      ramps.push({ from: [cx, base + FLOOR_H / 2, cz], to: [dx, base + FLOOR_H, dz], width: halfW })
      landing(runTo, sFar, base + FLOOR_H / 2)
      landing(sNear, runFrom, base + FLOOR_H)
    }
    // Wall between the two flights, and a rail at the top landing over the last flight
    walls.push({ a: P(runFrom, cm), b: P(runTo, cm), y0: 0, h: w.floors * FLOOR_H, t: 0.15 })
    railings.push({ a: P(runFrom, c1), b: P(runFrom, cm), y: (w.floors - 1) * FLOOR_H })
  }

  // ---- F's T staircase in the atrium ----
  const { hu, hv } = F_ATRIUM
  for (const k of F_STAIRS.floors) {
    const base = k * FLOOR_H
    const start = k === 0 ? F_STAIRS.stemFrom : hu
    const startY = k === 0 ? base + 0.45 : base
    const [ax, az] = W(fToPx(start, 0))
    const [bx, bz] = W(fToPx(F_STAIRS.stemTo, 0))
    ramps.push({ from: [ax, startY, az], to: [bx, base + FLOOR_H / 2, bz], width: F_STAIRS.stemHalfWidth * 2 * M })
    const uMid = (F_STAIRS.stemTo + F_STAIRS.landingTo) / 2
    const [lx, lz] = W(fToPx(uMid, 0))
    boxes.push({ center: [lx, base + FLOOR_H / 2 - SLAB / 2, lz], size: [(F_STAIRS.stemTo - F_STAIRS.landingTo) * M, SLAB, F_STAIRS.armFrom * 2 * M], yaw: -Math.PI / 4 })
    for (const s of [-1, 1]) {
      const [px, pz] = W(fToPx(uMid, s * F_STAIRS.armFrom))
      const [qx, qz] = W(fToPx(uMid, s * hv))
      ramps.push({ from: [px, base + FLOOR_H / 2, pz], to: [qx, base + FLOOR_H, qz], width: (F_STAIRS.stemTo - F_STAIRS.landingTo) * M })
    }
    if (k === 0) [9, 7.5, 6].forEach((r, i) => discs.push({ center: fToPx(F_STAIRS.stemFrom, 0), r, top: 0.15 * (i + 1) }))
  }

  return { walls, slabs, grounds, railings, boxes, ramps, doors, grilles, discs }
}

function sameSeg(a: Seg, b: Seg) {
  const close = (p: Px, q: Px) => len(sub(p, q)) < 0.5
  return (close(a[0], b[0]) && close(a[1], b[1])) || (close(a[0], b[1]) && close(a[1], b[0]))
}

/** Box from a to b (pixels) at height y0..y0+h, as geometry and collider data. */
function wallBox(w: Wall) {
  const [ax, az] = W(w.a)
  const [bx, bz] = W(w.b)
  const L = Math.hypot(bx - ax, bz - az)
  const yaw = Math.atan2(-(bz - az), bx - ax)
  const t = w.t ?? WALL_T
  const center: [number, number, number] = [(ax + bx) / 2, w.y0 + w.h / 2, (az + bz) / 2]
  return { L, yaw, t, center }
}

function useScene() {
  return useMemo(() => {
    const layout = buildLayout()
    const box = (sx: number, sy: number, sz: number, center: [number, number, number], yaw: number, pitch = 0) => {
      const g = new THREE.BoxGeometry(sx, sy, sz)
      g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, yaw, pitch)))
      g.translate(...center)
      return g.toNonIndexed()
    }

    // Walls (white) and glazing (daylight)
    const white: THREE.BufferGeometry[] = []
    const glass: THREE.BufferGeometry[] = []
    const colliders: { args: [number, number, number]; position: [number, number, number]; rotation: [number, number, number] }[] = []
    const skirting: THREE.BufferGeometry[] = []
    for (const w of layout.walls) {
      const b = wallBox(w)
      ;(w.glass ? glass : white).push(box(b.L, w.h, b.t, b.center, b.yaw))
      if (!w.glass && w.h > 2) skirting.push(box(b.L, 0.12, b.t + 0.03, [b.center[0], w.y0 + 0.06, b.center[2]], b.yaw))
      colliders.push({ args: [b.L / 2, w.h / 2, b.t / 2], position: b.center, rotation: [0, b.yaw, 0] })
    }
    // Glazing frames: a mullion every 1.5 m on glass walls
    const mullions: THREE.BufferGeometry[] = []
    for (const w of layout.walls.filter((x) => x.glass)) {
      const b = wallBox(w)
      const n = Math.max(1, Math.round(b.L / 1.5))
      const [ax, az] = W(w.a)
      const [bx, bz] = W(w.b)
      for (let i = 0; i <= n; i++) {
        const t = i / n
        mullions.push(box(0.08, w.h, b.t + 0.06, [ax + (bx - ax) * t, w.y0 + w.h / 2, az + (bz - az) * t], b.yaw))
      }
      mullions.push(box(b.L, 0.08, b.t + 0.06, [b.center[0], w.y0 + 1.0, b.center[2]], b.yaw))
    }

    // Slabs (floors above, ceilings below) and ground floors
    const slabGeos: THREE.BufferGeometry[] = layout.slabs.map((s) => {
      const shape = toShape(s.outer)
      if (s.hole) shape.holes.push(new THREE.Path(toShape(s.hole).getPoints()))
      const g = new THREE.ExtrudeGeometry(shape, { depth: SLAB, bevelEnabled: false })
      g.rotateX(-Math.PI / 2)
      g.translate(0, s.top - SLAB, 0)
      return g.toNonIndexed()
    })
    for (const b of layout.boxes) slabGeos.push(box(b.size[0], b.size[1], b.size[2], b.center, b.yaw))
    const slabs = mergeGeometries(slabGeos)!
    // Tiled walking surface on top of each slab (the slab itself is the white ceiling below)
    const floorTops = uvsInMeters(mergeGeometries(layout.slabs.map((s) => {
      const shape = toShape(s.outer)
      if (s.hole) shape.holes.push(new THREE.Path(toShape(s.hole).getPoints()))
      const g = new THREE.ShapeGeometry(shape)
      g.rotateX(-Math.PI / 2)
      return g.translate(0, s.top + 0.003, 0).toNonIndexed()
    }))!)
    const ground = uvsInMeters(mergeGeometries(layout.grounds.map((p) => {
      const g = new THREE.ShapeGeometry(toShape(p))
      g.rotateX(-Math.PI / 2)
      return g.translate(0, 0.002, 0).toNonIndexed()
    }))!)

    // Stairs: a sloped slab under each flight, steps on top
    const stairSlabs: THREE.BufferGeometry[] = []
    const steps: THREE.BufferGeometry[] = []
    const rampColliders: typeof colliders = []
    for (const r of layout.ramps) {
      const dx = r.to[0] - r.from[0]
      const dz = r.to[2] - r.from[2]
      const dy = r.to[1] - r.from[1]
      const run = Math.hypot(dx, dz)
      const yaw = Math.atan2(-dz, dx)
      const pitch = Math.atan2(dy, run)
      const length = Math.hypot(run, dy)
      const center: [number, number, number] = [(r.from[0] + r.to[0]) / 2, (r.from[1] + r.to[1]) / 2 - 0.1, (r.from[2] + r.to[2]) / 2]
      stairSlabs.push(box(length, 0.2, r.width, center, yaw, pitch))
      rampColliders.push({ args: [length / 2, 0.1, r.width / 2], position: center, rotation: [0, yaw, pitch] })
      const n = Math.max(2, Math.round(dy / 0.15))
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n
        steps.push(box(run / n + 0.02, 0.15, r.width, [r.from[0] + dx * t, r.from[1] + (dy * (i + 1)) / n - 0.075, r.from[2] + dz * t], yaw))
      }
    }
    for (const d of layout.discs) {
      const [x, z] = W(d.center)
      const g = new THREE.CylinderGeometry(d.r * M, d.r * M, d.top, 40, 1, false, -Math.PI / 2, Math.PI)
      g.rotateY(Math.PI / 4)
      g.translate(x, d.top / 2, z)
      steps.push(g.toNonIndexed())
    }

    // Railings: glass panel, steel posts every 1.2 m, round handrail
    const railGlass: THREE.BufferGeometry[] = []
    const steel: THREE.BufferGeometry[] = []
    const railColliders: typeof colliders = []
    for (const r of layout.railings) {
      const b = wallBox({ a: r.a, b: r.b, y0: r.y, h: 1.05 })
      railGlass.push(box(b.L, 0.9, 0.02, [b.center[0], r.y + 0.55, b.center[2]], b.yaw))
      const hr = new THREE.CylinderGeometry(0.025, 0.025, b.L, 8)
      hr.rotateZ(Math.PI / 2)
      hr.rotateY(b.yaw)
      hr.translate(b.center[0], r.y + 1.05, b.center[2])
      steel.push(hr.toNonIndexed())
      const [ax, az] = W(r.a)
      const [bx, bz] = W(r.b)
      const n = Math.max(1, Math.round(b.L / 1.2))
      for (let i = 0; i <= n; i++) {
        const t = i / n
        steel.push(new THREE.CylinderGeometry(0.02, 0.02, 1.05, 8).translate(ax + (bx - ax) * t, r.y + 0.525, az + (bz - az) * t).toNonIndexed())
      }
      // Lower than the rail (0.8 m): you can't walk through, but a jump clears it
      railColliders.push({ args: [b.L / 2, 0.4, 0.06], position: [b.center[0], r.y + 0.4, b.center[2]], rotation: [0, b.yaw, 0] })
    }

    // Doors: maroon double leaves in a dark frame, red round plate beside each
    const frames: THREE.BufferGeometry[] = []
    const leaves: THREE.BufferGeometry[] = []
    const plates: THREE.BufferGeometry[] = []
    const labels = layout.doors.map((d) => d.label)
    const cols = 16
    const rows = Math.ceil(labels.length / cols)
    for (const [i, d] of layout.doors.entries()) {
      const [x, z] = W(d.at)
      const yaw = Math.atan2(d.inward[0], d.inward[1]) // local +z faces the gallery
      const place = (g: THREE.BufferGeometry, lx: number, ly: number, lz: number) => {
        g.translate(lx, ly, lz)
        g.applyMatrix4(new THREE.Matrix4().makeRotationY(yaw))
        g.translate(x, d.y, z)
        return g.toNonIndexed()
      }
      const off = WALL_T / 2
      frames.push(place(new THREE.BoxGeometry(1.9, 0.1, 0.08), 0, 2.4, off))
      frames.push(place(new THREE.BoxGeometry(0.1, 2.45, 0.08), -0.9, 1.225, off))
      frames.push(place(new THREE.BoxGeometry(0.1, 2.45, 0.08), 0.9, 1.225, off))
      leaves.push(place(new THREE.BoxGeometry(0.84, 2.32, 0.05), -0.43, 1.17, off))
      leaves.push(place(new THREE.BoxGeometry(0.84, 2.32, 0.05), 0.43, 1.17, off))
      // Plate: a quad whose UVs pick this door's label out of the atlas
      const q = place(new THREE.PlaneGeometry(0.3, 0.3), 1.35, 1.95, off + 0.01)
      const uv = q.attributes.uv
      const cx = i % cols
      const cy = Math.floor(i / cols)
      for (let v = 0; v < uv.count; v++) uv.setXY(v, (cx + uv.getX(v)) / cols, 1 - (cy + 1 - uv.getY(v)) / rows)
      plates.push(q)
    }
    const atlas = document.createElement('canvas')
    atlas.width = cols * 64
    atlas.height = rows * 64
    const ctx = atlas.getContext('2d')!
    labels.forEach((label, i) => {
      const x = (i % cols) * 64 + 32
      const y = Math.floor(i / cols) * 64 + 32
      ctx.fillStyle = '#9b1f24'
      ctx.beginPath()
      ctx.arc(x, y, 30, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.font = 'bold 22px Arial, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, x, y + 1)
    })
    const plateTex = new THREE.CanvasTexture(atlas)
    plateTex.colorSpace = THREE.SRGBColorSpace

    // Door leaf texture: diagonal grooves
    const leafCanvas = document.createElement('canvas')
    leafCanvas.width = 128
    leafCanvas.height = 256
    const lc = leafCanvas.getContext('2d')!
    lc.fillStyle = '#6e1a22'
    lc.fillRect(0, 0, 128, 256)
    lc.strokeStyle = 'rgba(0,0,0,0.35)'
    lc.lineWidth = 3
    for (let i = -256; i < 256; i += 22) {
      lc.beginPath()
      lc.moveTo(0, 128 + i)
      lc.lineTo(128, 128 + i - 70)
      lc.stroke()
    }
    lc.strokeRect(8, 8, 112, 240)
    const leafTex = new THREE.CanvasTexture(leafCanvas)
    leafTex.colorSpace = THREE.SRGBColorSpace

    // Skylights and ceiling grilles
    const grilleGeo = mergeGeometries(layout.grilles.map(([x, y, z]) => new THREE.PlaneGeometry(0.6, 0.6).rotateX(Math.PI / 2).translate(x, y, z).toNonIndexed()))!
    const grilleCanvas = document.createElement('canvas')
    grilleCanvas.width = grilleCanvas.height = 64
    const gc = grilleCanvas.getContext('2d')!
    gc.fillStyle = '#d3d5d6'
    gc.fillRect(0, 0, 64, 64)
    gc.fillStyle = '#7b7f82'
    for (let i = 6; i < 58; i += 6) for (let j = 6; j < 58; j += 6) gc.fillRect(i, j, 3, 3)
    const grilleTex = new THREE.CanvasTexture(grilleCanvas)

    const merge = (list: THREE.BufferGeometry[]) => (list.length ? mergeGeometries(list)! : null)
    return {
      layout,
      geo: {
        white: merge(white), skirting: merge(skirting), floorTops, glass: merge(glass), mullions: merge(mullions), slabs, ground, stairSlabs: merge(stairSlabs), steps: merge(steps),
        railGlass: merge(railGlass), steel: merge(steel), frames: merge(frames), leaves: merge(leaves), plates: merge(plates), grilles: grilleGeo,
      },
      colliders: [...colliders, ...railColliders, ...rampColliders],
      mat: {
        white: new THREE.MeshStandardMaterial({ color: '#f1f0ec', roughness: 0.85 }),
        glass: new THREE.MeshBasicMaterial({ color: '#eaf3fa' }),
        frame: new THREE.MeshStandardMaterial({ color: '#3a3f43', metalness: 0.5, roughness: 0.45 }),
        // Ceilings glow a little, as if lit by the fittings
        slab: new THREE.MeshStandardMaterial({ color: '#f4f3ef', emissive: '#fffdf8', emissiveIntensity: 0.22, roughness: 0.9 }),
        floorTop: new THREE.MeshStandardMaterial({ map: tileTexture({ meters: 0.6, tiles: 1, base: '#dcd8cf', grout: '#c3bdb1', variation: 0.03 }), roughness: 0.45 }),
        skirting: new THREE.MeshStandardMaterial({ color: '#8d8a84', roughness: 0.6 }),
        ground: new THREE.MeshStandardMaterial({ map: tileTexture({ meters: 0.6, tiles: 1, base: '#d8d3c8', grout: '#bdb6a8', variation: 0.03 }), roughness: 0.45 }),
        stair: new THREE.MeshStandardMaterial({ color: '#d9d6cf', roughness: 0.6 }),
        step: new THREE.MeshStandardMaterial({ color: '#e7e3da', roughness: 0.5 }),
        railGlass: new THREE.MeshStandardMaterial({ color: '#cfe0e6', transparent: true, opacity: 0.25, roughness: 0.05, side: THREE.DoubleSide, depthWrite: false }),
        steel: new THREE.MeshStandardMaterial({ color: '#c9ced2', metalness: 0.85, roughness: 0.25 }),
        leaf: new THREE.MeshStandardMaterial({ map: leafTex, roughness: 0.55 }),
        plate: new THREE.MeshBasicMaterial({ map: plateTex, transparent: true, alphaTest: 0.5 }),
        grille: new THREE.MeshStandardMaterial({ map: grilleTex, emissive: '#ffffff', emissiveIntensity: 0.7, emissiveMap: grilleTex }),
      },
    }
  }, [])
}

// Doors on the inside of the exits back to the campus, at the same spots as the doors outside.
// facing = rotation that turns the door's front toward the room (0 = south, PI/2 = east).
const EXIT_DOORS: { at: Px; facing: number }[] = [
  { at: [194, 510], facing: Math.PI / 2 }, // H wing, west door
  { at: [249, 510], facing: -Math.PI / 2 }, // H wing, east door
  { at: [(F_ENTRANCE[0][0] + F_ENTRANCE[1][0]) / 2, (F_ENTRANCE[0][1] + F_ENTRANCE[1][1]) / 2], facing: (5 * Math.PI) / 4 }, // F glass entrance
  { at: [540.5, 219], facing: Math.PI }, // K wing, south door, in the corner by K
]

let woodMat: THREE.MeshStandardMaterial | null = null
/** Shared wooden door leaf material */
function woodMaterial() {
  return (woodMat ??= new THREE.MeshStandardMaterial({ color: '#7a4b2a', roughness: 0.7 }))
}

let exitSignTexture: THREE.CanvasTexture | null = null
function exitSign() {
  if (exitSignTexture) return exitSignTexture
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 96
  const g = c.getContext('2d')!
  g.fillStyle = '#1f9d55'
  g.fillRect(0, 0, 256, 96)
  g.fillStyle = '#fff'
  g.font = 'bold 54px Arial, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('SORTIE', 128, 50)
  exitSignTexture = new THREE.CanvasTexture(c)
  exitSignTexture.colorSpace = THREE.SRGBColorSpace
  return exitSignTexture
}

function ExitDoor({ at, facing, frame, glass }: { at: Px; facing: number; frame: THREE.Material; glass: THREE.Material }) {
  const wood = woodMaterial()
  const [x, z] = W(at)
  return (
    <group position={[x, 0, z]} rotation-y={facing}>
      <group position-z={WALL_T / 2 + 0.01}>
        {/* Frame: two jambs, head and the middle post */}
        {[-1.2, 1.2, 0].map((dx) => (
          <mesh key={dx} position={[dx, 1.3, 0.04]} material={frame}>
            <boxGeometry args={[dx === 0 ? 0.06 : 0.1, 2.6, 0.08]} />
          </mesh>
        ))}
        <mesh position={[0, 2.55, 0.04]} material={frame}>
          <boxGeometry args={[2.5, 0.1, 0.08]} />
        </mesh>
        {[-0.6, 0.6].map((dx) => (
          <group key={dx} position-x={dx}>
            <mesh position={[0, 1.25, 0.03]} material={wood}>
              <boxGeometry args={[1.08, 2.4, 0.04]} />
            </mesh>
            {/* Push bar */}
            <mesh position={[0, 1.0, 0.1]} material={glass}>
              <boxGeometry args={[0.9, 0.05, 0.05]} />
            </mesh>
          </group>
        ))}
        <mesh position={[0, 2.85, 0.03]}>
          <planeGeometry args={[0.6, 0.22]} />
          <meshBasicMaterial map={exitSign()} toneMapped={false} />
        </mesh>
      </group>
    </group>
  )
}

/**
 * Closed elevator doors: two brushed-steel leaves in a dark frame, a call button beside them.
 * The button can be pressed (E): it lights up, buzzes... and the elevator never comes.
 */
function ElevatorDoor({ door, facing, y, steel, frame }: { door: [Px, Px]; facing: Px; y: number; steel: THREE.Material; frame: THREE.Material }) {
  const [x, z] = W(lerp(door[0], door[1], 0.5))
  const yaw = Math.atan2(facing[0], facing[1]) // local +z faces into the link
  const [lit, setLit] = useState(false)
  const busy = useRef(false)
  // The button, in world space (local [0.95, 1.1, in front of the wall] turned by yaw)
  const out = WALL_T / 2 + 0.3
  const button: [number, number, number] = [x + Math.cos(yaw) * 0.95 + Math.sin(yaw) * out, y + 1.1, z - Math.sin(yaw) * 0.95 + Math.cos(yaw) * out]
  const press = () => {
    if (busy.current) return
    busy.current = true
    setLit(true)
    sfx('click')
    setTimeout(() => {
      sfx('buzz')
      usePlayer.getState().toast("L'ascenseur est en panne… comme d'habitude", 'var(--yellow)')
    }, 1400)
    setTimeout(() => {
      setLit(false)
      busy.current = false
    }, 2600)
  }
  return (
    <>
    <Interact position={button} label="Appeler l'ascenseur" onUse={press} reach={1.3} height={0.5} />
    <group position={[x, y, z]} rotation-y={yaw}>
      <group position-z={WALL_T / 2 + 0.01}>
        <mesh position={[0, 1.15, 0.03]} material={frame}>
          <boxGeometry args={[1.35, 2.3, 0.04]} />
        </mesh>
        {[-0.29, 0.29].map((dx) => (
          <mesh key={dx} position={[dx, 1.07, 0.06]} material={steel}>
            <boxGeometry args={[0.56, 2.1, 0.03]} />
          </mesh>
        ))}
        <mesh position={[0.95, 1.1, 0.04]} material={steel}>
          <boxGeometry args={[0.12, 0.22, 0.03]} />
        </mesh>
        <mesh position={[0.95, 1.12, 0.06]} scale={lit ? 1.4 : 1}>
          <circleGeometry args={[0.025, 12]} />
          <meshBasicMaterial color={lit ? '#fff3c4' : '#ffb52e'} toneMapped={false} />
        </mesh>
      </group>
    </group>
    </>
  )
}

export function Buildings() {
  const { layout, geo, colliders, mat } = useScene()
  if (import.meta.env.DEV) (window as unknown as { __bld: unknown }).__bld = { walls: layout.walls.length, doors: layout.doors.length, slabs: layout.slabs.length, ramps: layout.ramps.length, white: geo.white?.attributes.position.count, firstWalls: layout.walls.slice(0, 6) }
  return (
    <>
      <color attach="background" args={['#dfe8ef']} />
      {/* No shadows indoors: soft sky light plus two lights from different sides so walls facing
          different ways read as different shades */}
      <ambientLight intensity={0.35} />
      <hemisphereLight args={['#fffaf0', '#a39d92', 0.95]} />
      <directionalLight position={[30, 60, 20]} intensity={1.1} />
      <directionalLight position={[-40, 25, -30]} intensity={0.45} color="#e8eefc" />

      <RigidBody type="fixed" colliders={false}>
        {/* Ground everywhere below the buildings */}
        <CuboidCollider args={[400, 0.5, 400]} position={[0, -0.5, 0]} />
        {colliders.map((c, i) => (
          // No friction: the player can't stick to walls or railings while jumping
          <CuboidCollider key={i} args={c.args} position={c.position} rotation={c.rotation} friction={0} />
        ))}
        {layout.discs.map((d, i) => {
          const [x, z] = W(d.center)
          return <CylinderCollider key={`d${i}`} args={[d.top / 2, d.r * M]} position={[x, d.top / 2, z]} />
        })}
      </RigidBody>
      <RigidBody type="fixed" colliders="trimesh">
        <mesh geometry={geo.slabs} material={mat.slab} />
      </RigidBody>

      <mesh geometry={geo.ground} material={mat.ground} />
      <mesh geometry={geo.floorTops} material={mat.floorTop} />
      {geo.skirting && <mesh geometry={geo.skirting} material={mat.skirting} />}
      {geo.white && <mesh geometry={geo.white} material={mat.white} />}
      {geo.glass && <mesh geometry={geo.glass} material={mat.glass} />}
      {geo.mullions && <mesh geometry={geo.mullions} material={mat.frame} />}
      {geo.stairSlabs && <mesh geometry={geo.stairSlabs} material={mat.stair} />}
      {geo.steps && <mesh geometry={geo.steps} material={mat.step} />}
      {geo.railGlass && <mesh geometry={geo.railGlass} material={mat.railGlass} />}
      {geo.steel && <mesh geometry={geo.steel} material={mat.steel} />}
      {geo.frames && <mesh geometry={geo.frames} material={mat.frame} />}
      {geo.leaves && <mesh geometry={geo.leaves} material={mat.leaf} />}
      {geo.plates && <mesh geometry={geo.plates} material={mat.plate} />}
      <mesh geometry={geo.grilles} material={mat.grille} />

      <AtriumGuard />
      {STAIR_WINGS.flatMap((w) => {
        const d = linkStairDoor(w)
        if (!d) return []
        const [x, z] = W(lerp(d.a, d.b, 0.5))
        return Array.from({ length: w.floors }, (_, k) => <InteractDoor key={`${w.id}${k}`} position={[x, k * FLOOR_H, z]} yaw={d.yaw} width={2.4} height={STAIR_DOOR_H - 0.05} double />)
      })}
      {K_PATIO_DOORS.map((d, i) => {
        const [x, z] = W(lerp(d.a, d.b, 0.5))
        return <InteractDoor key={`patio${i}`} position={[x, 2 * FLOOR_H, z]} yaw={d.yaw} width={1.8} height={2.45} double glass />
      })}
      {ELEVATORS.flatMap((e) => Array.from({ length: e.floors }, (_, k) => <ElevatorDoor key={`${e.id}${k}`} door={e.door} facing={e.facing} y={k * FLOOR_H} steel={mat.steel} frame={mat.frame} />))}
      {EXIT_DOORS.map((d, i) => (
        <ExitDoor key={i} at={d.at} facing={d.facing} frame={mat.frame} glass={mat.glass} />
      ))}
      {BUILDING_DOORS.map((d) => (
        <TravelZone key={d.id} position={d.insideMarker} to={d.toCampus} />
      ))}
    </>
  )
}
