import { Instance, Instances } from '@react-three/drei'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CURB_HEIGHT, MAP_METERS_PER_PIXEL, mapPixelToWorld } from './constants'
import { isOnRoad, toShape, type Px } from './Ground'
import { foliageTexture } from './textures'

// ---------------------------------------------------------------------------------------------
// Planting traced on ENSA_MAP.png (pixels) and matched to the site photos:
// fan palms (Washingtonia), round trees (ficus / olive), cypress rows and hedge-bordered planters.
// ---------------------------------------------------------------------------------------------
type Rect = [number, number, number, number] // x1, y1, x2, y2

/** Hedge-bordered planters. palms / trees = how many to plant inside. */
const PLANTERS: { rect: Rect; palms: number; trees: number; y: number }[] = [
  // Forecourt beds between the wall and the parking (outside)
  { rect: [165, 850, 222, 905], palms: 1, trees: 1, y: CURB_HEIGHT },
  { rect: [238, 850, 290, 905], palms: 1, trees: 1, y: CURB_HEIGHT },
  { rect: [312, 850, 378, 905], palms: 2, trees: 1, y: CURB_HEIGHT },
  { rect: [392, 850, 465, 905], palms: 2, trees: 1, y: CURB_HEIGHT },
  { rect: [535, 850, 600, 905], palms: 2, trees: 1, y: CURB_HEIGHT },
  { rect: [615, 850, 668, 905], palms: 1, trees: 1, y: CURB_HEIGHT },
  { rect: [690, 850, 742, 905], palms: 1, trees: 1, y: CURB_HEIGHT },
  { rect: [755, 850, 812, 905], palms: 1, trees: 1, y: CURB_HEIGHT },
  // Courtyard planters (inside)
  { rect: [345, 365, 410, 560], palms: 2, trees: 5, y: CURB_HEIGHT },
  { rect: [350, 575, 415, 690], palms: 2, trees: 3, y: CURB_HEIGHT },
  { rect: [425, 285, 545, 350], palms: 2, trees: 4, y: CURB_HEIGHT },
  { rect: [360, 715, 465, 785], palms: 3, trees: 2, y: CURB_HEIGHT },
  { rect: [500, 715, 560, 785], palms: 2, trees: 1, y: CURB_HEIGHT },
]

/** Rows of trees: from, to, spacing in pixels, kind. */
const ROWS: { from: Px; to: Px; every: number; kind: 'tree' | 'cypress' | 'palm'; y: number }[] = [
  // Ficus row between the forecourt sidewalk and the parking (photo 1, right side)
  { from: [160, 916], to: [462, 916], every: 32, kind: 'tree', y: CURB_HEIGHT },
  { from: [534, 916], to: [812, 916], every: 32, kind: 'tree', y: CURB_HEIGHT },
  // Cypress line just inside the south wall (behind the wall in photo 1)
  { from: [130, 818], to: [445, 818], every: 9, kind: 'cypress', y: CURB_HEIGHT },
  { from: [552, 818], to: [795, 818], every: 9, kind: 'cypress', y: CURB_HEIGHT },
  // Tree strip outside the west wall and along the east road
  { from: [100, 40], to: [100, 905], every: 14, kind: 'cypress', y: CURB_HEIGHT },
  { from: [885, 270], to: [885, 815], every: 22, kind: 'tree', y: 0 },
  // Along the inside of the wall: top (not the top-left), round the Génie Mécanique workshop
  // (its front too, except the iron door), the back parking lot and the whole east side
  { from: [300, 36], to: [618, 36], every: 10, kind: 'cypress', y: CURB_HEIGHT },
  { from: [632, 14], to: [632, 82], every: 10, kind: 'cypress', y: CURB_HEIGHT },
  { from: [793, 14], to: [793, 82], every: 10, kind: 'cypress', y: CURB_HEIGHT },
  { from: [642, 85], to: [686, 85], every: 11, kind: 'cypress', y: CURB_HEIGHT },
  { from: [728, 85], to: [774, 85], every: 11, kind: 'cypress', y: CURB_HEIGHT },
  { from: [806, 94], to: [912, 94], every: 10, kind: 'cypress', y: 0 },
  { from: [912, 104], to: [912, 824], every: 10, kind: 'cypress', y: 0 },
]

/** Triangular beds in front of F's glazed entrance, one each side of the path to the door (satellite). */
const TRI_BEDS: { points: [Px, Px, Px]; trees: number }[] = [
  { points: [[282, 272], [324, 311], [248, 308]], trees: 2 },
  { points: [[294, 259], [336, 298], [322, 229]], trees: 2 },
]

/** Scattered trees between the amphitheatre and the north-east parking lot. */
const GROVES: { rect: Rect; trees: number; palms: number }[] = [
  { rect: [580, 262, 795, 345], trees: 12, palms: 3 },
  { rect: [760, 540, 798, 640], trees: 3, palms: 1 },
]

// ---------------------------------------------------------------------------------------------

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Plant = { x: number; y: number; z: number; scale: number; rotation: number; tint: string }
type HedgeBox = { position: [number, number, number]; scale: [number, number, number] }

const HEDGE_HEIGHT = 0.9
const HEDGE_THICK = 0.8

function layout() {
  const random = rng(7)
  const palms: Plant[] = []
  const trees: Plant[] = []
  const cypresses: Plant[] = []
  const hedges: HedgeBox[] = []
  const shrubs: Plant[] = []
  const treeTints = ['#ffffff', '#e8f0dc', '#d4dcc0', '#f2f2e0'] // multiplied with the foliage texture

  const plant = (list: Plant[], x: number, z: number, y: number, base: number, spread: number) =>
    !isOnRoad(x, z) &&
    list.push({ x, y, z, scale: base + random() * spread, rotation: random() * Math.PI * 2, tint: treeTints[Math.floor(random() * treeTints.length)] })

  const inside = (r: Rect, margin: number): [number, number] => {
    const [x1, z1] = mapPixelToWorld(r[0], r[1])
    const [x2, z2] = mapPixelToWorld(r[2], r[3])
    return [x1 + margin + random() * (x2 - x1 - 2 * margin), z1 + margin + random() * (z2 - z1 - 2 * margin)]
  }

  for (const p of PLANTERS) {
    const [x1, z1] = mapPixelToWorld(p.rect[0], p.rect[1])
    const [x2, z2] = mapPixelToWorld(p.rect[2], p.rect[3])
    const w = x2 - x1
    const d = z2 - z1
    const y = p.y + HEDGE_HEIGHT / 2
    // Hedge border: 4 sides
    hedges.push({ position: [(x1 + x2) / 2, y, z1 + HEDGE_THICK / 2], scale: [w, HEDGE_HEIGHT, HEDGE_THICK] })
    hedges.push({ position: [(x1 + x2) / 2, y, z2 - HEDGE_THICK / 2], scale: [w, HEDGE_HEIGHT, HEDGE_THICK] })
    hedges.push({ position: [x1 + HEDGE_THICK / 2, y, (z1 + z2) / 2], scale: [HEDGE_THICK, HEDGE_HEIGHT, d - 2 * HEDGE_THICK] })
    hedges.push({ position: [x2 - HEDGE_THICK / 2, y, (z1 + z2) / 2], scale: [HEDGE_THICK, HEDGE_HEIGHT, d - 2 * HEDGE_THICK] })
    // Low clipped planting filling the bed, with a few topiary balls on top
    hedges.push({ position: [(x1 + x2) / 2, p.y + 0.3, (z1 + z2) / 2], scale: [w - 2 * HEDGE_THICK, 0.6, d - 2 * HEDGE_THICK] })
    const shrubCount = Math.round((w * d) / 40)
    for (let i = 0; i < shrubCount; i++) {
      const [x, z] = inside(p.rect, 1.6)
      plant(shrubs, x, z, p.y + 0.5, 0.35, 0.3)
    }
    for (let i = 0; i < p.palms; i++) {
      const [x, z] = inside(p.rect, 2)
      plant(palms, x, z, p.y, 7, 4)
    }
    for (let i = 0; i < p.trees; i++) {
      const [x, z] = inside(p.rect, 2)
      plant(trees, x, z, p.y, 0.9, 0.5)
    }
  }

  for (const r of ROWS) {
    const [x1, z1] = mapPixelToWorld(...r.from)
    const [x2, z2] = mapPixelToWorld(...r.to)
    const len = Math.hypot(x2 - x1, z2 - z1)
    const step = r.every * MAP_METERS_PER_PIXEL
    for (let d = 0; d <= len; d += step) {
      const t = len === 0 ? 0 : d / len
      const x = x1 + (x2 - x1) * t + (random() - 0.5) * 0.4
      const z = z1 + (z2 - z1) * t + (random() - 0.5) * 0.4
      if (r.kind === 'cypress') plant(cypresses, x, z, r.y, 6, 3)
      else if (r.kind === 'palm') plant(palms, x, z, r.y, 7, 4)
      else plant(trees, x, z, r.y, 0.9, 0.4)
    }
  }

  for (const bed of TRI_BEDS) {
    const corners = bed.points.map((p) => mapPixelToWorld(...p))
    // Random point inside the triangle, pulled toward the middle so plants stay off the edges
    const pick = (): [number, number] => {
      let a = random()
      let b = random()
      if (a + b > 1) [a, b] = [1 - a, 1 - b]
      const k = 0.6
      const w = [a * k + (1 - k) / 3, b * k + (1 - k) / 3, (1 - a - b) * k + (1 - k) / 3]
      return [w[0] * corners[0][0] + w[1] * corners[1][0] + w[2] * corners[2][0], w[0] * corners[0][1] + w[1] * corners[1][1] + w[2] * corners[2][1]]
    }
    for (let i = 0; i < bed.trees; i++) plant(trees, ...pick(), CURB_HEIGHT + HEDGE_HEIGHT, 0.9, 0.4)
    for (let i = 0; i < 6; i++) plant(shrubs, ...pick(), CURB_HEIGHT + HEDGE_HEIGHT - 0.2, 0.35, 0.3)
  }

  for (const g of GROVES) {
    for (let i = 0; i < g.trees; i++) {
      const [x, z] = inside(g.rect, 1)
      plant(trees, x, z, CURB_HEIGHT, 1, 0.6)
    }
    for (let i = 0; i < g.palms; i++) {
      const [x, z] = inside(g.rect, 1)
      plant(palms, x, z, CURB_HEIGHT, 8, 3)
    }
  }

  return { palms, trees, cypresses, hedges, shrubs }
}

// ---------------------------------------------------------------------------------------------
// Geometry: each kind is a few instanced meshes, so hundreds of plants cost a handful of draw calls.
// ---------------------------------------------------------------------------------------------

/** Washingtonia crown: a ring of drooping fan leaves, merged into one geometry (unit = 1 m). */
function palmCrownGeometry() {
  const leaves: THREE.BufferGeometry[] = []
  const count = 24
  for (let k = 0; k < count; k++) {
    const leaf = new THREE.CircleGeometry(1.3, 10, -0.8, 1.6) // fan-shaped sector pointing +X
    leaf.translate(0.5, 0, 0)
    // Fan stands mostly upright (palmate leaf), tilted out: young leaves up, old ones drooping
    leaf.rotateX(-Math.PI / 2 + 0.9)
    leaf.rotateZ([0.9, 0.45, 0.05, -0.35][k % 4])
    leaf.rotateY((k / count) * Math.PI * 2 + (k % 3) * 0.2)
    leaves.push(leaf)
  }
  return mergeGeometries(leaves)!
}

/** Round tree crown: three overlapping blobs. */
function treeCrownGeometry() {
  const blobs = [
    new THREE.IcosahedronGeometry(1.25, 1).translate(0, 0, 0),
    new THREE.IcosahedronGeometry(0.95, 1).translate(0.8, -0.25, 0.3),
    new THREE.IcosahedronGeometry(1.0, 1).translate(-0.7, -0.15, -0.5),
  ]
  return mergeGeometries(blobs.map((b) => b.toNonIndexed()))!
}

/** Raised triangular hedge beds (TRI_BEDS), 0.9 m tall like the planter borders. */
function TriangleBeds({ material }: { material: THREE.Material }) {
  const geometries = useMemo(
    () =>
      TRI_BEDS.map((bed) => {
        const g = new THREE.ExtrudeGeometry(toShape(bed.points), { depth: HEDGE_HEIGHT, bevelEnabled: false })
        g.rotateX(-Math.PI / 2)
        g.translate(0, CURB_HEIGHT, 0)
        return g
      }),
    [],
  )
  return (
    <>
      {geometries.map((g, i) => (
        <RigidBody key={i} type="fixed" colliders="hull">
          <mesh geometry={g} material={material} castShadow receiveShadow />
        </RigidBody>
      ))}
    </>
  )
}

export function Vegetation() {
  const plants = useMemo(layout, [])
  const geometries = useMemo(
    () => ({
      crown: palmCrownGeometry(),
      treeCrown: treeCrownGeometry(),
    }),
    [],
  )
  const materials = useMemo(() => {
    const leaf = new THREE.MeshStandardMaterial({ color: '#6b8a3e', side: THREE.DoubleSide, roughness: 0.8 })
    const foliage = new THREE.MeshStandardMaterial({ map: foliageTexture('#4f7330'), roughness: 0.9, flatShading: true })
    const hedge = new THREE.MeshStandardMaterial({ color: '#5c8c30', roughness: 0.95 })
    const cypress = new THREE.MeshStandardMaterial({ map: foliageTexture('#34502c'), roughness: 0.9, flatShading: true })
    const palmTrunk = new THREE.MeshStandardMaterial({ color: '#8a7b68', roughness: 1 })
    const skirt = new THREE.MeshStandardMaterial({ color: '#7d6244', roughness: 1 })
    const treeTrunk = new THREE.MeshStandardMaterial({ color: '#b9b2a6', roughness: 0.9 })
    return { leaf, foliage, hedge, cypress, palmTrunk, skirt, treeTrunk }
  }, [])

  const { palms, trees, cypresses, hedges, shrubs } = plants

  return (
    <>
      {/* Palms: trunk, dead-frond skirt, crown */}
      <Instances limit={palms.length} material={materials.palmTrunk} castShadow>
        <cylinderGeometry args={[0.2, 0.3, 1, 8]} />
        {palms.map((p, i) => (
          <Instance key={i} position={[p.x, p.y + p.scale / 2, p.z]} scale={[1, p.scale, 1]} />
        ))}
      </Instances>
      <Instances limit={palms.length} material={materials.skirt} castShadow>
        <coneGeometry args={[0.65, 1.8, 8]} />
        {palms.map((p, i) => (
          <Instance key={i} position={[p.x, p.y + p.scale - 0.5, p.z]} rotation-x={Math.PI} />
        ))}
      </Instances>
      <Instances limit={palms.length} material={materials.leaf} geometry={geometries.crown} castShadow>
        {palms.map((p, i) => (
          <Instance key={i} position={[p.x, p.y + p.scale + 0.3, p.z]} rotation-y={p.rotation} scale={1.1} />
        ))}
      </Instances>

      {/* Round trees: trunk + crown */}
      <Instances limit={trees.length} material={materials.treeTrunk} castShadow>
        <cylinderGeometry args={[0.12, 0.18, 2.6, 6]} />
        {trees.map((t, i) => (
          <Instance key={i} position={[t.x, t.y + 1.3 * t.scale, t.z]} scale={[t.scale, t.scale, t.scale]} />
        ))}
      </Instances>
      <Instances limit={trees.length} material={materials.foliage} geometry={geometries.treeCrown} castShadow receiveShadow>
        {trees.map((t, i) => (
          <Instance key={i} position={[t.x, t.y + 3.6 * t.scale, t.z]} rotation-y={t.rotation} scale={t.scale} color={t.tint} />
        ))}
      </Instances>

      {/* Cypresses: tall narrow columns */}
      <Instances limit={cypresses.length} material={materials.cypress} castShadow receiveShadow>
        <icosahedronGeometry args={[1, 1]} />
        {cypresses.map((c, i) => (
          <Instance key={i} position={[c.x, c.y + c.scale / 2 + 0.3, c.z]} rotation-y={c.rotation} scale={[0.75, c.scale / 2, 0.75]} />
        ))}
      </Instances>

      {/* Hedges and shrubs */}
      <Instances limit={hedges.length} material={materials.hedge} castShadow receiveShadow>
        <boxGeometry />
        {hedges.map((h, i) => (
          <Instance key={i} position={h.position} scale={h.scale} />
        ))}
      </Instances>
      <Instances limit={shrubs.length} material={materials.hedge} castShadow receiveShadow>
        <icosahedronGeometry args={[1, 1]} />
        {shrubs.map((s, i) => (
          <Instance key={i} position={[s.x, s.y + s.scale * 0.7, s.z]} scale={[s.scale, s.scale * 0.8, s.scale]} rotation-y={s.rotation} />
        ))}
      </Instances>

      <TriangleBeds material={materials.hedge} />

      {/* Collisions: hedges and trunks */}
      <RigidBody type="fixed" colliders={false}>
        {hedges.map((h, i) => (
          <CuboidCollider key={`h${i}`} args={[h.scale[0] / 2, h.scale[1] / 2, h.scale[2] / 2]} position={h.position} />
        ))}
        {[...palms, ...trees, ...cypresses].map((p, i) => (
          <CuboidCollider key={`t${i}`} args={[0.25, 1.5, 0.25]} position={[p.x, p.y + 1.5, p.z]} />
        ))}
      </RigidBody>
    </>
  )
}
