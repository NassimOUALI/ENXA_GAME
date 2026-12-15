import { useFrame } from '@react-three/fiber'
import { CuboidCollider, RigidBody, useRapier, type RapierRigidBody } from '@react-three/rapier'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { playerHit, targets, type Target } from './combat'
import { PLAYER_FEET, prune, RISE, useDeployables, type Deployed } from './deployed'
import { sfx } from './fx'
import { worldPaused } from './pause'

// Draws what the student put down (deployed.ts) and runs it: turrets aim and fire at the
// nearest enemy in sight, scaffolds rise under the student, then sink when their time is up.

const TURRET_RANGE = 14 // m
const TURRET_HEAD = 1.0 // m above the ground: where it shoots from
const SHOCK_CHANCE = 0.15 // electric: a short shock now and then
const ZAP_TIME = 0.08 // s the zap line stays on screen
const SCAFFOLD = 2.4 // m wide and deep
// the zap: 1 m from the barrel along +z, stretched to the enemy
const ZAP_GEO = new THREE.BoxGeometry(0.05, 0.05, 1).translate(0, 0, 0.5)

export function Deployables() {
  const list = useDeployables((s) => s.list)
  useFrame(() => prune(performance.now() / 1000))
  return (
    <>
      {list.map((d) => (d.kind === 'turret' ? <Turret key={d.id} d={d} /> : <Scaffold key={d.id} d={d} />))}
    </>
  )
}

const _from = new THREE.Vector3()
const _to = new THREE.Vector3()

function Turret({ d }: { d: Extract<Deployed, { kind: 'turret' }> }) {
  const { world, rapier } = useRapier()
  const head = useRef<THREE.Group>(null)
  const zap = useRef<THREE.Mesh>(null)
  const st = useRef({ next: 0, zapUntil: 0 })

  useFrame(() => {
    const now = performance.now() / 1000
    if (zap.current) zap.current.visible = now < st.current.zapUntil
    if (worldPaused() || now < st.current.next) return
    _from.set(d.x, d.y + TURRET_HEAD, d.z)
    // The nearest enemy in range that no wall hides
    let best: Target | null = null
    let bestD = TURRET_RANGE
    for (const t of targets) {
      if (t.player) continue
      const dist = t.position.distanceTo(_from)
      if (dist >= bestD) continue
      _to.subVectors(t.position, _from).normalize()
      const flags = rapier.QueryFilterFlags.EXCLUDE_DYNAMIC | rapier.QueryFilterFlags.EXCLUDE_KINEMATIC | rapier.QueryFilterFlags.EXCLUDE_SENSORS
      if (world.castRay(new rapier.Ray(_from, _to), dist - 0.4, true, flags)) continue
      best = t
      bestD = dist
    }
    if (!best) return
    st.current.next = now + d.every
    st.current.zapUntil = now + ZAP_TIME
    best.hit(d.damage, _from, 1.5, false, undefined, Math.random() < SHOCK_CHANCE ? [{ s: 'shock', d: 0.5 }] : undefined)
    sfx('swing')
    // Turn to it and stretch the zap from the barrel to the enemy
    const yaw = Math.atan2(best.position.x - d.x, best.position.z - d.z)
    if (head.current) head.current.rotation.y = yaw
    if (zap.current) {
      zap.current.scale.set(1, 1, bestD)
      zap.current.rotation.set(-Math.asin((best.position.y - _from.y) / bestD), 0, 0)
    }
  })

  return (
    <group position={[d.x, d.y, d.z]}>
      {/* tripod base and the box on top, a green board with a blinking LED */}
      <mesh position={[0, 0.3, 0]} castShadow>
        <cylinderGeometry args={[0.12, 0.35, 0.6, 8]} />
        <meshStandardMaterial color="#3a3f46" metalness={0.6} roughness={0.4} />
      </mesh>
      <group ref={head} position={[0, TURRET_HEAD, 0]}>
        <mesh castShadow>
          <boxGeometry args={[0.5, 0.32, 0.5]} />
          <meshStandardMaterial color="#1f7a4d" roughness={0.6} />
        </mesh>
        <mesh position={[0, 0.02, 0.38]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.05, 0.05, 0.35, 8]} />
          <meshStandardMaterial color="#9aa1a8" metalness={0.8} roughness={0.3} />
        </mesh>
        <mesh position={[0.15, 0.17, 0.1]}>
          <sphereGeometry args={[0.04, 8, 8]} />
          <meshBasicMaterial color="#64d2ff" />
        </mesh>
        {/* the zap: 1 m long along +z, scaled to the distance when it fires */}
        <mesh ref={zap} visible={false} geometry={ZAP_GEO}>
          <meshBasicMaterial color="#9be8ff" />
        </mesh>
      </group>
    </group>
  )
}

function Scaffold({ d }: { d: Extract<Deployed, { kind: 'platform' }> }) {
  const body = useRef<RapierRigidBody>(null)
  // Up at once with the student on top (pushing them up with physics flings them); the last RISE
  // s it sinks back into the ground, gently, and they come down with it
  useEffect(() => {
    playerHit.lift = new THREE.Vector3(d.x, d.y + d.height + PLAYER_FEET + 0.05, d.z)
  }, [d])
  useFrame(() => {
    const rb = body.current
    if (!rb) return
    const down = Math.min(1, Math.max(0, (d.until - performance.now() / 1000) / RISE))
    rb.setNextKinematicTranslation({ x: d.x, y: d.y - d.height * (1 - down), z: d.z })
  })
  const h = d.height
  return (
    <RigidBody ref={body} type="kinematicPosition" colliders={false} position={[d.x, d.y, d.z]}>
      <CuboidCollider args={[SCAFFOLD / 2, h / 2, SCAFFOLD / 2]} position={[0, h / 2, 0]} />
      {/* planks on top, four poles and a cross brace on each side */}
      <mesh position={[0, h - 0.05, 0]} castShadow receiveShadow>
        <boxGeometry args={[SCAFFOLD, 0.1, SCAFFOLD]} />
        <meshStandardMaterial color="#b8894f" roughness={0.9} />
      </mesh>
      {[-1, 1].flatMap((sx) =>
        [-1, 1].map((sz) => (
          <mesh key={`${sx}${sz}`} position={[(sx * SCAFFOLD) / 2 - sx * 0.05, h / 2, (sz * SCAFFOLD) / 2 - sz * 0.05]} castShadow>
            <cylinderGeometry args={[0.04, 0.04, h, 6]} />
            <meshStandardMaterial color="#c9ced4" metalness={0.7} roughness={0.35} />
          </mesh>
        )),
      )}
      {[0, Math.PI / 2, Math.PI, -Math.PI / 2].map((a) => (
        <mesh key={a} position={[Math.sin(a) * (SCAFFOLD / 2 - 0.05), h / 2, Math.cos(a) * (SCAFFOLD / 2 - 0.05)]} rotation={[0, a, Math.atan2(h, SCAFFOLD)]}>
          <cylinderGeometry args={[0.025, 0.025, Math.hypot(h, SCAFFOLD), 6]} />
          <meshStandardMaterial color="#c9ced4" metalness={0.7} roughness={0.35} />
        </mesh>
      ))}
    </RigidBody>
  )
}
