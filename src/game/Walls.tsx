import { Instance, Instances } from '@react-three/drei'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'
import { Barrier, IronGate } from './Barrier'
import { CURB_HEIGHT, MAP_METERS_PER_PIXEL, mapPixelToWorld } from './constants'
import { GATE_CENTER_PX, GATE_HALF_WIDTH, WALL_LINE_PX } from './Entrance'
import type { Px } from './Ground'
import { flagstoneTexture } from './textures'

// Boundary wall outline on ENSA_MAP.png (pixels).
// - west: the wall is between the school and the west road (the west road is outside),
// - east: the wall runs beyond the east road, down to the bottom wall. The east road, the top-right
//   parking lot and the white building next to it are part of the school.
// The bottom wall has an opening where the east road passes through, with the barrier. Openings are cut where an opening's
// centre lies on a wall.
// The top-right bump goes around the Génie Mécanique workshop
const OUTLINE: Px[] = [[118, 30], [625, 30], [625, 4], [800, 4], [800, 88], [918, 88], [918, 830], [118, 830]]

// East road passing through the bottom wall (road edges x = 818..862 px)
const ROAD_GATE = { center: [840, WALL_LINE_PX] as Px, width: (862 - 818) * MAP_METERS_PER_PIXEL }

// Service road through the bottom wall (lane edges x = 119..143 px)
const SERVICE_GATE = { center: [131, WALL_LINE_PX] as Px, width: (143 - 119) * MAP_METERS_PER_PIXEL }

const OPENINGS: { center: Px; width: number }[] = [
  { center: [GATE_CENTER_PX, WALL_LINE_PX], width: GATE_HALF_WIDTH * 2 }, // main entrance gate
  ROAD_GATE, // east road entrance, with the barrier
  SERVICE_GATE, // red iron gate of the service road, bottom-left corner
]

const HEIGHT = 2.4 // core wall (collision height)
const THICKNESS = 0.3
// Facade rhythm from the site photo: white slabs (alternating heights) separated by dark louvre slots,
// with rough stone panels on every other slab.
const MODULE = 2.0 // slab + slot
const SLAB_WIDTH = 1.7
const SLOT_WIDTH = MODULE - SLAB_WIDTH

type Piece = { center: [number, number]; length: number; angle: number; outward: [number, number] }

function buildPieces(): Piece[] {
  const points = OUTLINE.map(([px, py]) => mapPixelToWorld(px, py))
  const cx = points.reduce((s, p) => s + p[0], 0) / points.length
  const cz = points.reduce((s, p) => s + p[1], 0) / points.length
  const openings = OPENINGS.map((o) => ({ at: mapPixelToWorld(...o.center), width: o.width }))
  const pieces: Piece[] = []

  // A corner is concave (inside corner) when it turns against the outline's winding.
  // Walls sit inside the outline, so only concave corners leave a gap to fill.
  const n = points.length
  let area = 0
  for (let i = 0; i < n; i++) {
    const [ax, az] = points[i]
    const [bx, bz] = points[(i + 1) % n]
    area += ax * bz - bx * az
  }
  const concave = points.map((p, i) => {
    const prev = points[(i - 1 + n) % n]
    const next = points[(i + 1) % n]
    const cross = (p[0] - prev[0]) * (next[1] - p[1]) - (p[1] - prev[1]) * (next[0] - p[0])
    return Math.sign(cross) !== Math.sign(area)
  })

  for (let i = 0; i < n; i++) {
    const [x1, z1] = points[i]
    const [x2, z2] = points[(i + 1) % n]
    const len = Math.hypot(x2 - x1, z2 - z1)
    const dx = (x2 - x1) / len
    const dz = (z2 - z1) / len
    // Outward normal: the perpendicular pointing away from the middle of the campus
    let nx = -dz
    let nz = dx
    if (nx * ((x1 + x2) / 2 - cx) + nz * ((z1 + z2) / 2 - cz) < 0) {
      nx = -nx
      nz = -nz
    }

    // Split this edge around any opening that sits on it
    let spans: [number, number][] = [[0, len]]
    for (const o of openings) {
      const t = (o.at[0] - x1) * dx + (o.at[1] - z1) * dz
      const off = Math.abs((o.at[0] - x1) * nx + (o.at[1] - z1) * nz)
      if (off > 0.5 || t < 0 || t > len) continue
      spans = spans.flatMap(([a, b]): [number, number][] => {
        const ga = t - o.width / 2
        const gb = t + o.width / 2
        if (gb <= a || ga >= b) return [[a, b]]
        return ([[a, ga], [gb, b]] as [number, number][]).filter(([s, e]) => e - s > 0.1)
      })
    }

    for (const [a, b] of spans) {
      // At inside corners, extend by the wall thickness so the corner closes up
      const ea = a === 0 && concave[i] ? -THICKNESS : a
      const eb = b === len && concave[(i + 1) % n] ? len + THICKNESS : b
      const mid = (ea + eb) / 2
      pieces.push({
        // The wall sits just inside the outline, so its outer face is on the line
        center: [x1 + dx * mid - (nx * THICKNESS) / 2, z1 + dz * mid - (nz * THICKNESS) / 2],
        length: eb - ea,
        angle: Math.atan2(-dz, dx),
        outward: [nx, nz],
      })
    }
  }
  return pieces
}

export function Walls() {
  const pieces = useMemo(buildPieces, [])

  // Slabs, slots and stone panels along the outer face of every wall piece
  const facade = useMemo(() => {
    type Part = { position: [number, number, number]; angle: number; scale: [number, number, number] }
    const slabs: Part[] = []
    const slots: Part[] = []
    const stones: Part[] = []
    let n = 0
    for (const p of pieces) {
      const dx = Math.cos(p.angle)
      const dz = -Math.sin(p.angle)
      const count = Math.floor(p.length / MODULE)
      const start = -((count - 1) * MODULE) / 2
      const at = (along: number, out: number, y: number): [number, number, number] => [
        p.center[0] + dx * along + p.outward[0] * out,
        y,
        p.center[1] + dz * along + p.outward[1] * out,
      ]
      for (let i = 0; i < count; i++, n++) {
        const along = start + i * MODULE
        const h = n % 3 === 1 ? 3.1 : 2.7
        slabs.push({ position: at(along, THICKNESS / 2, CURB_HEIGHT + h / 2), angle: p.angle, scale: [SLAB_WIDTH, h, 0.22] })
        if (i < count - 1) {
          slots.push({ position: at(along + MODULE / 2, THICKNESS / 2 + 0.02, CURB_HEIGHT + 1.25), angle: p.angle, scale: [SLOT_WIDTH, 2.1, 0.1] })
        }
        if (n % 2 === 0) {
          stones.push({ position: at(along, THICKNESS / 2 + 0.13, CURB_HEIGHT + 1.35), angle: p.angle, scale: [1.3, 0.95, 0.06] })
        }
      }
    }
    return { slabs, slots, stones }
  }, [pieces])

  const materials = useMemo(
    () => ({
      wall: new THREE.MeshStandardMaterial({ color: '#f1f0ec', roughness: 0.9 }),
      slot: new THREE.MeshStandardMaterial({ color: '#4a4e52', roughness: 0.6, metalness: 0.3 }),
      stone: new THREE.MeshStandardMaterial({ map: flagstoneTexture(1), roughness: 0.95 }),
    }),
    [],
  )

  return (
    <>
      <Instances limit={pieces.length} material={materials.wall} castShadow receiveShadow>
        <boxGeometry />
        {pieces.map((p, i) => (
          <Instance
            key={i}
            position={[p.center[0], CURB_HEIGHT + HEIGHT / 2, p.center[1]]}
            rotation-y={p.angle}
            scale={[p.length, HEIGHT, THICKNESS]}
          />
        ))}
      </Instances>

      {(['slabs', 'slots', 'stones'] as const).map((kind) => (
        <Instances
          key={kind}
          limit={facade[kind].length}
          material={kind === 'slabs' ? materials.wall : kind === 'slots' ? materials.slot : materials.stone}
          castShadow
          receiveShadow
        >
          <boxGeometry />
          {facade[kind].map((p, i) => (
            <Instance key={i} position={p.position} rotation-y={p.angle} scale={p.scale} />
          ))}
        </Instances>
      ))}

      <RoadBarrier />
      <ServiceGate />

      <RigidBody type="fixed" colliders={false}>
        {pieces.map((p, i) => (
          <CuboidCollider
            key={i}
            args={[p.length / 2, HEIGHT / 2, THICKNESS / 2]}
            position={[p.center[0], CURB_HEIGHT + HEIGHT / 2, p.center[1]]}
            rotation={[0, p.angle, 0]}
          />
        ))}
      </RigidBody>
    </>
  )
}

/** Barrier post just inside the east side of the road opening, arm reaching across the road (always open). */
function RoadBarrier() {
  const [cx, z] = mapPixelToWorld(...ROAD_GATE.center)
  const x = cx + ROAD_GATE.width / 2 + 0.3
  return <Barrier position={[x, 0, z - 0.6]} rotation={Math.PI} />
}

/** Red iron bar gate across the service road opening (open). */
function ServiceGate() {
  const [x, z] = mapPixelToWorld(...SERVICE_GATE.center)
  return <IronGate position={[x, CURB_HEIGHT, z - THICKNESS / 2]} width={SERVICE_GATE.width} open />
}
