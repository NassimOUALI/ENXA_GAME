import { useComputer } from './computer'
import { useKeyboardControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { CapsuleCollider, RigidBody, useRapier, type RapierRigidBody } from '@react-three/rapier'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { PLAYER, PLAYER_SPAWN, START_YAW, TOP_VIEW } from './constants'
import type { Control } from './controls'
import { Character } from './character/Character'
import { PLAYER_LOOKS, type CharacterAction } from './character/characters'
import { useProfile } from './profile'
import { dodgeRoll, playerHit, ROLL, strike, targetOnRay, useCombat } from './combat'
import { fx, isFrozen, sfx, shake } from './fx'
import { canSprint, itemOf, spendEnergy, stat, statRatio, usePlayer } from './stats'
import { attackStyle, weaponModel, type AttackStyle } from './character/weapons'
import { TOUCH_RUN_AT, touchInput } from './touch'
import { useUi } from './ui'
import { useTravel } from './travel'
import { useMenu } from './menu'
import { online, rules, send, useNet } from './net'
import { knockedOut as pvpKnockedOut, shielded } from './pvp'
import { inMenu } from './pause'
import { hsSpeed, seekerBlind, SEEKER_LOOK, useHs } from './hideSeek'
import { reviving, useRun } from './run'
import { useSettings } from './settings'
import { afterHit, rollHit, targetsNear } from './effects'
import { fireCoin } from './CoinShots'
import { track } from './telemetry'
import { view } from './view'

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
  // the Coin Launcher: one shot per click, paid in DH (see CoinShots)
  shoot: [{ action: 'jab', time: 0.4, impact: 0.08, mult: 1, knock: 3, reach: 0, energy: 0 }],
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
/** A weapon that shoots (the Coin Launcher): how far, and what each shot costs in DH */
function weaponRanged() {
  const s = weaponStats()
  return attackStyle(usePlayer.getState().equipped.weapon) === 'shoot' && s ? { range: typeof s.range === 'number' ? s.range : 15, cost: typeof s.ammo_cost_dh === 'number' ? s.ammo_cost_dh : 0 } : null
}
/** The held weapon's charged hit (the hydraulic hammer): area damage on a combo's last blow */
function chargedHit() {
  for (const e of itemOf(usePlayer.getState().equipped.weapon)?.effects ?? []) if (e.type === 'damage' && e.trigger === 'charged_attack') return { damage: e.value, radius: e.radius ?? 3 }
  return null
}
/** Lifesteal: heal the student */
const heal = (hp: number) => {
  const c = useCombat.getState()
  if (!c.down && c.hp > 0) useCombat.setState({ hp: Math.min(c.maxHp, c.hp + hp) })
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
  const visual = useRef<THREE.Group>(null)
  const action = useRef<CharacterAction>('idle')
  // The equipped weapon, in his right hand
  const weaponId = usePlayer((s) => s.equipped.weapon)
  const held = useMemo(() => (weaponId ? weaponModel(weaponId) : null), [weaponId])
  const ownLook = useProfile((s) => PLAYER_LOOKS[s.look] ?? PLAYER_LOOKS[0])
  // Cache-cache: the teacher of the round looks like one
  const seekerNow = useHs((s) => s.phase !== null && s.seeker !== null && s.seeker === useNet.getState().id)
  const look = seekerNow ? SEEKER_LOOK : ownLook
  const punch = useRef({ until: 0, start: 0, step: -1, requested: false, queuedAt: -Infinity, landed: true, lunge: 0, aim: new THREE.Vector3(), combo: COMBOS.fists })
  /** The dodge roll: asked for (C, right click), its direction, when the next one is allowed, sent to the stats yet */
  const roll = useRef({ requested: false, dir: new THREE.Vector3(), next: 0, tracked: true })
  const actionSpeed = useRef(1)
  const actionId = useRef(0)
  const sent = useRef(0)
  /** The last run respawn handled (useRun.respawn) */
  const respawnSeen = useRef(useRun.getState().respawn)
  const pull = useRef({ t: 0, active: false })
  const pcLook = useRef({ active: false, look: new THREE.Vector3() })
  const orbit = useRef({ yaw: START_YAW, pitch: 0.3, distance: 3.5 })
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
      if (useComputer.getState().active || useUi.getState().panel || useMenu.getState().open) return
      // iPhone and iPad Safari have no pointer lock (a tap here threw a TypeError every time)
      if (typeof canvas.requestPointerLock !== 'function') return
      // a click too soon after Échap is refused: nothing to report, the next click tries again
      const r = canvas.requestPointerLock() as unknown as Promise<void> | undefined
      r?.catch?.(() => {})
    }
    const onMove = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return
      const o = orbit.current
      const { sensitivity, invertY } = useSettings.getState()
      o.yaw -= e.movementX * CAMERA.sensitivity * sensitivity
      o.pitch = THREE.MathUtils.clamp(o.pitch + e.movementY * CAMERA.sensitivity * sensitivity * (invertY ? -1 : 1), CAMERA.minPitch, CAMERA.maxPitch)
    }
    const onWheel = (e: WheelEvent) => {
      const o = orbit.current
      o.distance = THREE.MathUtils.clamp(o.distance + e.deltaY * 0.01, CAMERA.minDistance, CAMERA.maxDistance)
    }
    // Left click while the mouse is captured: punch; right click: dodge roll
    const onDown = (e: MouseEvent) => {
      if (document.pointerLockElement !== canvas) return
      if (e.button === 0) punch.current.requested = true
      else if (e.button === 2) roll.current.requested = true
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyC' && !e.repeat) roll.current.requested = true
    }
    const noMenu = (e: MouseEvent) => e.preventDefault()
    canvas.addEventListener('click', lock)
    canvas.addEventListener('mousedown', onDown)
    canvas.addEventListener('contextmenu', noMenu)
    window.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousemove', onMove)
    canvas.addEventListener('wheel', onWheel, { passive: true })
    // The mouse let go (Échap, or switching window) with nothing else open: the pause menu
    // (windows.ts keeps that same Échap from closing it again)
    const onLockChange = () => {
      if (!document.pointerLockElement && !inMenu() && !TOP_VIEW) useUi.getState().open({ kind: 'pause' })
    }
    document.addEventListener('pointerlockchange', onLockChange)
    return () => {
      canvas.removeEventListener('click', lock)
      canvas.removeEventListener('mousedown', onDown)
      canvas.removeEventListener('contextmenu', noMenu)
      window.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousemove', onMove)
      canvas.removeEventListener('wheel', onWheel)
      document.removeEventListener('pointerlockchange', onLockChange)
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
      const { sensitivity, invertY } = useSettings.getState()
      o.yaw -= touchInput.lookX * CAMERA.sensitivity * 1.6 * sensitivity
      o.pitch = THREE.MathUtils.clamp(o.pitch + touchInput.lookY * CAMERA.sensitivity * 1.6 * sensitivity * (invertY ? -1 : 1), CAMERA.minPitch, CAMERA.maxPitch)
      touchInput.lookX = touchInput.lookY = 0
    }
    if (touchInput.punch) {
      punch.current.requested = true
      touchInput.punch = false
    }
    const stick = Math.min(1, Math.hypot(touchInput.moveX, touchInput.moveY))
    const pc = useComputer.getState()
    const panel = useUi.getState().panel
    const down = useCombat.getState().down
    const frozen = travel.phase !== 'idle' || a.settling || !!playerScript.pull || now < playerScript.frozenUntil || pc.active || !!panel || useMenu.getState().open || down || seekerBlind()
    const { forward, back, left, right, sprint, jump } = frozen
      ? { forward: false, back: false, left: false, right: false, sprint: false, jump: false }
      : { ...keys, sprint: (keys.sprint || stick >= TOUCH_RUN_AT) && canSprint(), jump: keys.jump || touchInput.jump }
    const { yaw, distance } = orbit.current

    // Movement relative to the camera direction
    // Keyboard, or the phone joystick (analog: a light push walks slowly)
    const useStick = stick > 0.15 && !frozen
    const fwd = useStick ? touchInput.moveY / stick : Number(forward) - Number(back)
    const side = useStick ? touchInput.moveX / stick : Number(right) - Number(left)

    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    _move.set(-sin * fwd + cos * side, 0, -cos * fwd - sin * side)
    if (_move.lengthSq() > 0) _move.normalize().multiplyScalar(walkSpeed * statRatio('speed') * hsSpeed() * (sprint ? PLAYER.sprintMultiplier : useStick ? Math.max(0.4, stick) : 1))
    // Energy drains while running, refills otherwise; food and drink effects tick here
    usePlayer.getState().tick(Math.min(dt, 0.1), sprint && _move.lengthSq() > 0)
    // Punches: a click is remembered for a moment, so clicking during a punch chains the next one
    const pu = punch.current
    if (pu.requested) pu.queuedAt = now
    pu.requested = false
    const hitStopped = isFrozen()
    const grounded = isGrounded(rb)

    // Dodge roll: a dash in the direction walked (backwards standing still), untouchable for a
    // moment (combat.ts). Not down, in a menu or mid-air; it cuts a punch short.
    const ro = roll.current
    const wantRoll = ro.requested || touchInput.roll
    ro.requested = touchInput.roll = false
    if (wantRoll && !frozen && grounded && !sp && now >= ro.next && visual.current) {
      if (spendEnergy(ROLL.energy)) {
        dodgeRoll.at = now
        dodgeRoll.perfect = false
        ro.next = now + ROLL.time + ROLL.cooldown
        ro.tracked = false
        if (_move.lengthSq() > 0) {
          ro.dir.copy(_move).setY(0).normalize()
          visual.current.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan2(ro.dir.x, ro.dir.z))
        } else ro.dir.set(0, 0, -1).applyQuaternion(visual.current.quaternion).setY(0).normalize()
        pu.until = now
        pu.landed = true
        actionId.current++
        sfx('swing')
      } else if (now - tiredToastAt > 2) {
        tiredToastAt = now
        usePlayer.getState().toast('Trop fatigué pour rouler', 'var(--yellow)')
      }
    }
    const rolling = now - dodgeRoll.at < ROLL.time
    // the stats hear about it once it's over (it may have turned into a perfect dodge)
    if (!rolling && !ro.tracked) {
      ro.tracked = true
      track('dodge', { perfect: dodgeRoll.perfect })
    }

    if (now - pu.queuedAt < BUFFER && !frozen && !hitStopped && !rolling && now >= pu.until && visual.current) {
      pu.queuedAt = -Infinity
      // The combo of the weapon in hand (picked when a combo starts, kept until it ends)
      const chain = now - pu.until < CHAIN_WINDOW && pu.step < pu.combo.length - 1
      const combo = chain ? pu.combo : COMBOS[attackStyle(usePlayer.getState().equipped.weapon)]
      // Right after a perfect dodge: straight to the heavy finisher, free
      const finisher = now < dodgeRoll.finisherUntil
      let step = finisher ? combo.length - 1 : chain ? pu.step + 1 : 0
      // Basic hits are free; only the heavy finisher costs energy (more with heavy weapons).
      // Too tired for it: the combo starts over with a basic hit instead, never nothing.
      // The Coin Launcher: each shot costs DH; none left, no shot
      const ranged = weaponRanged()
      const broke = !!ranged && ranged.cost > 0 && !usePlayer.getState().spendDH(ranged.cost)
      if (broke) {
        if (now - tiredToastAt > 2) {
          tiredToastAt = now
          usePlayer.getState().toast('Plus de DH pour tirer', 'var(--yellow)')
        }
      } else if (combo[step].heavy && !finisher && !spendEnergy(Math.round(combo[step].energy * weaponTiming()))) {
        step = 0
        if (now - tiredToastAt > 2) {
          tiredToastAt = now
          usePlayer.getState().toast('Trop fatigué pour le coup final', 'var(--yellow)')
        }
      }
      const move = combo[step]
      if (!broke) {
        dodgeRoll.finisherUntil = -Infinity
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
      // Gear and Focus decide crits; the weapon may stun, slow, shock... what it hits
      const roll = rollHit(stat('attack') * move.mult)
      const ranged = weaponRanged()
      if (ranged) {
        // A coin from the hand, flying where the crosshair points
        camera.getWorldDirection(_ray)
        _dir.set(t.x, t.y + 0.35, t.z).addScaledVector(pu.aim, 0.5)
        fireCoin(_dir, _ray, ranged.range, roll.damage, roll.fx, roll.crit)
        sfx('swing')
      } else {
        const hits = strike(_dir.set(t.x, t.y, t.z), pu.aim, roll.damage, move.reach + weaponReach(), move.knock * (timing > 1 ? 1.3 : 1), !!move.heavy, move.arc ?? 0, roll.fx, roll.crit)
        if (!hits) sfx('swing')
        afterHit(roll.damage * hits, heal)
        // The hydraulic hammer's charged blow: the combo's last hit shakes everything round it
        const charged = move.heavy ? chargedHit() : null
        if (charged) {
          for (const tg of targetsNear(_dir, charged.radius)) tg.hit(charged.damage, _dir, 8, true)
          shake(0.6)
        }
      }
    }
    if (punching) {
      // Standing still while punching, apart from the step in before the fist lands
      if (now < pu.start + move.impact * timing) _move.copy(pu.aim).multiplyScalar(pu.lunge / timing)
      else _move.set(0, 0, 0)
    }
    if (hitStopped) _move.set(0, 0, 0)
    // Rolling: a fixed dash, even through a hit-stop (it should cover the same ground every time)
    if (rolling && !frozen) _move.copy(ro.dir).multiplyScalar(ROLL.distance / ROLL.time)
    // Pushed back when hit
    const kn = playerHit.knock
    if (kn.lengthSq() > 0.01) {
      _move.add(kn)
      kn.multiplyScalar(Math.exp(-9 * dt))
    } else kn.set(0, 0, 0)

    const vel = rb.linvel()
    let vy = vel.y
    if (jump && grounded && !punching && !rolling) vy = PLAYER.jumpVelocity
    action.current = down ? 'death' : rolling ? 'roll' : punching ? move.action : !grounded && !a.settling && !sp ? 'jump' : _move.lengthSq() === 0 ? 'idle' : sprint ? 'run' : 'walk'
    if (!sp) rb.setLinvel({ x: _move.x, y: vy, z: _move.z }, true)

    // Fell off the world, or knocked out: back to the spawn point with full health
    const p = rb.translation()
    // PvP: straight back up elsewhere. Otherwise the student goes down and stays down until a
    // teammate revives them or the run ends (run.ts); a new run sends them back to the spawn point.
    const knockedOut = useCombat.getState().hp <= 0 && rules().respawn === 'instant'
    if (knockedOut) useCombat.getState().reset()
    else if (useCombat.getState().hp <= 0 && !down) {
      useCombat.setState({ down: true })
      sfx('ko')
    }
    const runRespawn = useRun.getState().respawn !== respawnSeen.current
    respawnSeen.current = useRun.getState().respawn
    let respawning = p.y < -20 || knockedOut || runRespawn
    let spawn = travel.arrival?.position ?? PLAYER_SPAWN
    // PvP: the server gives the K.O. to whoever hit us last; come back on the campus, far from the others
    if (respawning && rules().respawn === 'instant') {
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
    // Put on top of something that just went up under them (a Scaffold Kit)
    if (playerHit.lift && !down) {
      const l = playerHit.lift
      rb.setTranslation({ x: l.x, y: l.y, z: l.z }, true)
      rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
      p.x = l.x
      p.y = l.y
      p.z = l.z
    }
    playerHit.lift = null
    playerPosition.set(p.x, p.y, p.z)
    playerHit.position.copy(playerPosition)

    // Co-op: tell the others where we are, about 15 times a second
    if (online() && now - sent.current >= 1 / 15 && visual.current) {
      sent.current = now
      const q = visual.current.quaternion
      const r2 = (v: number) => Math.round(v * 100) / 100
      send({ t: 's', p: [r2(p.x), r2(p.y), r2(p.z)], y: r2(2 * Math.atan2(q.y, q.w)), a: action.current, i: actionId.current, m: travel.map, w: weaponId ?? null, h: Math.round(useCombat.getState().hp), sh: shielded() ? 1 : 0, rv: reviving.target ?? undefined })
    }

    // PvP: blink while protected after a respawn
    if (visual.current) visual.current.visible = !shielded() || Math.floor(now / 0.12) % 2 === 0

    // Face the movement direction (a punch keeps its aim)
    if (visual.current && _move.lengthSq() > 0 && !punching && !rolling && kn.lengthSq() === 0) {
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
    // a little further back on a phone held upright (view.ts)
    placeCamera(dt, _camT, distance * view.pull, respawning, rb)
  })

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
          <Character id={look} action={action} held={held} actionSpeed={actionSpeed} actionId={actionId} />
        </group>
      </group>
    </RigidBody>
  )
}
