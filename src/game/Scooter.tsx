import { RoundedBox } from '@react-three/drei'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'
import { mapPixelToWorld } from './constants'

// Light grey electric scooter (modern city e-scooter style: dark side stripes, top case, round headlight).
// Built from primitives, 1.8 m long. Local frame: +z = front, y = up.
const SCOOTERS: { pixel: [number, number]; rotation: number; y: number }[] = [
  { pixel: [655, 127], rotation: Math.PI, y: 0.03 }, // on the back parking lot asphalt, right by the curb, facing north
]

const WHEEL_R = 0.28
const AXLE_Z = 0.65

function useMaterials() {
  return useMemo(
    () => ({
      body: new THREE.MeshStandardMaterial({ color: '#c7cacd', metalness: 0.35, roughness: 0.3 }),
      matte: new THREE.MeshStandardMaterial({ color: '#0b0b0c', roughness: 0.9 }),
      tyre: new THREE.MeshStandardMaterial({ color: '#111111', roughness: 0.95 }),
      metal: new THREE.MeshStandardMaterial({ color: '#9ea4aa', metalness: 0.8, roughness: 0.3 }),
      white: new THREE.MeshStandardMaterial({ color: '#3a3e42', roughness: 0.5 }), // stripes
      light: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#e8f2ff', emissiveIntensity: 1.2 }),
      tail: new THREE.MeshStandardMaterial({ color: '#c0161c', emissive: '#c0161c', emissiveIntensity: 0.6 }),
      screen: new THREE.MeshStandardMaterial({ color: '#1b2a36', metalness: 0.5, roughness: 0.1 }),
    }),
    [],
  )
}

type M = ReturnType<typeof useMaterials>

function Wheel({ m, z }: { m: M; z: number }) {
  return (
    <group position={[0, WHEEL_R, z]} rotation-z={Math.PI / 2}>
      <mesh material={m.tyre} castShadow>
        <cylinderGeometry args={[WHEEL_R, WHEEL_R, 0.11, 24]} />
      </mesh>
      <mesh material={m.metal}>
        <cylinderGeometry args={[0.16, 0.16, 0.115, 16]} />
      </mesh>
      <mesh material={m.matte}>
        <cylinderGeometry args={[0.06, 0.06, 0.13, 10]} />
      </mesh>
    </group>
  )
}

function ScooterModel({ m }: { m: M }) {
  const lean = -0.25 // front column leans back
  return (
    <group rotation-z={0.09}>
      {/* lean on the side stand */}
      <Wheel m={m} z={AXLE_Z} />
      <Wheel m={m} z={-AXLE_Z} />

      {/* Front fork and mudguard */}
      {[-0.07, 0.07].map((x) => (
        <mesh key={x} position={[x, 0.55, 0.6]} rotation-x={lean} material={m.metal} castShadow>
          <cylinderGeometry args={[0.022, 0.022, 0.6, 8]} />
        </mesh>
      ))}
      <mesh position={[0, 0.58, AXLE_Z]} rotation-x={-0.1} material={m.body} castShadow>
        <boxGeometry args={[0.14, 0.04, 0.36]} />
      </mesh>

      {/* Front shield + headlight nose */}
      <RoundedBox args={[0.36, 0.78, 0.2]} radius={0.07} position={[0, 0.72, 0.48]} rotation-x={lean} material={m.body} castShadow />
      <RoundedBox args={[0.32, 0.26, 0.22]} radius={0.08} position={[0, 1.02, 0.55]} rotation-x={lean} material={m.body} castShadow />
      <mesh position={[0, 1.0, 0.665]} rotation-x={lean} material={m.light}>
        <boxGeometry args={[0.2, 0.09, 0.02]} />
      </mesh>
      <mesh position={[0.11, 0.62, 0.59]} rotation-x={lean} material={m.white}>
        <boxGeometry args={[0.04, 0.6, 0.01]} />
      </mesh>

      {/* Handlebar, display, grips, mirrors */}
      <mesh position={[0, 1.13, 0.46]} rotation-z={Math.PI / 2} material={m.matte}>
        <cylinderGeometry args={[0.016, 0.016, 0.64, 8]} />
      </mesh>
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[s * 0.3, 1.13, 0.46]} rotation-z={Math.PI / 2} material={m.tyre}>
            <cylinderGeometry args={[0.022, 0.022, 0.1, 8]} />
          </mesh>
          <mesh position={[s * 0.24, 1.24, 0.47]} rotation-z={s * -0.35} material={m.matte}>
            <cylinderGeometry args={[0.009, 0.009, 0.24, 6]} />
          </mesh>
          <mesh position={[s * 0.29, 1.36, 0.48]} rotation-z={s * 0.3} material={m.matte} castShadow>
            <boxGeometry args={[0.12, 0.08, 0.02]} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 1.2, 0.44]} rotation-x={-0.5} material={m.screen}>
        <boxGeometry args={[0.17, 0.09, 0.03]} />
      </mesh>

      {/* Floorboard, rear body with white stripes, seat, top case, tail light */}
      <RoundedBox args={[0.34, 0.1, 0.56]} radius={0.03} position={[0, 0.33, 0.1]} material={m.body} castShadow />
      <RoundedBox args={[0.38, 0.42, 0.86]} radius={0.1} position={[0, 0.6, -0.44]} material={m.body} castShadow />
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 0.192, 0.56, -0.45]} rotation-x={0.12} material={m.white}>
          <boxGeometry args={[0.005, 0.035, 0.66]} />
        </mesh>
      ))}
      <RoundedBox args={[0.36, 0.1, 0.74]} radius={0.04} position={[0, 0.86, -0.38]} rotation-x={0.05} material={m.matte} castShadow />
      <RoundedBox args={[0.4, 0.3, 0.36]} radius={0.06} position={[0, 1.05, -0.9]} material={m.body} castShadow />
      <mesh position={[0, 0.7, -0.875]} material={m.tail}>
        <boxGeometry args={[0.22, 0.04, 0.02]} />
      </mesh>
      {/* Swingarm / motor hub */}
      <mesh position={[0.12, 0.33, -0.48]} material={m.matte} castShadow>
        <boxGeometry args={[0.08, 0.12, 0.42]} />
      </mesh>
    </group>
  )
}

export function Scooters() {
  const m = useMaterials()
  return (
    <>
      {SCOOTERS.map((s, i) => {
        const [x, z] = mapPixelToWorld(...s.pixel)
        return (
          <group key={i} position={[x, s.y, z]} rotation-y={s.rotation}>
            <ScooterModel m={m} />
            <RigidBody type="fixed" colliders={false}>
              <CuboidCollider args={[0.2, 0.6, 0.9]} position={[0, 0.6, 0]} />
            </RigidBody>
          </group>
        )
      })}
    </>
  )
}
