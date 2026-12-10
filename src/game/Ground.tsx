import { Instance, Instances } from '@react-three/drei'
import { RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'
import { asphaltTexture, concreteTexture, stampedConcreteTexture } from './textures'

// ---------------------------------------------------------------------------------------------
// Ground layout traced on ENSA_MAP.png, in pixel coordinates. Edit these to adjust.
// ---------------------------------------------------------------------------------------------
export type Px = [number, number]
const rect = (x1: number, y1: number, x2: number, y2: number): Px[] => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]

const ROADS: Px[][] = [
  rect(14, 0, 69, 975), // west road
  rect(0, 960, 870, 990), // south road (in front of the entrance)
  rect(103, 830, 127, 960), // access road from the south road up to the red iron gate
  rect(818, 255, 862, 975), // east road
  rect(652, 92, 845, 258), // north-east parking lot
  rect(143, 920, 470, 960), // front parking, north side (left / right of the footpath)
  rect(525, 920, 830, 960),
  rect(145, 990, 470, 1032), // front parking, south side
  rect(540, 990, 850, 1032),
]

const SIDEWALKS: Px[][] = [
  rect(652, 4, 800, 88), rect(625, 4, 652, 30), // yard around the Génie Mécanique workshop (school floor covers the rest)
  rect(12, 0, 30, 955), // outer sidewalk along the west road
  rect(69, 0, 102, 920), // tree strip outside the west wall
  rect(69, 920, 103, 960), // corner island
  rect(127, 830, 818, 920), // forecourt between the school wall and the parking
  rect(800, 258, 818, 830), // strip along the east road
  rect(470, 920, 525, 960), // footpath to the crosswalk
  rect(470, 990, 540, 1032), // footpath on the other side
]

// Service road inside the school (confirmed with the user on a map preview): from the red iron gate in
// the bottom-left corner, up between the west wall and the buildings, a branch between the H building and
// the Médiathèque, and along the back of the school, stopping before the back parking lot.
export const INTERNAL_ROADS: Px[][] = [
  rect(103, 40, 127, 830), // west lane
  rect(127, 545, 332, 597), // branch between the H building and the Médiathèque
  rect(127, 40, 550, 94), // back road (does not reach the parking lot at x = 652)
]

// Stamped paving laid over the roads where they don't reach: in front of F's north-west entrance
const FORECOURTS: Px[][] = [
  [[175.7, 98.6], [171.1, 94.0], [137.1, 94.0], [127.0, 104.1], [127.0, 147.2]], // stops at the west lane (x 127) and the back road (y 94)
]

// Everything inside the school wall (minus the north-east parking lot)
export const SCHOOL_FLOOR: Px[] = [[102, 30], [652, 30], [652, 258], [800, 258], [800, 830], [102, 830]]

// Light bands in the courtyard's stamped concrete, traced on the satellite map (pixels).
// Smoothed into curves; `closed` joins the last point back to the first.
const PAVING_BANDS: { points: Px[]; closed?: boolean }[] = [
  { points: [[402, 362], [425, 415], [440, 460], [446, 500], [445, 550], [441, 600], [450, 650], [462, 690]] }, // left outer curve
  { points: [[420, 380], [447, 425], [460, 470], [465, 510], [462, 550], [465, 600], [477, 650], [492, 690]] }, // left inner curve
  { points: [[540, 370], [520, 395], [505, 440], [500, 485], [501, 520], [510, 550], [525, 575], [545, 600]] }, // right curve (amphitheatre side)
  { points: [[445, 372], [530, 370], [487, 437]], closed: true }, // inverted triangle at the top
  { points: [[495, 690], [489, 610], [487, 553]] }, // lower "V": left leg
  { points: [[487, 553], [510, 585], [540, 618]] }, // lower "V": right leg
]
const BAND_WIDTH = 0.9 // m

// Zebra crossing on the south road
const CROSSWALK = { x1: 485, x2: 515, y1: 960, y2: 990 }

// Dashed centre lines: [from, to]
const LANE_LINES: [Px, Px][] = [
  [[0, 975], [485, 975]],
  [[515, 975], [870, 975]],
  [[41, 0], [41, 960]],
  [[840, 258], [840, 960]],
]

// ---------------------------------------------------------------------------------------------
const ROAD_Y = 0.03 // just above the satellite map, avoids flicker
const MARKING_Y = 0.04

/** Pixel polygon -> THREE.Shape in world metres. Shape Y = -world Z, so rotating by -90° on X lands it flat. */
export function toShape(points: Px[]) {
  return new THREE.Shape(points.map(([px, py]) => {
    const [x, z] = mapPixelToWorld(px, py)
    return new THREE.Vector2(x, -z)
  }))
}

function flat(points: Px[], y: number) {
  const g = new THREE.ShapeGeometry(toShape(points))
  g.rotateX(-Math.PI / 2)
  g.translate(0, y, 0)
  return g
}

/** Raised slab with curb sides. Material group 0 = top, group 1 = curb sides. */
function slab(points: Px[], height: number) {
  const g = new THREE.ExtrudeGeometry(toShape(points), { depth: height, bevelEnabled: false })
  g.rotateX(-Math.PI / 2)
  return g
}

export function Ground() {
  const textures = useMemo(
    () => ({
      asphalt: asphaltTexture(),
      // Light grey concrete slabs outside the school (site photos)
      sidewalk: concreteTexture(),
      // Beige stamped concrete with a fan pattern inside the school (site photos)
      school: stampedConcreteTexture(),
    }),
    [],
  )

  const geometries = useMemo(() => {
    const roads = mergeGeometries([
      ...ROADS.map((r) => flat(r, ROAD_Y)),
      ...INTERNAL_ROADS.map((r) => flat(r, CURB_HEIGHT + 0.02)), // laid on the school floor
    ])!
    const sidewalks = SIDEWALKS.map((s) => slab(s, CURB_HEIGHT))
    const school = slab(SCHOOL_FLOOR, CURB_HEIGHT)
    const forecourts = mergeGeometries(FORECOURTS.map((f) => flat(f, CURB_HEIGHT + 0.03)))!
    return { roads, sidewalks, school, forecourts }
  }, [])

  // [top, curb sides] for the raised slabs
  const materials = useMemo(() => {
    const curb = new THREE.MeshStandardMaterial({ color: '#b3b0a8', roughness: 0.9 })
    return {
      sidewalk: [new THREE.MeshStandardMaterial({ map: textures.sidewalk, roughness: 0.9 }), curb],
      school: [new THREE.MeshStandardMaterial({ map: textures.school, roughness: 0.85 }), curb],
    }
  }, [textures])

  return (
    <>
      <mesh geometry={geometries.roads} receiveShadow>
        <meshStandardMaterial map={textures.asphalt} roughness={0.95} />
      </mesh>
      <mesh geometry={geometries.forecourts} receiveShadow material={materials.school[0]} />

      <RigidBody type="fixed" colliders="trimesh">
        {geometries.sidewalks.map((g, i) => (
          <mesh
            key={i}
            geometry={g}
            receiveShadow
            material={materials.sidewalk}
          />
        ))}
        <mesh
          geometry={geometries.school}
          receiveShadow
          material={materials.school}
        />
      </RigidBody>

      <Crosswalk />
      <LaneLines />
      <PavingBands />
    </>
  )
}

/** White zebra bars, parallel to the traffic, stacked across the road. */
function Crosswalk() {
  const [x1, z1] = mapPixelToWorld(CROSSWALK.x1, CROSSWALK.y1)
  const [x2, z2] = mapPixelToWorld(CROSSWALK.x2, CROSSWALK.y2)
  const barWidth = 0.5
  const gap = 0.5
  const count = Math.floor((z2 - z1 + gap) / (barWidth + gap))
  const start = (z1 + z2) / 2 - ((count - 1) * (barWidth + gap)) / 2
  return (
    <Instances limit={count} receiveShadow>
      <planeGeometry args={[x2 - x1, barWidth]} />
      <meshStandardMaterial color="#f4f4f0" roughness={0.7} />
      {Array.from({ length: count }, (_, i) => (
        <Instance key={i} position={[(x1 + x2) / 2, MARKING_Y, start + i * (barWidth + gap)]} rotation-x={-Math.PI / 2} />
      ))}
    </Instances>
  )
}

/** Dashed white centre lines: 3 m dash, 3 m gap. */
function LaneLines() {
  const dashes = useMemo(() => {
    const out: { position: [number, number, number]; angle: number }[] = []
    for (const [from, to] of LANE_LINES) {
      const [x1, z1] = mapPixelToWorld(...from)
      const [x2, z2] = mapPixelToWorld(...to)
      const length = Math.hypot(x2 - x1, z2 - z1)
      const angle = Math.atan2(x2 - x1, z2 - z1)
      for (let d = 1.5; d < length; d += 6) {
        const t = d / length
        out.push({ position: [x1 + (x2 - x1) * t, MARKING_Y, z1 + (z2 - z1) * t], angle })
      }
    }
    return out
  }, [])
  return (
    <Instances limit={dashes.length}>
      <planeGeometry args={[0.15, 3]} />
      <meshStandardMaterial color="#f4f4f0" roughness={0.7} />
      {dashes.map((d, i) => (
        <Instance key={i} position={d.position} rotation={[-Math.PI / 2, d.angle, 0, 'YXZ']} />
      ))}
    </Instances>
  )
}


/** True if a world position (x, z) is on any road, with a margin in metres. Used to keep trees and lamps off roads. */
export function isOnRoad(x: number, z: number, margin = 0.8) {
  return [...ROADS, ...INTERNAL_ROADS].some((r) => {
    const xs = r.map((p) => mapPixelToWorld(p[0], p[1])[0])
    const zs = r.map((p) => mapPixelToWorld(p[0], p[1])[1])
    return x > Math.min(...xs) - margin && x < Math.max(...xs) + margin && z > Math.min(...zs) - margin && z < Math.max(...zs) + margin
  })
}

/** Flat ribbon following a smooth curve through the points, `width` metres wide, at height y. */
function ribbon(points: Px[], closed: boolean, width: number, y: number) {
  const pts = points.map(([px, py]) => {
    const [x, z] = mapPixelToWorld(px, py)
    return new THREE.Vector3(x, y, z)
  })
  // Straight-edged shapes (the triangle) keep sharp corners; long curves get smoothed.
  const curve = closed
    ? new THREE.CurvePath<THREE.Vector3>()
    : new THREE.CatmullRomCurve3(pts, false, 'centripetal')
  if (curve instanceof THREE.CurvePath) {
    for (let i = 0; i < pts.length; i++) curve.add(new THREE.LineCurve3(pts[i], pts[(i + 1) % pts.length]))
  }
  const samples = curve.getSpacedPoints(Math.max(8, Math.ceil(curve.getLength() / 0.5)))
  const positions: number[] = []
  const indices: number[] = []
  samples.forEach((p, i) => {
    const prev = samples[Math.max(0, i - 1)]
    const next = samples[Math.min(samples.length - 1, i + 1)]
    const dx = next.x - prev.x
    const dz = next.z - prev.z
    const len = Math.hypot(dx, dz) || 1
    const nx = (-dz / len) * (width / 2)
    const nz = (dx / len) * (width / 2)
    positions.push(p.x + nx, y, p.z + nz, p.x - nx, y, p.z - nz)
    if (i > 0) {
      const a = (i - 1) * 2
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3) // counter-clockwise seen from above: faces up
    }
  })
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

/** Light bands in the courtyard paving (site photos), laid just on top of the school floor. */
function PavingBands() {
  const geometry = useMemo(
    () => mergeGeometries(PAVING_BANDS.map((b) => ribbon(b.points, !!b.closed, BAND_WIDTH, CURB_HEIGHT + 0.01)))!,
    [],
  )
  return (
    <mesh geometry={geometry} receiveShadow>
      <meshStandardMaterial
        color="#ece3d6"
        roughness={0.9}
        polygonOffset
        polygonOffsetFactor={-2}
        polygonOffsetUnits={-2}
      />
    </mesh>
  )
}
