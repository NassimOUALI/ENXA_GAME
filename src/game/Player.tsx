import { useComputer } from './computer'
import { useKeyboardControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { CapsuleCollider, RigidBody, useRapier, type RapierRigidBody } from '@react-three/rapier'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { PLAYER, PLAYER_SPAWN, START_YAW, TOP_VIEW } from './constants'
import type { Control } from './controls'
import { Character } from './character/Character'
import type { CharacterAction } from './character/characters'
import { strike, useCombat } from './combat'
import { stat, statRatio, usePlayer } from './stats'
import { TOUCH_RUN_AT, touchInput } from './touch'
import { useUi } from './ui'
import { useTravel } from './travel'

/** Shared, mutable player position (read by the sun, later by the minimap and enemies). Not React state on purpose. */
export const playerPosition = new THREE.Vector3(...PLAYER_SPAWN)
if (import.meta.env.DEV) (window as unknown as { __player: THREE.Vector3 }).__player = playerPosition

const CAMERA = { minDistance: 2.5, maxDistance: 4.5, minPitch: 0.05, maxPitch: 1.2, sensitivity: 0.0025 }
const walkSpeed = PLAYER.walkSpeed * (import.meta.env.DEV ? 2 : 1)
const _move = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _q = new THREE.Quaternion()
/** Camera stays this far in front of anything between it and the player */
const CAMERA_CLEARANCE = 0.25
const SETTLE_FRAMES = 10
const PUNCH_TIME = 0.85 // s, length of the punch animation; no walking meanwhile
const PUNCH_IMPACT = 0.3 // s into the punch when the fist lands

/**
 * Lets other systems take over the player for a scripted moment: slide them to a spot (gravity
 * off), turn them to face a direction, and freeze their input until a time (performance.now() / 1000).
 */
export const playerScript = {
  pull: null as null | { to: THREE.Vector3; face: number; duration: number },
  frozenUntil: 0,
}
const _pullFrom = new THREE.Vector3()

export function Player() {
  const body = useRef<RapierRigidBody>(null)
  const visual = useRef<THREE.Group>(null)
  const action = useRef<CharacterAction>('idle')
  const punch = useRef({ until: 0, requested: false, landed: true })
  const pull = useRef({ t: 0, active: false })
  const pcLook = useRef({ active: false, look: new THREE.Vector3() })
  const orbit = useRef({ yaw: START_YAW, pitch: 0.3, distance: 3.5 })
  const cameraFollow = useRef({
    anchor: new THREE.Vector3(PLAYER_SPAWN[0], PLAYER_SPAWN[1] + 0.8, PLAYER_SPAWN[2]),
    target: new THREE.Vector3(),
    offset: new THREE.Vector3(),
    desiredOffset: new THREE.Vector3(),
    initialized: false,
  })
  // Map travel: last arrival handled, and the "wait until there is ground under the player" state
  // Starts settling: the first load waits for the campus ground like any arrival
  const arrival = useRef({ id: 0, settling: true, grounded: 0 })
  const [, getKeys] = useKeyboardControls<Control>()
  const { camera, gl } = useThree()
  const { rapier, world } = useRapier()
  if (import.meta.env.DEV) (window as unknown as { __physics: unknown }).__physics = { rapier, world }

  // Mouse look: click the canvas to lock the pointer, Esc to release. Wheel = zoom.
  useEffect(() => {
    const canvas = gl.domElement
    const lock = () => {
      if (!useComputer.getState().active && !useUi.getState().panel) canvas.requestPointerLock()
    }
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
    // Left click while the mouse is captured: punch
    const onDown = (e: MouseEvent) => {
      if (document.pointerLockElement === canvas && e.button === 0) punch.current.requested = true
    }
    canvas.addEventListener('click', lock)
    canvas.addEventListener('mousedown', onDown)
    document.addEventListener('mousemove', onMove)
    canvas.addEventListener('wheel', onWheel, { passive: true })
    return () => {
      canvas.removeEventListener('click', lock)
      canvas.removeEventListener('mousedown', onDown)
      document.removeEventListener('mousemove', onMove)
      canvas.removeEventListener('wheel', onWheel)
    }
  }, [gl])

  useFrame((_, dt) => {
    const rb = body.current
    if (!rb) return
    const travel = useTravel.getState()

    // Arrived on a new map: teleport, freeze, then wait for solid ground before revealing the scene
    const a = arrival.current
    if (travel.arrival && travel.arrival.id !== a.id) {
      const to = travel.arrival
      a.id = to.id
      a.settling = true
      a.grounded = 0
      rb.setTranslation({ x: to.position[0], y: to.position[1], z: to.position[2] }, true)
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
      rb.setGravityScale(0, true)
      orbit.current.yaw = to.yaw
      cameraFollow.current.initialized = false
      visual.current?.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan2(-Math.sin(to.yaw), -Math.cos(to.yaw)))
    }
    if (a.settling) {
      rb.setGravityScale(0, true)
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
      const p = rb.translation()
      const hit = world.castRay(new rapier.Ray({ x: p.x, y: p.y, z: p.z }, { x: 0, y: -1, z: 0 }), 6, true, undefined, undefined, undefined, rb)
      a.grounded = hit ? a.grounded + 1 : 0
      if (hit && a.grounded >= SETTLE_FRAMES) {
        const groundY = p.y - hit.timeOfImpact
        rb.setTranslation({ x: p.x, y: groundY + PLAYER.halfHeight + PLAYER.radius + 0.02, z: p.z }, true)
        rb.setGravityScale(1, true)
        a.settling = false
        travel.arrived()
      }
    }

    // Scripted pull: slide to the spot with gravity off, then hand control back
    const now = performance.now() / 1000
    const sp = playerScript.pull
    if (sp) {
      const pr = pull.current
      if (!pr.active) {
        const t = rb.translation()
        _pullFrom.set(t.x, t.y, t.z)
        pr.t = 0
        pr.active = true
        rb.setGravityScale(0, true)
        visual.current?.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, sp.face)
      }
      pr.t = Math.min(1, pr.t + dt / sp.duration)
      const e = 1 - (1 - pr.t) ** 3
      rb.setTranslation({ x: THREE.MathUtils.lerp(_pullFrom.x, sp.to.x, e), y: THREE.MathUtils.lerp(_pullFrom.y, sp.to.y, e), z: THREE.MathUtils.lerp(_pullFrom.z, sp.to.z, e) }, true)
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
      if (pr.t >= 1) {
        rb.setGravityScale(1, true)
        pr.active = false
        playerScript.pull = null
      }
    }

    // No walking while the screen fades or loads, or during a scripted moment
    const keys = getKeys()
    // Phone: camera drag since the last frame
    if (touchInput.lookX || touchInput.lookY) {
      const o = orbit.current
      o.yaw -= touchInput.lookX * CAMERA.sensitivity * 1.6
      o.pitch = THREE.MathUtils.clamp(o.pitch + touchInput.lookY * CAMERA.sensitivity * 1.6, CAMERA.minPitch, CAMERA.maxPitch)
      touchInput.lookX = touchInput.lookY = 0
    }
    if (touchInput.punch) {
      punch.current.requested = true
      touchInput.punch = false
    }
    const stick = Math.min(1, Math.hypot(touchInput.moveX, touchInput.moveY))
    const pc = useComputer.getState()
    const panel = useUi.getState().panel
    const frozen = travel.phase !== 'idle' || a.settling || !!playerScript.pull || now < playerScript.frozenUntil || pc.active || !!panel
    const { forward, back, left, right, sprint, jump } = frozen
      ? { forward: false, back: false, left: false, right: false, sprint: false, jump: false }
      : { ...keys, sprint: (keys.sprint || stick >= TOUCH_RUN_AT) && usePlayer.getState().energy > 1, jump: keys.jump || touchInput.jump }
    const { yaw, pitch, distance } = orbit.current

    // Movement relative to the camera direction
    // Keyboard, or the phone joystick (analog: a light push walks slowly)
    const useStick = stick > 0.15 && !frozen
    const fwd = useStick ? touchInput.moveY / stick : Number(forward) - Number(back)
    const side = useStick ? touchInput.moveX / stick : Number(right) - Number(left)
    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    _move.set(-sin * fwd + cos * side, 0, -cos * fwd - sin * side)
    if (_move.lengthSq() > 0) _move.normalize().multiplyScalar(walkSpeed * statRatio('speed') * (sprint ? PLAYER.sprintMultiplier : useStick ? Math.max(0.4, stick) : 1))
    // Energy drains while running, refills otherwise; food and drink effects tick here
    usePlayer.getState().tick(Math.min(dt, 0.1), sprint && _move.lengthSq() > 0)
    // Punch: one at a time, standing still while it plays
    const pu = punch.current
    if (pu.requested && !frozen && now >= pu.until) {
      pu.until = now + PUNCH_TIME
      pu.landed = false
    }
    pu.requested = false
    const punching = now < pu.until
    if (punching && !pu.landed && now >= pu.until - PUNCH_TIME + PUNCH_IMPACT && visual.current) {
      pu.landed = true
      const t = rb.translation()
      strike(_dir.set(t.x, t.y, t.z), new THREE.Vector3(0, 0, 1).applyQuaternion(visual.current.quaternion), Math.round(stat('attack')))
    }
    if (punching) _move.set(0, 0, 0)

    const vel = rb.linvel()
    let vy = vel.y
    const grounded = isGrounded(rb)
    if (jump && grounded && !punching) vy = PLAYER.jumpVelocity
    action.current = punching ? 'punch' : !grounded && !a.settling && !sp ? 'jump' : _move.lengthSq() === 0 ? 'idle' : sprint ? 'run' : 'walk'
    if (!sp) rb.setLinvel({ x: _move.x, y: vy, z: _move.z }, true)

    // Fell off the world, or knocked out: back to the spawn point with full health
    const p = rb.translation()
    const knockedOut = useCombat.getState().hp <= 0
    if (knockedOut) useCombat.getState().reset()
    const respawning = p.y < -20 || knockedOut
    const spawn = travel.arrival?.position ?? PLAYER_SPAWN
    if (respawning) {
      rb.setTranslation({ x: spawn[0], y: spawn[1], z: spawn[2] }, true)
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
    }
    playerPosition.set(p.x, p.y, p.z)

    // Face the movement direction
    if (visual.current && _move.lengthSq() > 0) {
      const targetAngle = Math.atan2(_move.x, _move.z)
      _q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, targetAngle)
      visual.current.quaternion.slerp(_q, 1 - Math.exp(-15 * dt))
    }

    if (TOP_VIEW) {
      camera.position.set(0, 330, 0.01)
      camera.lookAt(0, 0, 0)
      return
    }

    // Sitting at a computer: glide onto its screen, then hold still
    const follow0 = cameraFollow.current
    if (pc.view) {
      if (!pcLook.current.active) {
        pcLook.current.active = true
        pcLook.current.look.copy(follow0.anchor)
      }
      const k = 1 - Math.exp(-6 * dt)
      camera.position.lerp(pc.view.pos, k)
      if (camera.position.distanceTo(pc.view.pos) < 0.015) camera.position.copy(pc.view.pos)
      pcLook.current.look.lerp(pc.view.target, k)
      camera.lookAt(pcLook.current.look)
      return
    }
    pcLook.current.active = false

    // Follow the interpolated render pose, not the discrete physics position.
    // Position and aim share one smoothed anchor so small steps don't jerk the view.
    const follow = cameraFollow.current
    if (respawning) {
      follow.target.set(...spawn)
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
    // Keep the camera in front of walls and columns between it and the player
    const length = follow.offset.length()
    _dir.copy(follow.offset).divideScalar(length || 1)
    const block = world.castRay(
      new rapier.Ray({ x: follow.anchor.x, y: follow.anchor.y, z: follow.anchor.z }, { x: _dir.x, y: _dir.y, z: _dir.z }),
      length,
      true,
      undefined,
      undefined,
      undefined,
      rb,
    )
    const reach = block ? Math.max(0.8, block.timeOfImpact - CAMERA_CLEARANCE) : length
    camera.position.copy(follow.anchor).addScaledVector(_dir, reach)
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
      <group ref={visual}>
        <group position-y={-(PLAYER.halfHeight + PLAYER.radius)}>
          <Character id="student-male" action={action} />
        </group>
      </group>
    </RigidBody>
  )
}
