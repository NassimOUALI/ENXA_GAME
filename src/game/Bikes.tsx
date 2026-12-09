import { Instance, Instances } from '@react-three/drei'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { mapPixelToWorld } from './constants'

// ---------------------------------------------------------------------------------------------
// Two-wheelers parked in the top-right corner of the back parking lot: 50cc mopeds and
// "vitesse" bicycles (geared mountain bikes), random colours, nose to the wall.
// Each model = a painted part (coloured per bike) + a dark part, drawn with instancing.
// Local frame: +z = front, y = up.
// ---------------------------------------------------------------------------------------------
const ROWS: { from: [number, number]; to: [number, number] }[] = [
  { from: [808, 101], to: [902, 101] },
  { from: [808, 124], to: [902, 124] },
]
const SPACING = 1.0 // metres between bikes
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

export function Bikes() {
  const data = useMemo(() => {
    const models = { moped: moped(), bicycle: bicycle() }
    const placed: Record<'moped' | 'bicycle', { position: THREE.Vector3Tuple; rotation: THREE.Vector3Tuple; color: string }[]> = { moped: [], bicycle: [] }
    const rand = rng(7)
    for (const row of ROWS) {
      const [x1, z1] = mapPixelToWorld(...row.from)
      const [x2, z2] = mapPixelToWorld(...row.to)
      const len = Math.hypot(x2 - x1, z2 - z1)
      for (let d = 0.5; d < len; d += SPACING) {
        if (rand() < 0.22) continue // free spot
        const kind = rand() < 0.55 ? 'moped' : 'bicycle'
        const colors = kind === 'moped' ? MOPED_COLORS : BICYCLE_COLORS
        const t = d / len
        placed[kind].push({
          position: [x1 + (x2 - x1) * t + (rand() - 0.5) * 0.15, ROAD_Y, z1 + (z2 - z1) * t + (rand() - 0.5) * 0.4],
          // nose to the north wall, a little crooked, leaning on the stand
          rotation: [0, Math.PI + (rand() - 0.5) * 0.3, (rand() < 0.5 ? -1 : 1) * (0.08 + rand() * 0.05)],
          color: colors[Math.floor(rand() * colors.length)],
        })
      }
    }
    return {
      models,
      placed,
      materials: {
        painted: new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.3, roughness: 0.4 }),
        dark: new THREE.MeshStandardMaterial({ color: '#151515', roughness: 0.85 }),
      },
    }
  }, [])

  return (
    <>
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
