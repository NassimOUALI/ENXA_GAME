import { Merged } from '@react-three/drei'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo, type ReactNode } from 'react'
import * as THREE from 'three'
import { bicycle, moped } from './Bikes'
import { buildCarGeometries, CAR_MODELS } from './Parking'
import { PoloModel } from './Polo'
import { ScooterModel, useScooterMaterials } from './Scooter'
import { frontAxis, vehicles, type Vehicle } from './fleet'

// Draws every parked vehicle (cars and bikes stay instanced: a few draw calls for all of them)
// and gives each one a collider.

type Parts = React.FC<{ position?: THREE.Vector3Tuple; rotation?: THREE.Vector3Tuple; scale?: THREE.Vector3Tuple; color?: string }>[]

export function Vehicles() {
  const meshes = useMemo(() => {
    const paint = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.35, metalness: 0.3 })
    const carGlass = new THREE.MeshStandardMaterial({ color: '#1c2733', roughness: 0.1, metalness: 0.6 })
    const tyre = new THREE.MeshStandardMaterial({ color: '#151515', roughness: 0.9 })
    const bikePaint = new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.3, roughness: 0.4 })
    const bikeDark = new THREE.MeshStandardMaterial({ color: '#151515', roughness: 0.85 })
    const list: THREE.Mesh[] = []
    for (const m of CAR_MODELS) {
      const g = buildCarGeometries(m)
      list.push(new THREE.Mesh(g.body, paint), new THREE.Mesh(g.glass, carGlass))
    }
    list.push(new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 14), tyre))
    const mo = moped()
    const bi = bicycle()
    list.push(new THREE.Mesh(mo.painted, bikePaint), new THREE.Mesh(mo.dark, bikeDark), new THREE.Mesh(bi.painted, bikePaint), new THREE.Mesh(bi.dark, bikeDark))
    return list
  }, [])
  const scooterMaterials = useScooterMaterials()

  return (
    <>
      <Merged meshes={meshes} castShadow receiveShadow limit={1000}>
        {(...parts: Parts) => {
          const wheel = parts[CAR_MODELS.length * 2]
          const [MopedPaint, MopedDark, BikePaint, BikeDark] = parts.slice(CAR_MODELS.length * 2 + 1)
          return vehicles.map((v) => (
            <VehicleGroup key={v.id} v={v}>
              {v.kind === 'car' && <CarParts v={v} body={parts[v.model * 2]} glass={parts[v.model * 2 + 1]} wheel={wheel} />}
              {v.kind === 'moped' && (
                <>
                  <MopedPaint color={v.color} />
                  <MopedDark />
                </>
              )}
              {v.kind === 'bicycle' && (
                <>
                  <BikePaint color={v.color} />
                  <BikeDark />
                </>
              )}
              {v.kind === 'polo' && <PoloModel />}
              {v.kind === 'scooter' && <ScooterModel m={scooterMaterials} />}
            </VehicleGroup>
          ))
        }}
      </Merged>
      {vehicles.map((v) => (
        <VehicleBody key={v.id} v={v} />
      ))}
    </>
  )
}

function CarParts({ v, body: Body, glass: Glass, wheel: Wheel }: { v: Vehicle; body: Parts[number]; glass: Parts[number]; wheel: Parts[number] }) {
  const m = CAR_MODELS[v.model]
  const z = m.width / 2 - 0.12
  return (
    <>
      <Body color={v.color} />
      <Glass />
      {[
        [m.wheelX, z],
        [m.wheelX, -z],
        [-m.wheelX, z],
        [-m.wheelX, -z],
      ].map(([x, wz], i) => (
        <Wheel key={i} position={[x, m.wheelRadius, wz]} rotation={[Math.PI / 2, 0, 0]} scale={[m.wheelRadius, 0.22, m.wheelRadius]} />
      ))}
    </>
  )
}

/** The vehicle's model where it is parked */
function VehicleGroup({ v, children }: { v: Vehicle; children: ReactNode }) {
  const p = v.pose
  return (
    <group position={[p.x, p.y, p.z]} rotation={[0, p.yaw, frontAxis(v.kind) === 'z' ? p.lean : 0]}>
      {children}
    </group>
  )
}

/** Its collider: a fixed box */
function VehicleBody({ v }: { v: Vehicle }) {
  const p = v.pose
  return (
    <RigidBody type="fixed" colliders={false} position={[p.x, p.y, p.z]} rotation={[0, p.yaw, 0]}>
      <CuboidCollider args={v.half} position={[0, v.half[1], 0]} />
    </RigidBody>
  )
}
