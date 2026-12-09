import { useKeyboardControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { CapsuleCollider, RigidBody, useRapier, type RapierRigidBody } from '@react-three/rapier'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { PLAYER, PLAYER_SPAWN, START_YAW, TOP_VIEW } from './constants'
import type { Control } from './controls'

/** Shared, mutable player position (read by the sun, later by the minimap and enemies). Not React state on purpose. */
export const playerPosition = new THREE.Vector3(...PLAYER_SPAWN)

const CAMERA = { minDistance: 3, maxDistance: 12, minPitch: 0.05, maxPitch: 1.2, sensitivity: 0.0025 }
const walkSpeed = PLAYER.walkSpeed * (import.meta.env.DEV ? 2 : 1)
const _move = new THREE.Vector3()

export function Player() {
  const body = useRef<RapierRigidBody>(null)
  const visual = useRef<THREE.Group>(null)
  const orbit = useRef({ yaw: START_YAW, pitch: 0.35, distance: 6 })
  const cameraFollow = useRef({
    anchor: new THREE.Vector3(PLAYER_SPAWN[0], PLAYER_SPAWN[1] + 0.8, PLAYER_SPAWN[2]),
    target: new THREE.Vector3(),
    offset: new THREE.Vector3(),
    desiredOffset: new THREE.Vector3(),
    initialized: false,
  })
  const [, getKeys] = useKeyboardControls<Control>()
  const { camera, gl } = useThree()
  const { rapier, world } = useRapier()

  // Mouse look: click the canvas to lock the pointer, Esc to release. Wheel = zoom.
  useEffect(() => {
    const canvas = gl.domElement
    const lock = () => canvas.requestPointerLock()
    const onMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return
      const o = orbit.current
      o.yaw -= e.movementX * CAMERA.sensitivity
      o.pitch = THREE.MathUtils.clamp(o.pitch + e.movementY * CAMERA.sensitivity, CAMERA.minPitch, CAMERA.maxPitch)
    }
    const onWheel = (e: WheelEvent) => {
      const o = orbit.current
      o.distance = THREE.MathUtils.clamp(o.distance + e.deltaY * 0.01, CAMERA.minDistance, CAMERA.maxDistance)
    }
    canvas.addEventListener('click', lock)
    document.addEventListener('mousemove', onMove)
    canvas.addEventListener('wheel', onWheel, { passive: true })
    return () => {
      canvas.removeEventListener('click', lock)
      document.removeEventListener('mousemove', onMove)
      canvas.removeEventListener('wheel', onWheel)
    }
  }, [gl])

  useFrame((_, dt) => {
    const rb = body.current
    if (!rb) return
    const { forward, back, left, right, sprint, jump } = getKeys()
    const { yaw, pitch, distance } = orbit.current

    // Movement relative to the camera direction
    const fwd = Number(forward) - Number(back)
    const side = Number(right) - Number(left)
    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    _move.set(-sin * fwd + cos * side, 0, -cos * fwd - sin * side)
    if (_move.lengthSq() > 0) _move.normalize().multiplyScalar(walkSpeed * (sprint ? PLAYER.sprintMultiplier : 1))

    const vel = rb.linvel()
    let vy = vel.y
    if (jump && isGrounded(rb)) vy = PLAYER.jumpVelocity
    rb.setLinvel({ x: _move.x, y: vy, z: _move.z }, true)

    // Fell off the world: respawn
    const p = rb.translation()
    const respawning = p.y < -20
    if (respawning) {
      rb.setTranslation({ x: PLAYER_SPAWN[0], y: PLAYER_SPAWN[1], z: PLAYER_SPAWN[2] }, true)
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
    }
    playerPosition.set(p.x, p.y, p.z)

    // Face the movement direction
    if (visual.current && _move.lengthSq() > 0) {
      const targetAngle = Math.atan2(_move.x, _move.z)
      const q = new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, targetAngle)
      visual.current.quaternion.slerp(q, 1 - Math.exp(-15 * dt))
    }

    if (TOP_VIEW) {
      camera.position.set(0, 330, 0.01)
      camera.lookAt(0, 0, 0)
      return
    }

    // Follow the interpolated render pose, not the discrete physics position.
    // Position and aim share one smoothed anchor so small steps don't jerk the view.
    const follow = cameraFollow.current
    if (respawning) {
      follow.target.set(...PLAYER_SPAWN)
    } else {
      visual.current?.getWorldPosition(follow.target)
    }
    follow.target.y += 0.8
    follow.desiredOffset.set(
      sin * Math.cos(pitch) * distance,
      Math.sin(pitch) * distance,
      cos * Math.cos(pitch) * distance,
    )
    if (!follow.initialized || respawning) {
      follow.anchor.copy(follow.target)
      follow.offset.copy(follow.desiredOffset)
      follow.initialized = true
    } else {
      const smoothing = 1 - Math.exp(-20 * dt)
      follow.anchor.lerp(follow.target, smoothing)
      follow.offset.lerp(follow.desiredOffset, smoothing)
    }
    camera.position.copy(follow.anchor).add(follow.offset)
    camera.lookAt(follow.anchor)
  })

  // Ray straight down from the capsule bottom
  function isGrounded(rb: RapierRigidBody) {
    const p = rb.translation()
    const footY = p.y - PLAYER.halfHeight - PLAYER.radius
    const ray = new rapier.Ray({ x: p.x, y: footY + 0.05, z: p.z }, { x: 0, y: -1, z: 0 })
    const hit = world.castRay(ray, 0.15, true, undefined, undefined, undefined, rb)
    return hit !== null
  }

  return (
    <RigidBody ref={body} position={PLAYER_SPAWN} colliders={false} enabledRotations={[false, false, false]} friction={0} canSleep={false}>
      <CapsuleCollider args={[PLAYER.halfHeight, PLAYER.radius]} />
      {/* Placeholder body until the real character model arrives */}
      <group ref={visual}>
        <mesh castShadow>
          <capsuleGeometry args={[PLAYER.radius, PLAYER.halfHeight * 2, 8, 16]} />
          <meshStandardMaterial color="#2f6fdf" />
        </mesh>
        <mesh position={[0, 0.45, PLAYER.radius]} castShadow>
          <boxGeometry args={[0.25, 0.12, 0.15]} />
          <meshStandardMaterial color="#ffd23f" />
        </mesh>
      </group>
    </RigidBody>
  )
}
