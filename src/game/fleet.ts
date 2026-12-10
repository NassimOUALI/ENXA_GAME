import type { RapierRigidBody } from '@react-three/rapier'
import type RAPIER from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { create } from 'zustand'
import { layoutBikes, bicycle, moped } from './Bikes'
import { targets, type Target } from './combat'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'
import { sfx, shake } from './fx'
import { isHost, num, onNet, remotes, send, useNet } from './net'
import { buildCarGeometries, CAR_MODELS, generateCars } from './Parking'
import { POLO_PLACE, POLO_WIDTH } from './Polo'
import { ride } from './riding'
import { SCOOTERS } from './Scooter'
import { canSprint } from './stats'

// Every vehicle on the campus: the parked cars, the grey Polo, the scooter, the mopeds and the
// bicycles. Anyone can get on one with E (when nobody else is on it) and drive it, arcade style.
//
// - Each vehicle has an id that is the same on every player's computer (the placement is
//   deterministic), a pose, and a kinematic body with a box collider.
// - The rider's own game drives it: Rapier's character controller moves the box, so it slides along
//   walls, climbs curbs and the bike ramp, and stays level.
// - Multiplayer: the rider says which vehicle they are on in their position message ('s', field v);
//   the others move that vehicle with them. Getting off sends 'park' with where it was left, and a
//   player who joins later is told where every moved vehicle is.

export type VehicleKind = 'car' | 'polo' | 'moped' | 'scooter' | 'bicycle'
export type Pose = { x: number; y: number; z: number; yaw: number; lean: number }

type Spec = {
  /** Which local axis points forward in the model */
  front: 'x' | 'z'
  /** m/s top speed, acceleration, braking, reverse top speed, slowing down by itself */
  max: number
  accel: number
  brake: number
  reverse: number
  roll: number
  /** rad/s turning at full lock */
  steer: number
  /** Camera distance and height while riding */
  cam: number
  camHeight: number
  /** Damage per m/s when it runs into someone */
  ram: number
  /** How the student shows: hidden inside a car, sitting, or pedalling */
  rider: 'hidden' | 'ride' | 'pedal'
  /** Where the student sits: forward offset along the model's front axis, and height */
  seat: [number, number]
  label: string
  name: string
}

export const SPECS: Record<VehicleKind, Spec> = {
  car: { front: 'x', max: 17, accel: 6, brake: 16, reverse: 5, roll: 2.5, steer: 1.5, cam: 7, camHeight: 1.7, ram: 3.5, rider: 'hidden', seat: [0, 0], label: 'Conduire', name: 'Voiture' },
  polo: { front: 'x', max: 19, accel: 7, brake: 16, reverse: 5, roll: 2.5, steer: 1.6, cam: 7, camHeight: 1.7, ram: 3.5, rider: 'hidden', seat: [0, 0], label: 'Conduire la Polo', name: 'Polo' },
  moped: { front: 'z', max: 12.5, accel: 6, brake: 14, reverse: 2, roll: 2, steer: 2.2, cam: 4.6, camHeight: 1.5, ram: 2.4, rider: 'ride', seat: [-0.3, 0], label: 'Monter', name: 'Mobylette' },
  scooter: { front: 'z', max: 13, accel: 7, brake: 14, reverse: 2, roll: 2, steer: 2.2, cam: 4.6, camHeight: 1.5, ram: 2.4, rider: 'ride', seat: [-0.25, 0], label: 'Monter', name: 'Scooter' },
  bicycle: { front: 'z', max: 8, accel: 3.5, brake: 10, reverse: 0, roll: 1.2, steer: 2.4, cam: 4.2, camHeight: 1.4, ram: 1.5, rider: 'pedal', seat: [-0.15, 0.06], label: 'Monter sur le vélo', name: 'Vélo' },
}

/** While riding, the student's body centre sits this far above the vehicle's base (like on foot) */
export const RIDE_CENTER = 0.9
/** Top speed when too tired to pedal (m/s) */
const TIRED_MAX = 3.5
/** Below this speed (m/s) a vehicle hurts nobody */
const RAM_MIN_SPEED = 4

export type Vehicle = {
  id: string
  kind: VehicleKind
  /** Car model (CAR_MODELS index), 0 for the others */
  model: number
  color: string
  /** Collider half size along the model's own x, y, z */
  half: [number, number, number]
  home: Pose
  pose: Pose
  /** Tilt while parked on its stand (two-wheelers) */
  standLean: number
  /** m/s along its front (negative: reversing) */
  speed: number
  vy: number
  /** Who is on it: 'me', another player's id, or nobody */
  driver: string | null
  /** Who left it where it is: 'me' or another player's id (to tell late joiners) */
  parkedBy: string | null
  body: RapierRigidBody | null
  group: THREE.Group | null
}

function make(id: string, kind: VehicleKind, pose: Pose, half: [number, number, number], color = '#ffffff', model = 0): Vehicle {
  return { id, kind, model, color, half, home: { ...pose }, pose: { ...pose }, standLean: pose.lean, speed: 0, vy: 0, driver: null, parkedBy: null, body: null, group: null }
}

/** Every vehicle, built the same way on every computer */
function buildVehicles() {
  const list: Vehicle[] = []
  const carSizes = CAR_MODELS.map((m) => {
    const g = buildCarGeometries(m)
    return { length: g.length, height: g.height, width: m.width }
  })
  generateCars().forEach((c, i) => {
    const s = carSizes[c.model]
    list.push(make(`car-${i}`, 'car', { x: c.position[0], y: c.position[1], z: c.position[2], yaw: c.rotation, lean: 0 }, [s.length / 2, s.height / 2, s.width / 2], c.color, c.model))
  })
  const [px, pz] = mapPixelToWorld(...POLO_PLACE.pixel)
  list.push(make('polo', 'polo', { x: px, y: CURB_HEIGHT, z: pz, yaw: POLO_PLACE.rotation, lean: 0 }, [2.0, 0.72, POLO_WIDTH / 2]))
  SCOOTERS.forEach((s, i) => {
    const [x, z] = mapPixelToWorld(...s.pixel)
    list.push(make(`scooter-${i}`, 'scooter', { x, y: s.y, z, yaw: s.rotation, lean: 0.09 }, [0.2, 0.6, 0.9]))
  })
  const bikes = layoutBikes().placed
  const mopedHalf = [...moped().collider] as [number, number, number]
  const bikeHalf = [...bicycle().collider] as [number, number, number]
  bikes.moped.forEach((b, i) => list.push(make(`moped-${i}`, 'moped', { x: b.position[0], y: b.position[1], z: b.position[2], yaw: b.rotation[1], lean: b.rotation[2] }, mopedHalf, b.color)))
  bikes.bicycle.forEach((b, i) => list.push(make(`bike-${i}`, 'bicycle', { x: b.position[0], y: b.position[1], z: b.position[2], yaw: b.rotation[1], lean: b.rotation[2] }, bikeHalf, b.color)))
  return list
}

export const vehicles = buildVehicles()
export const vehicleById = new Map(vehicles.map((v) => [v.id, v]))

/** The vehicle the HUD shows while riding, and its speed (updated a few times a second) */
export const useRide = create<{ kind: VehicleKind | null; kmh: number }>(() => ({ kind: null, kmh: 0 }))
/** Who rides each vehicle, for drawing the riders: vehicle id -> 'me' or a player id */
export const useDrivers = create<Record<string, string | null>>(() => ({}))

// ---- Geometry helpers --------------------------------------------------------------------------
/** The vehicle's forward direction on the ground */
export function forwardOf(v: Vehicle, out: THREE.Vector3) {
  const r = v.pose.yaw
  return SPECS[v.kind].front === 'x' ? out.set(Math.cos(r), 0, -Math.sin(r)) : out.set(Math.sin(r), 0, Math.cos(r))
}
/** Half length (along its front) and half width */
export function footprint(v: Vehicle): [number, number] {
  return SPECS[v.kind].front === 'x' ? [v.half[0], v.half[2]] : [v.half[2], v.half[0]]
}
/** The way a character on it faces (characters face +z) */
export function riderYaw(v: Vehicle) {
  return v.pose.yaw + (SPECS[v.kind].front === 'x' ? Math.PI / 2 : 0)
}

const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
/** Moves the drawn model (now) and the collider (at the next physics step) to the pose */
export function applyPose(v: Vehicle) {
  const p = v.pose
  if (v.group) {
    v.group.position.set(p.x, p.y, p.z)
    // lean = roll around the front axis
    if (SPECS[v.kind].front === 'z') v.group.rotation.set(0, p.yaw, p.lean)
    else v.group.rotation.set(0, p.yaw, 0)
  }
  if (v.body) {
    _q.setFromEuler(_e.set(0, p.yaw, 0))
    v.body.setNextKinematicTranslation({ x: p.x, y: p.y, z: p.z })
    v.body.setNextKinematicRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w })
  }
}

const _to = new THREE.Vector3()
const _f = new THREE.Vector3()
/** The free vehicle the student is next to (within reach of its sides), or null */
export function nearestFree(p: THREE.Vector3, reach = 1.6): Vehicle | null {
  let best: Vehicle | null = null
  let bestD = reach
  for (const v of vehicles) {
    if (v.driver) continue
    if (Math.abs(p.y - RIDE_CENTER - v.pose.y) > 1.6) continue
    _to.set(p.x - v.pose.x, 0, p.z - v.pose.z)
    if (_to.lengthSq() > 64) continue
    forwardOf(v, _f)
    const [hl, hw] = footprint(v)
    const along = Math.abs(_to.dot(_f))
    const side = Math.abs(_to.x * _f.z - _to.z * _f.x)
    const d = Math.hypot(Math.max(0, along - hl), Math.max(0, side - hw))
    if (d < bestD) {
      bestD = d
      best = v
    }
  }
  return best
}

// ---- Getting on and off --------------------------------------------------------------------------
export function startRide(v: Vehicle) {
  v.driver = 'me'
  v.speed = 0
  v.vy = 0
  v.pose.lean = 0
  ride.v = v
  applyPose(v)
  useDrivers.setState({ [v.id]: 'me' })
  useRide.setState({ kind: v.kind, kmh: 0 })
  sfx('swing')
}

/** Gets off: the vehicle stays where it is (and everyone is told). Returns where the student stands. */
export function endRide(world: RAPIER.World, rapier: typeof RAPIER): [number, number, number] {
  const v = ride.v!
  ride.v = null
  v.driver = null
  v.speed = 0
  v.vy = 0
  v.pose.lean = v.standLean
  v.parkedBy = 'me'
  applyPose(v)
  useDrivers.setState({ [v.id]: null })
  useRide.setState({ kind: null, kmh: 0 })
  send({ t: 'park', l: [parkEntry(v)] })
  // Step off on the left; if a wall is there, on the right; if both are blocked, on top
  forwardOf(v, _f)
  const [, hw] = footprint(v)
  const out = hw + 0.7
  const y = v.pose.y + RIDE_CENTER + 0.1
  for (const side of [1, -1]) {
    const dx = _f.z * side
    const dz = -_f.x * side
    const hit = world.castRay(new rapier.Ray({ x: v.pose.x, y, z: v.pose.z }, { x: dx, y: 0, z: dz }), out + 0.5, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, v.body ?? undefined)
    if (!hit) return [v.pose.x + dx * out, y, v.pose.z + dz * out]
  }
  return [v.pose.x, v.pose.y + v.half[1] * 2 + RIDE_CENTER + 0.2, v.pose.z]
}

// ---- Driving (the rider's own game) ----------------------------------------------------------------
export type DriveInput = { throttle: number; steer: number; brake: boolean }
const toward = (v: number, target: number, step: number) => (v > target ? Math.max(target, v - step) : Math.min(target, v + step))

let controller: RAPIER.KinematicCharacterController | null = null
let controllerWorld: RAPIER.World | null = null
const _d = new THREE.Vector3()
let hudAt = 0

/** One frame of driving the student's vehicle: speed, steering, moving its box through the world, ramming */
export function driveMine(v: Vehicle, input: DriveInput, dt: number, world: RAPIER.World, rapier: typeof RAPIER) {
  const s = SPECS[v.kind]
  if (!controller || controllerWorld !== world) {
    controller = world.createCharacterController(0.04)
    controller.enableAutostep(0.35, 0.15, false) // curbs and the bike platform's edge
    controller.enableSnapToGround(0.5)
    controller.setMaxSlopeClimbAngle(0.7)
    controller.setSlideEnabled(true)
    controllerWorld = world
  }
  // Pedalling needs energy: too tired, the bicycle only crawls
  const max = v.kind === 'bicycle' && !canSprint() ? TIRED_MAX : s.max
  let sp = v.speed
  if (input.brake) sp = toward(sp, 0, s.brake * dt)
  else if (input.throttle > 0) sp += (sp < -0.1 ? s.brake : s.accel) * input.throttle * dt
  else if (input.throttle < 0) sp -= (sp > 0.1 ? s.brake : s.accel * 0.7) * -input.throttle * dt
  else sp = toward(sp, 0, s.roll * dt)
  sp = Math.max(-s.reverse, sp > max ? Math.max(max, sp - 6 * dt) : sp)

  // Steering bites more at low speed and less near top speed; reversing turns the other way
  const a = Math.abs(sp)
  const grip = Math.min(1, a / 3) * (1 - 0.45 * Math.min(1, a / s.max))
  const yawRate = -input.steer * s.steer * grip * Math.sign(sp)
  v.pose.yaw += yawRate * dt

  // Move the box through the world (walls stop it, curbs and ramps lift it, gravity pulls it down)
  forwardOf(v, _f)
  v.vy = Math.max(v.vy - 20 * dt, -30)
  _d.copy(_f).multiplyScalar(sp * dt)
  _d.y = v.vy * dt
  const collider = v.body?.collider(0)
  if (collider) {
    // People and enemies don't stop it: it pushes through them (and hurts them, see ram)
    controller.computeColliderMovement(collider, _d, rapier.QueryFilterFlags.EXCLUDE_SENSORS | rapier.QueryFilterFlags.EXCLUDE_DYNAMIC)
    const m = controller.computedMovement()
    if (controller.computedGrounded()) v.vy = 0
    // Ran into a wall: most of the speed is lost (a jolt when it was fast)
    const want = Math.hypot(_d.x, _d.z)
    const got = Math.hypot(m.x, m.z)
    if (want > 0.01 && got < want * 0.5) {
      if (a > 7) {
        shake(Math.min(0.6, a / 30))
        sfx('heavy')
      }
      sp *= a > 2 ? 0.3 : 0.6
    }
    v.pose.x += m.x
    v.pose.y += m.y
    v.pose.z += m.z
  }
  // Fell off the world: back where it was parked at first
  if (v.pose.y < -20) {
    Object.assign(v.pose, v.home)
    sp = 0
    v.vy = 0
  }
  v.speed = sp
  // Two-wheelers lean into the turns
  if (s.front === 'z') v.pose.lean = THREE.MathUtils.damp(v.pose.lean, THREE.MathUtils.clamp(-yawRate * a * 0.05, -0.45, 0.45), 6, dt)
  applyPose(v)
  ram(v)

  const now = performance.now()
  if (now - hudAt > 200) {
    hudAt = now
    const kmh = Math.round(a * 3.6)
    if (kmh !== useRide.getState().kmh) useRide.setState({ kmh })
  }
}

const rammedAt = new WeakMap<Target, number>()
const _rel = new THREE.Vector3()
const _from = new THREE.Vector3()
/** Running into an enemy (or another player in PvP) at speed hurts them and knocks them away */
function ram(v: Vehicle) {
  const a = Math.abs(v.speed)
  if (a < RAM_MIN_SPEED) return
  const now = performance.now() / 1000
  const [hl, hw] = footprint(v)
  forwardOf(v, _f)
  for (const t of targets) {
    _rel.set(t.position.x - v.pose.x, 0, t.position.z - v.pose.z)
    if (Math.abs(_rel.dot(_f)) > hl + 0.6 || Math.abs(_rel.x * _f.z - _rel.z * _f.x) > hw + 0.6) continue
    if (Math.abs(t.position.y - (v.pose.y + RIDE_CENTER)) > 2) continue
    if (now - (rammedAt.get(t) ?? -Infinity) < 0.8) continue
    rammedAt.set(t, now)
    // pushed the way the vehicle is going
    _from.copy(t.position).addScaledVector(_f, -Math.sign(v.speed))
    t.hit(Math.min(60, Math.round(a * SPECS[v.kind].ram)), _from, Math.min(14, a * 0.9), a > 9)
    v.speed *= 0.85
  }
}

// ---- Other players' vehicles -------------------------------------------------------------------------
const lastYaw = new Map<string, number>()
/**
 * Every frame: finds who rides what from the other players' positions, moves their vehicles with
 * them, and gets the student off a vehicle someone else took at the same moment (lower id keeps it).
 */
export function syncRemoteVehicles(dt: number, onCampus: boolean) {
  const claims = new Map<string, string>()
  if (onCampus) {
    for (const [rid, r] of remotes) {
      if (!r.vehicle || r.map !== 'campus' || !vehicleById.has(r.vehicle)) continue
      const prev = claims.get(r.vehicle)
      if (!prev || rid < prev) claims.set(r.vehicle, rid)
    }
  }
  const me = useNet.getState().id
  if (ride.v) {
    const other = claims.get(ride.v.id)
    if (other && me && other < me) ride.request = 'dismount'
  }
  for (const v of vehicles) {
    const who = ride.v === v ? 'me' : (claims.get(v.id) ?? null)
    if (who !== v.driver) {
      // Someone got off: it stays where they left it, back on its stand
      if (v.driver && v.driver !== 'me' && !who) {
        v.speed = 0
        v.pose.lean = v.standLean
        applyPose(v)
      }
      v.driver = who
      useDrivers.setState({ [v.id]: who })
    }
    if (!who || who === 'me') continue
    const r = remotes.get(who)
    if (!r) continue
    const prevX = v.pose.x
    const prevZ = v.pose.z
    v.pose.x = r.pos.x
    v.pose.y = r.pos.y - RIDE_CENTER
    v.pose.z = r.pos.z
    // Their message carries the vehicle's own heading while riding
    v.pose.yaw = r.yaw
    const before = lastYaw.get(v.id) ?? r.yaw
    lastYaw.set(v.id, r.yaw)
    const step = Math.max(dt, 1e-3)
    const turn = Math.atan2(Math.sin(r.yaw - before), Math.cos(r.yaw - before)) / step
    forwardOf(v, _f)
    v.speed = THREE.MathUtils.damp(v.speed, ((v.pose.x - prevX) * _f.x + (v.pose.z - prevZ) * _f.z) / step, 8, dt)
    if (SPECS[v.kind].front === 'z') v.pose.lean = THREE.MathUtils.damp(v.pose.lean, THREE.MathUtils.clamp(-turn * Math.abs(v.speed) * 0.05, -0.45, 0.45), 6, dt)
    applyPose(v)
  }
}

// ---- Telling the others where vehicles were left -------------------------------------------------------
type ParkEntry = [string, number, number, number, number, number]
function parkEntry(v: Vehicle): ParkEntry {
  const r = (n: number) => Math.round(n * 100) / 100
  return [v.id, r(v.pose.x), r(v.pose.y), r(v.pose.z), r(v.pose.yaw), r(v.pose.lean)]
}

onNet((msg) => {
  // Someone left vehicles somewhere (one when getting off, or the list for a player who just joined)
  if (msg.t === 'park' && msg.from && useNet.getState().players[msg.from] && Array.isArray(msg.l)) {
    for (const e of msg.l.slice(0, 80)) {
      if (!Array.isArray(e) || e.length !== 6 || typeof e[0] !== 'string') continue
      const v = vehicleById.get(e[0])
      if (!v || v.driver) continue
      const x = num(e[1], -400, 400)
      const y = num(e[2], -2, 30)
      const z = num(e[3], -400, 400)
      const yaw = num(e[4], -1000, 1000)
      const lean = num(e[5], -0.6, 0.6)
      if (x === null || y === null || z === null || yaw === null || lean === null) continue
      Object.assign(v.pose, { x, y, z, yaw, lean })
      v.speed = 0
      v.parkedBy = msg.from
      applyPose(v)
    }
  }
  // A new player: tell them where we left vehicles
  if (msg.t === 'hello' && msg.from) {
    const mine = vehicles.filter((v) => v.parkedBy === 'me' && !v.driver)
    if (mine.length) send({ t: 'park', to: msg.from, l: mine.slice(0, 80).map(parkEntry) })
  }
  // Someone left the room: the host remembers their parked vehicles for the next joiners
  if (msg.t === 'leave') for (const v of vehicles) if (v.parkedBy === msg.id) v.parkedBy = isHost() ? 'me' : null
})

if (import.meta.env.DEV) Object.assign(window, { __vehicles: { vehicles, vehicleById, ride } })
