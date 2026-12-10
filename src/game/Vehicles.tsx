import { Html, Merged } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { CuboidCollider, RigidBody, type RapierRigidBody } from '@react-three/rapier'
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as THREE from 'three'
import { bicycle, moped } from './Bikes'
import { Character } from './character/Character'
import { REMOTE_LOOKS, type CharacterAction, type CharacterId } from './character/characters'
import { useComputer } from './computer'
import { PromptBubble } from './Interact'
import { useMenu } from './menu'
import { useNet } from './net'
import { buildCarGeometries, CAR_MODELS } from './Parking'
import { playerPosition } from './Player'
import { PoloModel } from './Polo'
import { ride } from './riding'
import { ScooterModel, useScooterMaterials } from './Scooter'
import { useTravel } from './travel'
import { useUi } from './ui'
import { applyPose, nearestFree, SPECS, syncRemoteVehicles, useDrivers, vehicles, type Vehicle } from './fleet'

// Draws every vehicle where its pose says (cars and bikes stay instanced: a few draw calls for all
// of them), gives each one a collider, seats the riders, and shows "E · Conduire" next to a free one.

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

  useFrame((_, dt) => syncRemoteVehicles(Math.min(dt, 0.1), useTravel.getState().map === 'campus'))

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
      <VehiclePrompt />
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

/** The vehicle's model, moved by applyPose (not by React), with its rider when someone is on it */
const VehicleGroup = memo(function VehicleGroup({ v, children }: { v: Vehicle; children: ReactNode }) {
  const ref = useRef<THREE.Group>(null)
  useLayoutEffect(() => {
    const g = ref.current
    v.group = g
    applyPose(v)
    return () => {
      if (v.group === g) v.group = null
    }
  }, [v])
  const who = useDrivers((s) => s[v.id] ?? null)
  return (
    <group ref={ref}>
      {children}
      {who && SPECS[v.kind].rider !== 'hidden' && <Rider v={v} who={who} />}
    </group>
  )
})

/** The student on the seat, sitting or pedalling */
function Rider({ v, who }: { v: Vehicle; who: string }) {
  const look = useNet((s) => s.players[who]?.look ?? 0)
  const id: CharacterId = who === 'me' ? 'student-male' : REMOTE_LOOKS[look % REMOTE_LOOKS.length]
  const action = useRef<CharacterAction>('ride')
  const s = SPECS[v.kind]
  useFrame(() => {
    action.current = s.rider === 'pedal' && v.speed > 0.6 ? 'pedal' : 'ride'
  })
  return (
    <group position={[0, s.seat[1], s.seat[0]]}>
      <Character id={id} action={action} />
    </group>
  )
}

/** Its collider: a box on a kinematic body (moved by applyPose; still while parked) */
const VehicleBody = memo(function VehicleBody({ v }: { v: Vehicle }) {
  const ref = useRef<RapierRigidBody>(null)
  useEffect(() => {
    const b = ref.current
    v.body = b
    return () => {
      if (v.body === b) v.body = null
    }
  }, [v])
  const p = v.pose
  return (
    <RigidBody ref={ref} type="kinematicPosition" colliders={false} position={[p.x, p.y, p.z]} rotation={[0, p.yaw, 0]}>
      <CuboidCollider args={v.half} position={[0, v.half[1], 0]} />
    </RigidBody>
  )
})

/** "E · Conduire" over the free vehicle the student stands next to; E gets on (or off) */
function VehiclePrompt() {
  const [near, setNear] = useState<Vehicle | null>(null)
  const nearRef = useRef<Vehicle | null>(null)
  const panel = useUi((s) => s.panel)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyE' || e.repeat || useUi.getState().panel || useMenu.getState().open || useComputer.getState().active) return
      if (ride.v) ride.request = 'dismount'
      else if (nearRef.current) {
        ride.request = 'mount'
        ride.target = nearRef.current
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useFrame(() => {
    const free = !ride.v && useTravel.getState().phase === 'idle' ? nearestFree(playerPosition) : null
    if (free !== nearRef.current) {
      nearRef.current = free
      setNear(free)
    }
  })

  if (!near || panel) return null
  return (
    <Html position={[near.pose.x, near.pose.y + near.half[1] * 2 + 0.6, near.pose.z]} center zIndexRange={[10, 0]}>
      <PromptBubble label={SPECS[near.kind].label} />
    </Html>
  )
}
