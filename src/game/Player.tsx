import { useComputer } from './computer'
import { useKeyboardControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { CapsuleCollider, RigidBody, useRapier, type RapierCollider, type RapierRigidBody } from '@react-three/rapier'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { PLAYER, PLAYER_SPAWN, START_YAW, TOP_VIEW } from './constants'
import type { Control } from './controls'
import { Character } from './character/Character'
import type { CharacterAction } from './character/characters'
import { playerHit, strike, targetOnRay, useCombat } from './combat'
import { fx, isFrozen, sfx } from './fx'
import { canSprint, itemOf, spendEnergy, stat, statRatio, usePlayer } from './stats'
import { attackStyle, weaponModel, type AttackStyle } from './character/weapons'
import { TOUCH_RUN_AT, touchInput } from './touch'
import { useUi } from './ui'
import { useTravel } from './travel'
import { useMenu } from './menu'
import { isPvp, online, send } from './net'
import { knockedOut as pvpKnockedOut, shielded } from './pvp'
import { ride } from './riding'
import { driveMine, endRide, forwardOf, RIDE_CENTER, riderYaw, SPECS, startRide } from './fleet'

/** Shared, mutable player position (read by the sun, later by the minimap and enemies). Not React state on purpose. */
export const playerPosition = new THREE.Vector3(...PLAYER_SPAWN)
if (import.meta.env.DEV) (window as unknown as { __player: THREE.Vector3 }).__player = playerPosition

const CAMERA = { minDistance: 2.5, maxDistance: 4.5, minPitch: 0.05, maxPitch: 1.2, sensitivity: 0.0025 }
const walkSpeed = PLAYER.walkSpeed * (import.meta.env.DEV ? 2 : 1)
const _move = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _to2 = new THREE.Vector3()
const _ray = new THREE.Vector3()
const _camT = new THREE.Vector3()
/** Camera stays this far in front of anything between it and the player */
/** The camera is a small ball: it stops this far from walls instead of poking its lens through them */
const CAMERA_RADIUS = 0.22
/** How fast the camera moves back out once nothing is in the way any more (it moves in at once) */
const CAMERA_RETURN = 4
const _camDir = new THREE.Vector3()
const _flat = new THREE.Vector3()
/** m the camera sits to the right of the student (over the shoulder) */
const SHOULDER = 0.65
const SETTLE_FRAMES = 10
/**
 * Clicking again during an attack chains the next one; the third is a heavy finisher. Waiting
 * longer than CHAIN_WINDOW after an attack starts over. Each weapon style has its own combo.
 * time: length (no walking meanwhile); impact: when the blow lands; mult: damage x attack;
 * arc: how wide it hits (0: the front half, -1: all around for the spin).
 */
type Move = { action: CharacterAction; time: number; impact: number; mult: number; knock: number; reach: number; energy: number; heavy?: boolean; arc?: number }
const COMBOS: Record<AttackStyle, Move[]> = {
  fists: [
    { action: 'jab', time: 0.38, impact: 0.12, mult: 0.8, knock: 3, reach: 2.3, energy: 4 },
    { action: 'punch', time: 0.45, impact: 0.16, mult: 1, knock: 4, reach: 2.3, energy: 5 },
    { action: 'hook', time: 0.75, impact: 0.3, mult: 1.8, knock: 11, reach: 2.6, energy: 10, heavy: true },
  ],
  swing: [
    { action: 'swing', time: 0.46, impact: 0.2, mult: 1, knock: 4.5, reach: 2.3, energy: 5 },
    { action: 'backswing', time: 0.46, impact: 0.2, mult: 1, knock: 4.5, reach: 2.3, energy: 5 },
    { action: 'chop', time: 0.72, impact: 0.36, mult: 1.8, knock: 10, reach: 2.5, energy: 10, heavy: true },
  ],
  slam: [
    { action: 'slam', time: 0.8, impact: 0.42, mult: 1.3, knock: 7, reach: 2.4, energy: 9 },
    { action: 'slam', time: 0.8, impact: 0.42, mult: 1.3, knock: 7, reach: 2.4, energy: 9 },
    { action: 'bigslam', time: 1, impact: 0.5, mult: 2.2, knock: 13, reach: 2.7, energy: 14, heavy: true, arc: -0.3 },
  ],
  thrust: [
    { action: 'thrust', time: 0.36, impact: 0.16, mult: 0.9, knock: 3, reach: 2.8, energy: 4 },
    { action: 'thrust', time: 0.36, impact: 0.16, mult: 0.9, knock: 3, reach: 2.8, energy: 4 },
    { action: 'lunge', time: 0.66, impact: 0.36, mult: 1.7, knock: 9, reach: 3.4, energy: 9, heavy: true, arc: 0.5 },
  ],
  whip: [
    { action: 'whip', time: 0.5, impact: 0.25, mult: 1, knock: 5, reach: 3, energy: 6 },
    { action: 'whip', time: 0.5, impact: 0.25, mult: 1, knock: 5, reach: 3, energy: 6 },
    { action: 'spin', time: 0.75, impact: 0.42, mult: 1.6, knock: 9, reach: 3, energy: 11, heavy: true, arc: -1.01 },
  ],
}
let tiredToastAt = -Infinity
const CHAIN_WINDOW = 0.35 // s after a punch ends during which a click continues the combo
const BUFFER = 0.4 // s a click is remembered while the current punch plays
const AIM_RANGE = 4.5 // m: a punch turns toward an enemy this close, and steps in

/** The held weapon's stats: slow heavy weapons stretch the punches, fast ones shorten them */
function weaponStats() {
  return itemOf(usePlayer.getState().equipped.weapon)?.stats
}
function weaponTiming() {
  const speed = weaponStats()?.attack_speed
  return typeof speed === 'number' && speed > 0 ? THREE.MathUtils.clamp(1 / Math.sqrt(speed), 0.65, 1.35) : 1
}
/** Extra reach a long weapon gives (range in the items file, m) */
function weaponReach() {
  const range = weaponStats()?.range
  return typeof range === 'number' ? THREE.MathUtils.clamp((range - 1.2) * 0.6, 0, 1) : 0
}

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
  const capsule = useRef<RapierCollider>(null)
  const visual = useRef<THREE.Group>(null)
  const action = useRef<CharacterAction>('idle')
  // The equipped weapon, in his right hand
  const weaponId = usePlayer((s) => s.equipped.weapon)
  const held = useMemo(() => (weaponId ? weaponModel(weaponId) : null), [weaponId])
  const punch = useRef({ until: 0, start: 0, step: -1, requested: false, queuedAt: -Infinity, landed: true, lunge: 0, aim: new THREE.Vector3(), combo: COMBOS.fists })
  const actionSpeed = useRef(1)
  if (import.meta.env.DEV) (window as unknown as { __punch: unknown }).__punch = punch.current
  const actionId = useRef(0)
  const sent = useRef(0)
  const pull = useRef({ t: 0, active: false })
  const pcLook = useRef({ active: false, look: new THREE.Vector3() })
  // lookedAt: when the player last turned the camera (riding swings it back behind the vehicle after a moment)
  const orbit = useRef({ yaw: START_YAW, pitch: 0.3, distance: 3.5, lookedAt: 0 })
  const cameraFollow = useRef({
    anchor: new THREE.Vector3(PLAYER_SPAWN[0], PLAYER_SPAWN[1] + 0.8, PLAYER_SPAWN[2]),
    target: new THREE.Vector3(),
    offset: new THREE.Vector3(),
    desiredOffset: new THREE.Vector3(),
    initialized: false,
    /** how far out the camera is right now (pulled in by walls and roofs) */
    reach: 3.5,
  })
  // Map travel: last arrival handled, and the "wait until there is ground under the player" state
  // Starts settling: the first load waits for the campus ground like any arrival
  const arrival = useRef({ id: 0, settling: true, grounded: 0 })
  const [, getKeys] = useKeyboardControls<Control>()
  const { camera, gl } = useThree()
  // Dev only: the camera, for test scripts (window.__camera)
  if (import.meta.env.DEV) (window as unknown as { __camera: THREE.Camera }).__camera = camera
  const { rapier, world } = useRapier()
  const cameraBall = useMemo(() => new rapier.Ball(CAMERA_RADIUS), [rapier])
  if (import.meta.env.DEV) (window as unknown as { __physics: unknown }).__physics = { rapier, world }

  // Mouse look: click the canvas to lock the pointer, Esc to release. Wheel = zoom.
  useEffect(() => {
    const canvas = gl.domElement
    const lock = () => {
      if (!useComputer.getState().active && !useUi.getState().panel && !useMenu.getState().open) canvas.requestPointerLock()
    }
    const onMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return
      const o = orbit.current
      o.yaw -= e.movementX * CAMERA.sensitivity
      o.pitch = THREE.MathUtils.clamp(o.pitch + e.movementY * CAMERA.sensitivity, CAMERA.minPitch, CAMERA.maxPitch)
      o.lookedAt = performance.now() / 1000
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
      o.lookedAt = now
    }
    if (touchInput.punch) {
      punch.current.requested = true
      touchInput.punch = false
    }
    const stick = Math.min(1, Math.hypot(touchInput.moveX, touchInput.moveY))
    const pc = useComputer.getState()
    const panel = useUi.getState().panel
    const frozen = travel.phase !== 'idle' || a.settling || !!playerScript.pull || now < playerScript.frozenUntil || pc.active || !!panel || useMenu.getState().open
    const { forward, back, left, right, sprint, jump } = frozen
      ? { forward: false, back: false, left: false, right: false, sprint: false, jump: false }
      : { ...keys, sprint: (keys.sprint || stick >= TOUCH_RUN_AT) && canSprint(), jump: keys.jump || touchInput.jump }
    const { yaw, distance } = orbit.current

    // Movement relative to the camera direction
    // Keyboard, or the phone joystick (analog: a light push walks slowly)
    const useStick = stick > 0.15 && !frozen
    const fwd = useStick ? touchInput.moveY / stick : Number(forward) - Number(back)
    const side = useStick ? touchInput.moveX / stick : Number(right) - Number(left)

    // ---- Vehicles: getting on and off (E), then driving instead of walking ----
    if (ride.request) {
      const req = ride.request
      const target = ride.target
      ride.request = null
      ride.target = null
      if (req === 'mount' && !ride.v && target && !target.driver && !frozen && travel.map === 'campus') {
        startRide(target)
        capsule.current?.setEnabled(false)
        rb.setGravityScale(0, true)
      } else if (req === 'dismount' && ride.v) leaveVehicle(rb)
    }
    // Off it when leaving the campus or knocked out (the respawn below then works as on foot)
    if (ride.v && (travel.map !== 'campus' || travel.phase !== 'idle' || useCombat.getState().hp <= 0)) leaveVehicle(rb)
    if (ride.v) {
      drive(rb, dt, now, fwd, side, !!jump, travel.map)
      return
    }

    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    _move.set(-sin * fwd + cos * side, 0, -cos * fwd - sin * side)
    if (_move.lengthSq() > 0) _move.normalize().multiplyScalar(walkSpeed * statRatio('speed') * (sprint ? PLAYER.sprintMultiplier : useStick ? Math.max(0.4, stick) : 1))
    // Energy drains while running, refills otherwise; food and drink effects tick here
    usePlayer.getState().tick(Math.min(dt, 0.1), sprint && _move.lengthSq() > 0)
    // Punches: a click is remembered for a moment, so clicking during a punch chains the next one
    const pu = punch.current
    if (pu.requested) pu.queuedAt = now
    pu.requested = false
    const hitStopped = isFrozen()
    if (now - pu.queuedAt < BUFFER && !frozen && !hitStopped && now >= pu.until && visual.current) {
      pu.queuedAt = -Infinity
      // The combo of the weapon in hand (picked when a combo starts, kept until it ends)
      const chain = now - pu.until < CHAIN_WINDOW && pu.step < pu.combo.length - 1
      const combo = chain ? pu.combo : COMBOS[attackStyle(usePlayer.getState().equipped.weapon)]
      const step = chain ? pu.step + 1 : 0
      const move = combo[step]
      // Every punch costs energy (heavier weapons cost more); too tired: no punch
      if (!spendEnergy(Math.round(move.energy * weaponTiming()))) {
        if (now - tiredToastAt > 2) {
          tiredToastAt = now
          usePlayer.getState().toast('Trop fatigué pour frapper', 'var(--yellow)')
        }
      } else {
        pu.combo = combo
        pu.step = step
        pu.start = now
        actionId.current++ // restarts the pose even when it's the same move again
        pu.until = now + move.time * weaponTiming()
        pu.landed = false
        // Aim at exactly what is under the crosshair: the enemy it is on, else a point 6 m
        // past the student along the camera ray (the camera is off to the side, over the shoulder)
        const t = rb.translation()
        _dir.set(t.x, t.y, t.z)
        camera.getWorldDirection(_ray)
        const toPlayer = _to2.subVectors(_dir, camera.position).dot(_ray)
        // Only an enemy close to the crosshair on screen (~12 degrees) and in front of the student
        const foe = targetOnRay(camera.position, _ray, toPlayer + 0.2, toPlayer + AIM_RANGE)
        if (foe) _to2.copy(foe.position)
        else _to2.copy(camera.position).addScaledVector(_ray, toPlayer + 6)
        pu.aim.subVectors(_to2, _dir).setY(0)
        const d = pu.aim.length()
        pu.aim.divideScalar(d || 1)
        if (d < 0.01) pu.aim.set(-Math.sin(yaw), 0, -Math.cos(yaw))
        // Enemy under the crosshair: step in to arm's length during the wind-up, no further
        pu.lunge = foe ? Math.max(0, Math.min(10, (d - 1.1) / move.impact)) : 0
        visual.current.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan2(pu.aim.x, pu.aim.z))
      }
    }
    const punching = now < pu.until
    const move = pu.combo[Math.max(0, pu.step)]
    const timing = weaponTiming()
    actionSpeed.current = 1 / timing
    if (punching && !pu.landed && now >= pu.start + move.impact * timing && visual.current) {
      pu.landed = true
      const t = rb.translation()
      const damage = Math.round(stat('attack') * move.mult)
      const hits = strike(_dir.set(t.x, t.y, t.z), pu.aim, damage, move.reach + weaponReach(), move.knock * (timing > 1 ? 1.3 : 1), !!move.heavy, move.arc ?? 0)
      if (!hits) sfx('swing')
    }
    if (punching) {
      // Standing still while punching, apart from the step in before the fist lands
      if (now < pu.start + move.impact * timing) _move.copy(pu.aim).multiplyScalar(pu.lunge / timing)
      else _move.set(0, 0, 0)
    }
    if (hitStopped) _move.set(0, 0, 0)
    // Pushed back when hit
    const kn = playerHit.knock
    if (kn.lengthSq() > 0.01) {
      _move.add(kn)
      kn.multiplyScalar(Math.exp(-9 * dt))
    } else kn.set(0, 0, 0)

    const vel = rb.linvel()
    let vy = vel.y
    const grounded = isGrounded(rb)
    if (jump && grounded && !punching) vy = PLAYER.jumpVelocity
    action.current = punching ? move.action : !grounded && !a.settling && !sp ? 'jump' : _move.lengthSq() === 0 ? 'idle' : sprint ? 'run' : 'walk'
    if (!sp) rb.setLinvel({ x: _move.x, y: vy, z: _move.z }, true)

    // Fell off the world, or knocked out: back to the spawn point with full health
    const p = rb.translation()
    const knockedOut = useCombat.getState().hp <= 0
    if (knockedOut) useCombat.getState().reset()
    let respawning = p.y < -20 || knockedOut
    let spawn = travel.arrival?.position ?? PLAYER_SPAWN
    // PvP: the server gives the K.O. to whoever hit us last; come back on the campus, far from the others
    if (respawning && isPvp()) {
      const away = pvpKnockedOut()
      if (travel.map === 'campus') spawn = away
      else {
        // knocked out inside a building: out to the campus behind the loading screen
        useTravel.getState().travel({ map: 'campus', title: 'Campus ENSA', position: away, yaw: 0 })
        respawning = false
      }
    }
    if (respawning) {
      rb.setTranslation({ x: spawn[0], y: spawn[1], z: spawn[2] }, true)
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
    }
    playerPosition.set(p.x, p.y, p.z)
    playerHit.position.copy(playerPosition)

    // Co-op: tell the others where we are, about 15 times a second
    if (online() && now - sent.current >= 1 / 15 && visual.current) {
      sent.current = now
      const q = visual.current.quaternion
      const r2 = (v: number) => Math.round(v * 100) / 100
      send({ t: 's', p: [r2(p.x), r2(p.y), r2(p.z)], y: r2(2 * Math.atan2(q.y, q.w)), a: action.current, i: actionId.current, m: travel.map, w: weaponId ?? null, h: Math.round(useCombat.getState().hp), sh: shielded() ? 1 : 0 })
    }

    // PvP: blink while protected after a respawn
    if (visual.current) visual.current.visible = !shielded() || Math.floor(now / 0.12) % 2 === 0

    // Face the movement direction (a punch keeps its aim)
    if (visual.current && _move.lengthSq() > 0 && !punching && kn.lengthSq() === 0) {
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

    // Follow the interpolated render pose, not the discrete physics position
    if (respawning) _camT.set(...spawn)
    else visual.current?.getWorldPosition(_camT)
    _camT.y += 0.8
    placeCamera(dt, _camT, distance, respawning, rb)
  })

  /** One frame on a vehicle: drive it, carry the student along (hidden: the vehicle draws the rider), camera behind */
  function drive(rb: RapierRigidBody, dt: number, now: number, throttle: number, steer: number, brake: boolean, map: string) {
    const v = ride.v!
    const spec = SPECS[v.kind]
    driveMine(v, { throttle, steer, brake }, Math.min(dt, 0.05), world, rapier)
    // Pedalling tires you like running; engines don't
    usePlayer.getState().tick(Math.min(dt, 0.1), v.kind === 'bicycle' && throttle > 0 && v.speed > 1)
    const cy = v.pose.y + RIDE_CENTER
    rb.setTranslation({ x: v.pose.x, y: cy, z: v.pose.z }, true)
    rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
    playerPosition.set(v.pose.x, cy, v.pose.z)
    playerHit.position.copy(playerPosition)
    playerHit.knock.set(0, 0, 0)
    punch.current.queuedAt = -Infinity
    action.current = 'idle'
    if (visual.current) {
      visual.current.visible = false
      visual.current.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, riderYaw(v))
    }
    // Multiplayer: same message as on foot, with the vehicle's id and heading
    if (online() && now - sent.current >= 1 / 15) {
      sent.current = now
      const r2 = (n: number) => Math.round(n * 100) / 100
      const heading = Math.atan2(Math.sin(v.pose.yaw), Math.cos(v.pose.yaw))
      send({ t: 's', p: [r2(v.pose.x), r2(cy), r2(v.pose.z)], y: r2(heading), a: 'idle', i: actionId.current, m: map, w: weaponId ?? null, h: Math.round(useCombat.getState().hp), sh: shielded() ? 1 : 0, v: v.id })
    }
    if (TOP_VIEW) {
      camera.position.set(0, 330, 0.01)
      camera.lookAt(0, 0, 0)
      return
    }
    // The camera swings back behind the vehicle a moment after the player stops looking around
    const o = orbit.current
    if (Math.abs(v.speed) > 2 && now - o.lookedAt > 1.2) {
      forwardOf(v, _dir)
      const behind = Math.atan2(-_dir.x, -_dir.z)
      o.yaw += Math.atan2(Math.sin(behind - o.yaw), Math.cos(behind - o.yaw)) * (1 - Math.exp(-2.5 * dt))
    }
    _camT.set(v.pose.x, v.pose.y + spec.camHeight, v.pose.z)
    placeCamera(dt, _camT, spec.cam, false, v.body ?? rb)
  }

  /** Off the vehicle: it stays there, the student stands beside it */
  function leaveVehicle(rb: RapierRigidBody) {
    const [x, y, z] = endRide(world, rapier)
    rb.setTranslation({ x, y, z }, true)
    rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
    rb.setGravityScale(1, true)
    capsule.current?.setEnabled(true)
    if (visual.current) visual.current.visible = true
  }

  /**
   * Over-the-shoulder camera on a smoothed anchor (target), kept in front of walls; shakes on hits.
   * snap: jump there at once (respawn); exclude: a body the wall check ignores (the player, or the vehicle)
   */
  function placeCamera(dt: number, target: THREE.Vector3, distance: number, snap: boolean, exclude: RapierRigidBody) {
    const { yaw, pitch } = orbit.current
    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    // Position and aim share one smoothed anchor so small steps don't jerk the view
    const follow = cameraFollow.current
    follow.target.copy(target)
    follow.desiredOffset.set(sin * Math.cos(pitch) * distance, Math.sin(pitch) * distance, cos * Math.cos(pitch) * distance)
    if (!follow.initialized || snap) {
      follow.anchor.copy(follow.target)
      follow.offset.copy(follow.desiredOffset)
      follow.initialized = true
    } else {
      const smoothing = 1 - Math.exp(-20 * dt)
      follow.anchor.lerp(follow.target, smoothing)
      follow.offset.lerp(follow.desiredOffset, smoothing)
    }
    // Keep the camera in front of walls and columns. Only the scenery and vehicles count: enemies and
    // other players walking past don't shove it into the student's head; trigger zones don't either.
    const length = follow.offset.length()
    _dir.copy(follow.offset).divideScalar(length || 1)
    let free = cameraRoom(follow.anchor, _dir, length, exclude)
    // Under a roof or pergola: rather than pulling in, drop lower behind the student, if that gives more room
    if (free.reach < length - 0.05 && _dir.y > 0.05) {
      _flat.set(_dir.x, 0.05, _dir.z).normalize()
      const low = cameraRoom(follow.anchor, _flat, length, exclude)
      if (low.reach > free.reach + 0.3) {
        _dir.copy(_flat)
        free = low
      }
    }
    // In at once (never through a wall), back out smoothly (no flicker between pergola slats)
    if (snap || free.reach < follow.reach) follow.reach = free.reach
    else follow.reach += (free.reach - follow.reach) * (1 - Math.exp(-CAMERA_RETURN * dt))
    const reach = follow.reach
    camera.position.copy(follow.anchor).addScaledVector(_dir, reach)
    // Over the right shoulder, so the crosshair sees past the student
    // (shifted only as far as the wall beside it allows)
    _to2.set(Math.cos(yaw), 0, -Math.sin(yaw))
    const shoulder = Math.min(SHOULDER * Math.min(1, reach / 1.6), Math.max(0, cameraRoom(camera.position, _to2, SHOULDER, exclude).reach - 0.3))
    _to2.multiplyScalar(shoulder)
    camera.position.add(_to2)
    camera.lookAt(_to2.add(follow.anchor))
    // Shake on hits: strength squared, so small hits only tremble and big ones jolt
    if (fx.shake > 0.001) {
      const k = fx.shake * fx.shake
      camera.position.x += (Math.random() - 0.5) * 0.25 * k
      camera.position.y += (Math.random() - 0.5) * 0.25 * k
      camera.rotateZ((Math.random() - 0.5) * 0.06 * k)
      fx.shake *= Math.exp(-7 * dt)
    } else fx.shake = 0
  }

  /** How far the camera ball can go from `from` along `dir` before touching the scenery */
  function cameraRoom(from: THREE.Vector3, dir: THREE.Vector3, length: number, exclude: RapierRigidBody) {
    _camDir.copy(dir)
    const hit = world.castShape(
      from,
      { x: 0, y: 0, z: 0, w: 1 },
      _camDir,
      cameraBall,
      0,
      length,
      false,
      rapier.QueryFilterFlags.EXCLUDE_DYNAMIC | rapier.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined,
      undefined,
      exclude,
    )
    return { reach: hit ? Math.max(0.3, hit.time_of_impact) : length }
  }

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
          <Character id="student-male" action={action} held={held} actionSpeed={actionSpeed} actionId={actionId} />
        </group>
      </group>
    </RigidBody>
  )
}
