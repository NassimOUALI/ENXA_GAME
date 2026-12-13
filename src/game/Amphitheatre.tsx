import { RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import * as THREE from 'three'
import { CURB_HEIGHT, MAP_METERS_PER_PIXEL, mapPixelToWorld } from './constants'
import { ENTRANCE, ENTRANCE_OFF, GEOMS, LOBBY_R, PETALS, SLIT, TEACHER_DOOR } from './amphiPlan'
import { InteractDoor } from './InteractDoor'
import { facadeTexture, panelWallTexture, sideUVsByHeight } from './textures'
import { AMPHI_DOORS, TO_AMPHI, useTravel } from './travel'

// ---------------------------------------------------------------------------------------------
// Amphitheatre building, traced on ENSA_MAP.png around a round central hall (pixel 616,484):
// - 3 amphitheatres = the 3 red petals, pointing north, east (the biggest) and south
// - low wings between the petals; the west one is the glazed entrance lobby
// - entrance steps facing the courtyard (west), under the red ring canopy with white slats
// Angles are measured on the map image: 0 = east, 90 = south (image y goes down).
// ---------------------------------------------------------------------------------------------
const CENTER = mapPixelToWorld(616, 484)
const PX = MAP_METERS_PER_PIXEL
const deg = (a: number) => (a * Math.PI) / 180

const HUB_RADIUS = 29 * PX
const PODIUM = 0.75 // entrance terrace height (5 steps of 15 cm)
const STEP_DEPTH = 0.45

type Petal = (typeof PETALS)[number] // the three amphitheatres: sizes shared with the inside (amphiPlan.ts)

type Wing = { a0: number; a1: number; r1: number; height: number; glass?: boolean }
const WINGS: Wing[] = [
  { a0: 90, a1: 270, r1: 66, height: 4.6, glass: true }, // entrance lobby (west)
  { a0: -90, a1: 0, r1: 100, height: 4.2 },
  { a0: 0, a1: 90, r1: 108, height: 4.2 },
]

const RING = { a0: 111, a1: 249, inner: 70 * PX, outer: 95 * PX, height: 5.6 }

const COLORS = { white: '#efece6', roof: '#9c5f50', red: '#d8362b', column: '#a3a8ab', step: '#d9d2c5', dome: '#7f9aa8' }

/** Flat annular sector (map-image angles in degrees), extruded upward from y = 0 to `height`. */
function sector(r0: number, r1: number, a0: number, a1: number, height: number) {
  const s = new THREE.Shape()
  // Shape y becomes world -z, so image angle a is shape angle -a
  s.absarc(0, 0, r1, -deg(a0), -deg(a1), true)
  s.absarc(0, 0, r0, -deg(a1), -deg(a0), false)
  const g = new THREE.ExtrudeGeometry(s, { depth: height, bevelEnabled: false, curveSegments: 48 })
  g.rotateX(-Math.PI / 2)
  return g
}

/** Petal-shaped hall: a trapezoid whose height grows from h0 (centre) to h1 (outer end) on a gentle curve. */
function petal(p: Petal, grow = 0, thickness?: number) {
  const n = 10 // subdivisions along the long sides, so the roof can curve
  const r0 = p.r0 * PX - grow
  const r1 = p.r1 * PX + grow
  const w = (t: number) => (p.w0 + (p.w1 - p.w0) * t) * PX + grow
  const pts: THREE.Vector2[] = []
  for (let i = 0; i <= n; i++) pts.push(new THREE.Vector2(r0 + (r1 - r0) * (i / n), -w(i / n)))
  for (let i = n; i >= 0; i--) pts.push(new THREE.Vector2(r0 + (r1 - r0) * (i / n), w(i / n)))
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 1, bevelEnabled: false })
  g.rotateX(-Math.PI / 2) // shape x = along the axis, shape y = -z; extrusion = up (0..1)
  const height = (t: number) => p.h0 + (p.h1 - p.h0) * (1 - (1 - t) * (1 - t))
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.clamp((pos.getX(i) - r0) / (r1 - r0), 0, 1)
    const top = height(t)
    const y = pos.getY(i)
    pos.setY(i, thickness === undefined ? y * top : top + y * thickness)
  }
  g.computeVertexNormals()
  sideUVsByHeight(g) // wall texture: v = height in metres
  g.rotateY(-deg(p.angle)) // axis along +x -> along the image angle
  return g
}

function useParts() {
  return useMemo(() => {
    const std = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
      new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra })
    const m = {
      white: std(COLORS.white),
      panels: new THREE.MeshStandardMaterial({ map: panelWallTexture(), roughness: 0.85 }),
      roof: std(COLORS.roof),
      red: std(COLORS.red, { roughness: 0.6, emissive: COLORS.red, emissiveIntensity: 0.25 }),
      column: std(COLORS.column, { roughness: 0.6 }),
      step: std(COLORS.step),
      dome: std(COLORS.dome, { metalness: 0.5, roughness: 0.2 }),
      darkGlass: std('#26303a', { metalness: 0.4, roughness: 0.15, emissive: '#0d1520', emissiveIntensity: 0.4 }),
      glass: new THREE.MeshStandardMaterial({ map: facadeTexture('glass', 3, 4.6), roughness: 0.3 }),
      wing: new THREE.MeshStandardMaterial({ map: facadeTexture('louvers', 3, 4.2), roughness: 0.85 }),
    }

    const wings = WINGS.map((w) => {
      const g = sector(HUB_RADIUS - 0.5, w.r1 * PX, w.a0, w.a1, w.height)
      sideUVsByHeight(g)
      return { g, glass: !!w.glass }
    })
    // Entrance steps: stacked sectors, the top one is the terrace in front of the lobby
    const steps = Array.from({ length: 5 }, (_, i) =>
      sector(HUB_RADIUS, RING.inner + (5 - i) * STEP_DEPTH, RING.a0 - 2, RING.a1 + 2, (i + 1) * (PODIUM / 5)),
    )

    // Ring canopy: red outer beam, a thinner inner beam, white radial slats, columns under the beam
    const beam = sector(RING.outer - 0.45, RING.outer, RING.a0, RING.a1, 1.1)
    const innerBeam = sector(RING.inner, RING.inner + 0.3, RING.a0, RING.a1, 0.35)
    const slatCount = 46
    const slats: { x: number; z: number; rot: number }[] = []
    for (let i = 0; i <= slatCount; i++) {
      const a = deg(RING.a0 + ((RING.a1 - RING.a0) * i) / slatCount)
      const r = (RING.inner + RING.outer) / 2
      slats.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, rot: -a })
    }
    const columns: [number, number][] = []
    for (let i = 0; i <= 12; i++) {
      const a = deg(RING.a0 + 3 + ((RING.a1 - RING.a0 - 6) * i) / 12)
      columns.push([Math.cos(a) * (RING.outer - 0.25), Math.sin(a) * (RING.outer - 0.25)])
    }

    return {
      m,
      wings,
      steps,
      petals: PETALS.map((p) => ({ body: petal(p), roof: petal(p, 0.4, 0.45) })),
      hub: new THREE.CylinderGeometry(HUB_RADIUS, HUB_RADIUS, 10, 48),
      hubBand: new THREE.CylinderGeometry(HUB_RADIUS + 0.25, HUB_RADIUS + 0.25, 0.8, 48),
      dome: new THREE.SphereGeometry(HUB_RADIUS - 0.4, 48, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      beam,
      innerBeam,
      slats,
      columns,
      slits: slitWindows(),
      drumBand: new THREE.CylinderGeometry(HUB_RADIUS + 0.04, HUB_RADIUS + 0.04, 1.7, 48, 1, true),
    }
  }, [])
}

export function Amphitheatre() {
  const p = useParts()
  const { m } = p
  return (
    <>
    {/* Doors that work, matching the inside: the two glass entrance doors (into the vestibule), and
        the teachers' doors by each stage */}
    {[-1, 1].map((k) => (
      <InteractDoor key={k} position={[CENTER[0] - LOBBY_R - 0.05, CURB_HEIGHT + PODIUM, CENTER[1] + k * ENTRANCE_OFF]} yaw={-Math.PI / 2} width={ENTRANCE.w} height={ENTRANCE.h} glass double frameColor="#3a3f43" onOpen={() => useTravel.getState().travel(TO_AMPHI)} />
    ))}
    {AMPHI_DOORS.map((d) => (
      <InteractDoor key={d.id} position={d.outside.pos} yaw={d.outside.yaw} width={TEACHER_DOOR.w} height={TEACHER_DOOR.h} color="#6e1f22" frameColor="#3a3f43" onOpen={() => useTravel.getState().travel(d.toAmphi)} />
    ))}
    <group position={[CENTER[0], CURB_HEIGHT, CENTER[1]]}>
      {/* Tall narrow windows along the amphitheatres (the dark slits inside) and the band of windows round the drum */}
      <mesh geometry={p.slits} material={m.darkGlass} />
      <mesh geometry={p.drumBand} position-y={6.3 + 0.85} material={m.darkGlass} />
      <RigidBody type="fixed" colliders="trimesh">
        {p.petals.map((pt, i) => (
          <mesh key={`p${i}`} geometry={pt.body} material={[m.white, m.panels]} castShadow receiveShadow />
        ))}
        {p.wings.map((w, i) => (
          <mesh key={`w${i}`} geometry={w.g} material={[m.white, w.glass ? m.glass : m.wing]} castShadow receiveShadow />
        ))}
        {p.steps.map((g, i) => (
          <mesh key={`s${i}`} geometry={g} material={m.step} receiveShadow />
        ))}
        <mesh geometry={p.hub} position-y={5} material={m.white} castShadow receiveShadow />
      </RigidBody>

      {/* Curved terracotta roofs over the three amphitheatres */}
      {p.petals.map((pt, i) => (
        <mesh key={`r${i}`} geometry={pt.roof} material={m.roof} castShadow receiveShadow />
      ))}

      {/* Central round hall: red band and a low glazed dome with a cross rib (seen on the map) */}
      <mesh geometry={p.hubBand} position-y={9.7} material={m.red} castShadow />
      <mesh geometry={p.dome} position-y={10} scale-y={0.3} material={m.dome} castShadow />
      <mesh position-y={10.6} material={m.white}>
        <boxGeometry args={[HUB_RADIUS * 2 - 0.8, 0.3, 0.3]} />
      </mesh>
      <mesh position-y={10.6} material={m.white}>
        <boxGeometry args={[0.3, 0.3, HUB_RADIUS * 2 - 0.8]} />
      </mesh>

      {/* Red ring canopy over the entrance steps */}
      <group position-y={RING.height}>
        <mesh geometry={p.beam} material={m.red} castShadow />
        <mesh geometry={p.innerBeam} position-y={0.5} material={m.red} castShadow />
        {p.slats.map((s, i) => (
          <mesh key={i} position={[s.x, 1.2, s.z]} rotation-y={s.rot} material={m.white} castShadow>
            <boxGeometry args={[RING.outer - RING.inner, 0.18, 0.35]} />
          </mesh>
        ))}
      </group>
      <RigidBody type="fixed" colliders="hull">
        {p.columns.map(([x, z], i) => (
          <mesh key={i} position={[x, RING.height / 2, z]} material={m.column} castShadow>
            <cylinderGeometry args={[0.22, 0.22, RING.height, 10]} />
          </mesh>
        ))}
      </RigidBody>
    </group>
    </>
  )
}

/** Window slits on the outside of the amphitheatres' side walls, where the slits are inside */
function slitWindows() {
  const parts: THREE.BufferGeometry[] = []
  for (const g of GEOMS) {
    for (const side of [-1, 1]) {
      const out = [g.n[0] * side, g.n[1] * side]
      for (const s of g.slits) {
        const [x, z] = g.at(s, side * (g.wo(s) + 0.03))
        parts.push(new THREE.PlaneGeometry(SLIT.w, 3.6).rotateY(Math.atan2(out[0], out[1])).translate(x, 1 + 1.8, z))
      }
    }
  }
  return mergeGeometries(parts)!
}
