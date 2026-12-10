import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'
import { Interact } from './Interact'
import { usePlayer } from './stats'

// Grey metal lockers around campus. Each pays out its DH once (press E), then stays open; which ones
// are empty is saved with the player.
type Locker = { id: string; pixel: [number, number]; rotation: number; amount: number }

export const LOCKERS: Locker[] = [
  { id: 'locker_h_courtyard', pixel: [316.5, 470], rotation: Math.PI / 2, amount: 25 },
  { id: 'locker_h_north', pixel: [316.5, 405], rotation: Math.PI / 2, amount: 20 },
  { id: 'locker_k_courtyard', pixel: [362.5, 262], rotation: -Math.PI / 2, amount: 35 },
]

const W = 0.55
const H = 1.85
const D = 0.5

export function Lockers() {
  return (
    <>
      {LOCKERS.map((l) => (
        <LockerBox key={l.id} locker={l} />
      ))}
    </>
  )
}

function LockerBox({ locker }: { locker: Locker }) {
  const emptied = usePlayer((s) => s.lockers.includes(locker.id))
  const m = useMemo(
    () => ({
      body: new THREE.MeshStandardMaterial({ color: '#8d959e', metalness: 0.5, roughness: 0.45 }),
      door: new THREE.MeshStandardMaterial({ color: '#a3abb4', metalness: 0.5, roughness: 0.4 }),
      dark: new THREE.MeshStandardMaterial({ color: '#2b2f34' }),
      slot: new THREE.MeshStandardMaterial({ color: '#41474e' }),
    }),
    [],
  )
  const [x, z] = mapPixelToWorld(...locker.pixel)
  const y = CURB_HEIGHT
  // The front faces +z in local space; the use spot is 0.8 m in front of it
  const fx = Math.sin(locker.rotation)
  const fz = Math.cos(locker.rotation)
  return (
    <>
      <RigidBody type="fixed" colliders={false} position={[x, y, z]} rotation-y={locker.rotation}>
        <CuboidCollider args={[W / 2, H / 2, D / 2]} position={[0, H / 2, 0]} />
        <mesh material={m.body} position={[0, H / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[W, H, D]} />
        </mesh>
        {/* inside, seen when open */}
        <mesh material={m.dark} position={[0, H / 2, D / 2 - 0.005]}>
          <planeGeometry args={[W - 0.08, H - 0.1]} />
        </mesh>
        {/* door, hinged on its left edge */}
        <group position={[-W / 2 + 0.03, 0, D / 2 + 0.012]} rotation-y={emptied ? -1.9 : 0}>
          <mesh material={m.door} position={[(W - 0.06) / 2, H / 2, 0]} castShadow>
            <boxGeometry args={[W - 0.06, H - 0.08, 0.02]} />
          </mesh>
          {[0.3, 0.38, 0.46].map((v) => (
            <mesh key={v} material={m.slot} position={[(W - 0.06) / 2, H - v, 0.012]}>
              <boxGeometry args={[W - 0.22, 0.025, 0.005]} />
            </mesh>
          ))}
          <mesh material={m.dark} position={[W - 0.12, H / 2, 0.02]}>
            <boxGeometry args={[0.03, 0.12, 0.02]} />
          </mesh>
        </group>
      </RigidBody>
      <Interact
        position={[x + fx * 0.8, y, z + fz * 0.8]}
        label="Fouiller le casier"
        disabled={emptied}
        onUse={() => usePlayer.getState().openLocker(locker.id, locker.amount)}
      />
    </>
  )
}
