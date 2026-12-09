import { Instance, Instances } from '@react-three/drei'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { mapPixelToWorld } from './constants'

// ---------------------------------------------------------------------------------------------
// Two-wheelers in the top-right corner of the back parking lot, random colours:
// - 50cc mopeds parked on the asphalt, nose to the wall
// - "vitesse" bicycles (geared mountain bikes) locked to hoop racks on a 50 cm concrete platform
//   beside it, reached by a ramp from the parking lot
// Each model = a painted part (coloured per bike) + a dark part, drawn with instancing.
// Local frame: +z = front, y = up.
// ---------------------------------------------------------------------------------------------
const MOPED_ROWS: { from: [number, number]; to: [number, number] }[] = [
  { from: [808, 102], to: [843, 102] },
  { from: [808, 127], to: [832, 127] }, // stops before the ramp
]
const PLATFORM = { x1: 848, y1: 96, x2: 906, y2: 140, height: 0.5 } // pixels, metres
const RAMP = { x1: 836, y1: 124, y2: 138 } // rises from x1 (ground) to the platform edge
const RACK_ROWS: [number, number][] = [[852, 104], [852, 126]] // start of each rack row (pixels), going east
const RACK_SPACING = 1.3
const MOPED_SPACING = 1.0
const ROAD_Y = 0.03

const MOPED_COLORS = ['#c0392b', '#1f4e9c', '#111111', '#f0f0f0', '#9aa1a8', '#2e7d32', '#d35400', '#6c3483']
const BICYCLE_COLORS = ['#e74c3c', '#2980b9', '#27ae60', '#f1c40f', '#111111', '#ecf0f1', '#8e44ad', '#16a085', '#e67e22']

/** Cylinder from a to b (for frame tubes). */
function tube(a: THREE.Vector3Tuple, b: THREE.Vector3Tuple, r: number) {
  const va = new THREE.Vector3(...a)
  const vb = new THREE.Vector3(...b)
  const len = va.distanceTo(vb)
  const g = new THREE.CylinderGeometry(r, r, len, 8)
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize()))
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2)
  return g
}
const box = (w: number, h: number, d: number, at: THREE.Vector3Tuple, rotX = 0) =>
  new THREE.BoxGeometry(w, h, d).rotateX(rotX).translate(...at)
const wheel = (r: number, tubeR: number, z: number) => new THREE.TorusGeometry(r, tubeR, 8, 28).rotateY(Math.PI / 2).translate(0, r + tubeR, z)
const merge = (parts: THREE.BufferGeometry[]) => mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!

function bicycle() {
  const R = 0.33
  const rear: THREE.Vector3Tuple = [0, R + 0.02, -0.52]
  const front: THREE.Vector3Tuple = [0, R + 0.02, 0.52]
  const bb: THREE.Vector3Tuple = [0, 0.32, 0]
  const seat: THREE.Vector3Tuple = [0, 0.82, -0.15]
  const headTop: THREE.Vector3Tuple = [0, 0.9, 0.36]
  const headBottom: THREE.Vector3Tuple = [0, 0.72, 0.41]
  const painted = merge([
    tube(bb, seat, 0.02),
    tube(bb, headBottom, 0.024),
    tube([0, 0.78, -0.13], headTop, 0.02),
    tube(bb, rear, 0.014),
    tube([0, 0.78, -0.13], rear, 0.013),
    tube(headTop, headBottom, 0.025),
    tube(headBottom, front, 0.018),
  ])
  const dark = merge([
    wheel(R, 0.022, -0.52),
    wheel(R, 0.022, 0.52),
    box(0.12, 0.05, 0.26, [0, 0.88, -0.17]), // saddle
    tube([0, 0.82, -0.15], [0, 0.86, -0.16], 0.012),
    tube(headTop, [0, 0.98, 0.33], 0.014), // stem
    tube([-0.3, 0.98, 0.33], [0.3, 0.98, 0.33], 0.012), // flat bar
    new THREE.CylinderGeometry(0.1, 0.1, 0.01, 16).rotateZ(Math.PI / 2).translate(0.04, 0.32, 0), // chainring
    new THREE.CylinderGeometry(0.06, 0.06, 0.03, 12).rotateZ(Math.PI / 2).translate(0.04, R + 0.02, -0.52), // cassette ("vitesses")
    box(0.006, 0.012, 0.54, [0.04, 0.33, -0.26]), // chain
  ])
  return { painted, dark, collider: [0.15, 0.5, 0.85] as const }
}

function moped() {
  const R = 0.27
  const painted = merge([
    box(0.36, 0.55, 0.09, [0, 0.62, 0.42], -0.3), // leg shield
    box(0.3, 0.28, 0.62, [0, 0.6, -0.36]), // rear body under the seat
    box(0.2, 0.2, 0.22, [0, 0.98, 0.47], -0.3), // headlight cowl
    box(0.12, 0.05, 0.38, [0, 0.62, 0.6], -0.15), // front mudguard
    tube([0, 0.45, 0.35], [0, 0.5, -0.1], 0.05), // step-through spine
  ])
  const dark = merge([
    wheel(R, 0.055, 0.6),
    wheel(R, 0.055, -0.58),
    box(0.27, 0.09, 0.58, [0, 0.79, -0.33]), // seat
    box(0.3, 0.03, 0.3, [0, 0.82, -0.76]), // rear rack
    box(0.2, 0.22, 0.34, [0.02, 0.34, -0.2]), // engine
    tube([0.12, 0.3, -0.25], [0.14, 0.42, -0.68], 0.03), // exhaust
    tube([0.06, R + 0.05, 0.6], [0.06, 0.96, 0.44], 0.02), // fork
    tube([-0.06, R + 0.05, 0.6], [-0.06, 0.96, 0.44], 0.02),
    tube([-0.32, 1.04, 0.43], [0.32, 1.04, 0.43], 0.014), // handlebar
    box(0.12, 0.07, 0.02, [0, 1.0, 0.585], -0.3), // headlight lens frame
    tube([0.22, 1.04, 0.43], [0.27, 1.22, 0.45], 0.008), // mirrors
    tube([-0.22, 1.04, 0.43], [-0.27, 1.22, 0.45], 0.008),
  ])
  return { painted, dark, collider: [0.2, 0.55, 0.9] as const }
}

/** Small deterministic random generator, so the same bikes appear on every load. */
function rng(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
}

/** Inverted-U steel hoop rack; the hoop runs along z, so a bike stands beside it. */
function rack() {
  return merge([
    new THREE.TorusGeometry(0.35, 0.025, 6, 16, Math.PI).rotateY(Math.PI / 2).translate(0, 0.45, 0),
    tube([0, 0, -0.35], [0, 0.45, -0.35], 0.025),
    tube([0, 0, 0.35], [0, 0.45, 0.35], 0.025),
  ])
}

type Placed = { position: THREE.Vector3Tuple; rotation: THREE.Vector3Tuple; color: string }

function Platform() {
  const parts = useMemo(() => {
    const [x1, z1] = mapPixelToWorld(PLATFORM.x1, PLATFORM.y1)
    const [x2, z2] = mapPixelToWorld(PLATFORM.x2, PLATFORM.y2)
    const [rx] = mapPixelToWorld(RAMP.x1, RAMP.y1)
    const [, rz1] = mapPixelToWorld(RAMP.x1, RAMP.y1)
    const [, rz2] = mapPixelToWorld(RAMP.x1, RAMP.y2)
    const len = x1 - rx
    // Ramp wedge: triangle in x-y, extruded along z
    const ramp = new THREE.ExtrudeGeometry(
      new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(len, 0), new THREE.Vector2(len, PLATFORM.height)]),
      { depth: rz2 - rz1, bevelEnabled: false },
    ).translate(rx, 0, rz1)
    return { x1, z1, x2, z2, ramp, material: new THREE.MeshStandardMaterial({ color: '#cbc4b8', roughness: 0.95 }) }
  }, [])
  const { x1, z1, x2, z2 } = parts
  const h = PLATFORM.height
  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        <mesh position={[(x1 + x2) / 2, h / 2, (z1 + z2) / 2]} material={parts.material} castShadow receiveShadow>
          <boxGeometry args={[x2 - x1, h, z2 - z1]} />
        </mesh>
        <CuboidCollider args={[(x2 - x1) / 2, h / 2, (z2 - z1) / 2]} position={[(x1 + x2) / 2, h / 2, (z1 + z2) / 2]} />
      </RigidBody>
      <RigidBody type="fixed" colliders="hull">
        <mesh geometry={parts.ramp} material={parts.material} receiveShadow />
      </RigidBody>
    </>
  )
}

export function Bikes() {
  const data = useMemo(() => {
    const models = { moped: moped(), bicycle: bicycle() }
    const placed: Record<'moped' | 'bicycle', Placed[]> = { moped: [], bicycle: [] }
    const racks: THREE.Vector3Tuple[] = []
    const rand = rng(7)
    const lean = () => (rand() < 0.5 ? -1 : 1) * (0.08 + rand() * 0.05)

    // Mopeds on the asphalt
    for (const row of MOPED_ROWS) {
      const [x1, z1] = mapPixelToWorld(...row.from)
      const [x2] = mapPixelToWorld(...row.to)
      for (let x = x1 + 0.5; x < x2; x += MOPED_SPACING) {
        if (rand() < 0.2) continue // free spot
        placed.moped.push({
          position: [x + (rand() - 0.5) * 0.15, ROAD_Y, z1 + (rand() - 0.5) * 0.4],
          rotation: [0, Math.PI + (rand() - 0.5) * 0.3, lean()],
          color: MOPED_COLORS[Math.floor(rand() * MOPED_COLORS.length)],
        })
      }
    }
    // Bicycles locked upright beside the hoop racks on the platform
    const [px2] = mapPixelToWorld(PLATFORM.x2, PLATFORM.y1)
    for (const start of RACK_ROWS) {
      const [x1, z] = mapPixelToWorld(...start)
      for (let x = x1; x < px2 - 0.6; x += RACK_SPACING) {
        racks.push([x, PLATFORM.height, z])
        if (rand() < 0.25) continue // empty rack
        placed.bicycle.push({
          position: [x + 0.22, PLATFORM.height, z + (rand() - 0.5) * 0.1],
          rotation: [0, (rand() < 0.5 ? 0 : Math.PI) + (rand() - 0.5) * 0.08, 0.03],
          color: BICYCLE_COLORS[Math.floor(rand() * BICYCLE_COLORS.length)],
        })
      }
    }
    return {
      models,
      placed,
      racks,
      rack: rack(),
      materials: {
        painted: new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.3, roughness: 0.4 }),
        dark: new THREE.MeshStandardMaterial({ color: '#151515', roughness: 0.85 }),
        steel: new THREE.MeshStandardMaterial({ color: '#a7adb2', metalness: 0.8, roughness: 0.35 }),
      },
    }
  }, [])

  return (
    <>
      <Platform />
      <Instances limit={data.racks.length} geometry={data.rack} material={data.materials.steel} castShadow>
        {data.racks.map((p, i) => (
          <Instance key={i} position={p} />
        ))}
      </Instances>
      {(['moped', 'bicycle'] as const).map((kind) => {
        const model = data.models[kind]
        const list = data.placed[kind]
        return (
          <group key={kind}>
            <Instances limit={list.length} geometry={model.painted} material={data.materials.painted} castShadow>
              {list.map((b, i) => (
                <Instance key={i} position={b.position} rotation={b.rotation} color={b.color} />
              ))}
            </Instances>
            <Instances limit={list.length} geometry={model.dark} material={data.materials.dark} castShadow>
              {list.map((b, i) => (
                <Instance key={i} position={b.position} rotation={b.rotation} />
              ))}
            </Instances>
            <RigidBody type="fixed" colliders={false}>
              {list.map((b, i) => (
                <CuboidCollider key={i} args={[...model.collider]} position={[b.position[0], b.position[1] + model.collider[1], b.position[2]]} rotation={[0, b.rotation[1], 0]} />
              ))}
            </RigidBody>
          </group>
        )
      })}
    </>
  )
}
