import { useFrame } from '@react-three/fiber'
import { worldPaused } from './pause'
import { useRapier } from '@react-three/rapier'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useCombat } from './combat'
import { sfx, shake, timeScale } from './fx'
import { fromHost, num, onNet, online, send, vec3 } from './net'
import { playerPosition } from './Player'
import { type MapId, useTravel } from './travel'
import { MAP_ORDER } from '../../shared/protocol'
import { hasStatus } from './effects'

// ---------------------------------------------------------------------------------------------
// What the bosses throw. The host's boss decides each throw; every game (host and others)
// flies the same throw on its own screen and only ever hurts its own student, so each player
// dodges what they see, with no lag.
//  - pr:     pull requests, a fan of 3 glowing cards flying straight, stopped by walls
//  - gear:   a heavy gear rolling along the ground, bouncing off walls (3 times)
//  - report: a report thrown high, landing where a red circle shows, hurting all round it
// ---------------------------------------------------------------------------------------------

export type ShotKind = 'pr' | 'gear' | 'report' | 'flask'
/** Who throws each (for the stats: what knocked the student out) */
const SHOT_BOSS: Record<ShotKind, string> = { pr: 'boss-info', gear: 'boss-meca', report: 'boss-gestion', flask: 'assistant' }
const KINDS = new Set<ShotKind>(['pr', 'gear', 'report', 'flask'])

const PR_SPEED = 15
const PR_SPREAD = 0.18 // rad between two cards
const PR_HIT = 0.75 // m from the student's centre
const GEAR_SPEED = 11
const GEAR_RADIUS = 0.45
const GEAR_HIT = 0.95
const GEAR_BOUNCES = 3
const GEAR_LIFE = 5
const REPORT_FLIGHT = 1.1 // s in the air
const REPORT_AREA = 2.2 // m round where it lands
// An Assistant's flask: a lower, quicker arc, a smaller splash
const FLASK_FLIGHT = 0.85
const FLASK_AREA = 1.6
const flight = (k: ShotKind) => (k === 'flask' ? FLASK_FLIGHT : REPORT_FLIGHT)
const area = (k: ShotKind) => (k === 'flask' ? FLASK_AREA : REPORT_AREA)
const GRAVITY = 18
const MAX = 40 // throws in the air at once, at most

type Shot = {
  kind: ShotKind
  pos: THREE.Vector3
  vel: THREE.Vector3
  born: number
  damage: number
  hit: boolean // already hurt our student
  bounces: number
  spin: number
  land?: THREE.Vector3 // report: where it comes down
  /** The map it was thrown on: it only exists there (a teacher can follow you into a building and throw) */
  map: MapId
}
const shots: Shot[] = []
/** Everything in the air disappears (a run ends) */
export function clearShots() {
  shots.length = 0
  bosses.clear()
}

/** A boss throws: fly it here, and tell the others (host only calls this) */
export function throwShot(kind: ShotKind, from: [number, number, number], to: [number, number, number], damage: number) {
  const map = useTravel.getState().map
  launch(kind, from, to, damage, map)
  if (online()) send({ t: 'shot', k: kind, f: from.map(r2), at: to.map(r2), d: damage, m: MAP_ORDER.indexOf(map) })
}
const r2 = (v: number) => Math.round(v * 100) / 100

// The other games' copies of the host's throws: only from the host, only sensible ones, not too many
const shotTimes: number[] = []
onNet((msg) => {
  if (msg.t !== 'shot' || !fromHost(msg)) return
  const kind = msg.k as ShotKind
  const f = vec3(msg.f)
  const to = vec3(msg.at)
  const d = num(msg.d, 0, 120)
  // the host's map (an older host doesn't say: the campus, as before)
  const m = msg.m === undefined ? 0 : num(msg.m, 0, MAP_ORDER.length - 1)
  if (!KINDS.has(kind) || !f || !to || d === null || m === null) return
  const now = performance.now() / 1000
  shotTimes.push(now)
  while (shotTimes.length && now - shotTimes[0] > 1) shotTimes.shift()
  if (shotTimes.length > 12) return
  launch(kind, f, to, Math.round(d), MAP_ORDER[Math.floor(m)] as MapId)
})

/** Where the ground is under a point (set by the Projectiles component, which has the physics) */
let groundAt: (x: number, y: number, z: number) => number = (_x, y) => y - 1

function launch(kind: ShotKind, from: [number, number, number], to: [number, number, number], damage: number, map: MapId) {
  // thrown on another map than ours: nothing to see or dodge here
  if (useTravel.getState().map !== map) return
  const now = performance.now() / 1000
  const start = new THREE.Vector3(...from)
  const dir = new THREE.Vector3(to[0] - from[0], 0, to[2] - from[2])
  if (dir.lengthSq() < 1e-4) dir.set(0, 0, 1)
  dir.normalize()
  const add = (s: Shot) => {
    shots.push(s)
    if (shots.length > MAX) shots.shift()
  }
  const base = { born: now, damage, hit: false, bounces: 0, spin: 0, map }
  if (kind === 'pr') {
    // aimed at the chest, flying level; a fan of three
    const aimY = to[1] - start.y
    for (const a of [-PR_SPREAD, 0, PR_SPREAD]) {
      const d = dir.clone().applyAxisAngle(THREE.Object3D.DEFAULT_UP, a)
      const flat = Math.hypot(to[0] - from[0], to[2] - from[2]) || 1
      add({ ...base, kind, pos: start.clone(), vel: new THREE.Vector3(d.x * PR_SPEED, (aimY / flat) * PR_SPEED, d.z * PR_SPEED) })
    }
  } else if (kind === 'gear') {
    add({ ...base, kind, pos: start.clone(), vel: dir.multiplyScalar(GEAR_SPEED) })
  } else {
    // lands on the ground under the student, in a high arc
    const land = new THREE.Vector3(to[0], groundAt(to[0], to[1] + 1.5, to[2]), to[2])
    const T = flight(kind)
    const vel = new THREE.Vector3((land.x - start.x) / T, (land.y - start.y + 0.5 * GRAVITY * T * T) / T, (land.z - start.z) / T)
    add({ ...base, kind, pos: start.clone(), vel, land })
  }
}

// ---- Boss health, for the bar across the top of the screen ----------------------------------

export type BossInfo = { name: string; color: string; hp: number; max: number; at: number }
/** Each boss on the field, by its key, refreshed every frame by the boss (or its copy) */
export const bosses = new Map<number, BossInfo>()
export function reportBoss(key: number, name: string, color: string, hp: number, max: number) {
  if (hp <= 0) {
    bosses.delete(key)
    return
  }
  bosses.set(key, { name, color, hp, max, at: performance.now() / 1000 })
}
/** The bosses seen in the last half second (gone ones drop off by themselves) */
export function liveBosses() {
  const now = performance.now() / 1000
  for (const [k, b] of bosses) if (now - b.at > 0.5) bosses.delete(k)
  return [...bosses.values()]
}

// ---- Looks ------------------------------------------------------------------------------------

function cardTexture() {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 96
  const g = c.getContext('2d')!
  g.fillStyle = '#0d1117'
  g.fillRect(0, 0, 128, 96)
  g.strokeStyle = '#3fb950'
  g.lineWidth = 6
  g.strokeRect(3, 3, 122, 90)
  g.fillStyle = '#3fb950'
  g.font = 'bold 30px sans-serif'
  g.textAlign = 'center'
  g.fillText('PR', 64, 44)
  g.font = 'bold 18px monospace'
  g.fillStyle = '#e6edf3'
  g.fillText('+418 −2', 64, 74)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function reportTexture() {
  const c = document.createElement('canvas')
  c.width = 96
  c.height = 128
  const g = c.getContext('2d')!
  g.fillStyle = '#f4f1ea'
  g.fillRect(0, 0, 96, 128)
  g.fillStyle = '#5a222b'
  g.fillRect(0, 0, 96, 26)
  g.fillStyle = '#fff'
  g.font = 'bold 15px sans-serif'
  g.textAlign = 'center'
  g.fillText('RAPPORT', 48, 18)
  g.fillStyle = '#9a9a9a'
  for (let y = 40; y < 120; y += 10) g.fillRect(10, y, 60 + ((y * 7) % 17), 3)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function gearGeometry() {
  const teeth = 10
  const outer = GEAR_RADIUS
  const inner = GEAR_RADIUS * 0.78
  const s = new THREE.Shape()
  for (let i = 0; i < teeth * 2; i++) {
    const r = i % 2 === 0 ? outer : inner
    const a0 = (i / (teeth * 2)) * Math.PI * 2
    const a1 = ((i + 1) / (teeth * 2)) * Math.PI * 2
    if (i === 0) s.moveTo(Math.cos(a0) * r, Math.sin(a0) * r)
    else s.lineTo(Math.cos(a0) * r, Math.sin(a0) * r)
    s.lineTo(Math.cos(a1) * r, Math.sin(a1) * r)
  }
  const hole = new THREE.Path()
  hole.absarc(0, 0, GEAR_RADIUS * 0.22, 0, Math.PI * 2, true)
  s.holes.push(hole)
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: false, curveSegments: 6 })
  geo.translate(0, 0, -0.08)
  return geo
}

// ---- Flying them ------------------------------------------------------------------------------

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _s = new THREE.Vector3(1, 1, 1)
const _p = new THREE.Vector3()
const _chest = new THREE.Vector3()
const _sc = new THREE.Vector3()
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0)

/** All the throws in the air, drawn as one batch per kind. Mounted with the waves. */
export function Projectiles() {
  const { world, rapier } = useRapier()
  const cards = useRef<THREE.InstancedMesh>(null)
  const gears = useRef<THREE.InstancedMesh>(null)
  const reports = useRef<THREE.InstancedMesh>(null)
  const rings = useRef<THREE.InstancedMesh>(null)
  const flasks = useRef<THREE.InstancedMesh>(null)
  const looks = useMemo(
    () => ({
      card: new THREE.MeshBasicMaterial({ map: cardTexture(), side: THREE.DoubleSide, toneMapped: false }),
      report: new THREE.MeshStandardMaterial({ map: reportTexture(), roughness: 0.9 }),
      gear: new THREE.MeshStandardMaterial({ color: '#9aa1a8', metalness: 0.8, roughness: 0.35 }),
      flask: new THREE.MeshStandardMaterial({ color: '#7dff9a', emissive: '#30d158', emissiveIntensity: 0.8, roughness: 0.2, transparent: true, opacity: 0.85 }),
      ring: new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }),
      gearGeo: gearGeometry(),
    }),
    [],
  )

  const flags = rapier.QueryFilterFlags.EXCLUDE_DYNAMIC | rapier.QueryFilterFlags.EXCLUDE_SENSORS
  groundAt = (x, y, z) => {
    const hit = world.castRay(new rapier.Ray({ x, y, z }, { x: 0, y: -1, z: 0 }), 30, true, flags)
    return hit ? y - hit.timeOfImpact : y - 1
  }

  useFrame((_, delta) => {
    // Solo with a menu open: what's in the air waits too
    if (worldPaused()) return
    const dt = Math.min(delta, 0.05) * timeScale()
    const now = performance.now() / 1000
    const map = useTravel.getState().map
    _chest.copy(playerPosition)
    const hurt = (s: Shot, at: THREE.Vector3) => {
      s.hit = true
      // A Portable Firewall's barrier stops what the teachers throw
      if (hasStatus('barrier')) return
      useCombat.getState().hurt(s.damage, at, { by: SHOT_BOSS[s.kind] })
    }

    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i]
      let gone = s.map !== map || now - s.born > (s.kind === 'gear' ? GEAR_LIFE : 4)
      if (!gone && s.kind === 'pr') {
        const step = s.vel.length() * dt
        const ray = new rapier.Ray(s.pos, _p.copy(s.vel).normalize())
        if (world.castRay(ray, step, true, flags)) gone = true
        s.pos.addScaledVector(s.vel, dt)
        s.spin += dt * 9
        if (!s.hit && s.pos.distanceTo(_chest) < PR_HIT) {
          hurt(s, s.pos)
          gone = true
        }
      } else if (!gone && s.kind === 'gear') {
        // fall onto the ground, then roll; walls send it back the other way
        const floor = groundAt(s.pos.x, s.pos.y + 0.5, s.pos.z) + GEAR_RADIUS
        if (s.pos.y > floor + 0.02) {
          s.vel.y -= GRAVITY * dt
        } else {
          s.pos.y = floor
          s.vel.y = Math.max(0, s.vel.y)
        }
        const flat = _p.set(s.vel.x, 0, s.vel.z)
        const speed = flat.length()
        if (speed > 0.01) {
          flat.divideScalar(speed)
          const wall = world.castRayAndGetNormal(new rapier.Ray({ x: s.pos.x, y: s.pos.y, z: s.pos.z }, { x: flat.x, y: 0, z: flat.z }), speed * dt + GEAR_RADIUS, true, flags)
          if (wall && Math.abs(wall.normal.y) < 0.6) {
            if (++s.bounces > GEAR_BOUNCES) gone = true
            const n = new THREE.Vector3(wall.normal.x, 0, wall.normal.z).normalize()
            const dot = s.vel.x * n.x + s.vel.z * n.z
            s.vel.x -= 2 * dot * n.x
            s.vel.z -= 2 * dot * n.z
            sfx('heavy')
          }
        }
        s.pos.addScaledVector(s.vel, dt)
        s.spin += (speed / GEAR_RADIUS) * dt
        if (!s.hit && Math.hypot(s.pos.x - _chest.x, s.pos.z - _chest.z) < GEAR_HIT && Math.abs(s.pos.y - _chest.y) < 1.4) hurt(s, s.pos)
      } else if (!gone && (s.kind === 'report' || s.kind === 'flask')) {
        s.vel.y -= GRAVITY * dt
        s.pos.addScaledVector(s.vel, dt)
        s.spin += dt * 6
        if (now - s.born >= flight(s.kind) && s.land) {
          // landed: everyone close enough to the circle is hit
          const d = Math.hypot(s.land.x - _chest.x, s.land.z - _chest.z)
          if (d < area(s.kind) && Math.abs(s.land.y - (_chest.y - 0.9)) < 2.5) hurt(s, s.land)
          if (s.land.distanceTo(_chest) < 15) shake(s.kind === 'flask' ? 0.12 : 0.25)
          sfx(s.kind === 'flask' ? 'hit' : 'heavy')
          gone = true
        }
      }
      if (gone) shots.splice(i, 1)
    }

    // Draw: one batch per kind
    let nc = 0
    let ng = 0
    let nr = 0
    let nf = 0
    let nring = 0
    for (const s of shots) {
      if (s.kind === 'pr' && cards.current) {
        _e.set(0, Math.atan2(s.vel.x, s.vel.z), 0)
        _q.setFromEuler(_e)
        cards.current.setMatrixAt(nc++, _m.compose(s.pos, _q, _s))
      } else if (s.kind === 'gear' && gears.current) {
        // standing on its edge, facing where it rolls, turning as it goes
        _e.set(s.spin, Math.atan2(s.vel.x, s.vel.z) + Math.PI / 2, 0, 'YXZ')
        _q.setFromEuler(_e)
        gears.current.setMatrixAt(ng++, _m.compose(s.pos, _q, _s))
      } else if ((s.kind === 'report' || s.kind === 'flask') && reports.current && flasks.current && rings.current && s.land) {
        _e.set(s.spin, s.spin * 0.6, 0)
        _q.setFromEuler(_e)
        if (s.kind === 'report') reports.current.setMatrixAt(nr++, _m.compose(s.pos, _q, _s))
        else flasks.current.setMatrixAt(nf++, _m.compose(s.pos, _q, _s))
        // the red circle grows as it comes down
        const k = Math.min(1, (now - s.born) / flight(s.kind))
        _e.set(-Math.PI / 2, 0, 0)
        _q.setFromEuler(_e)
        _p.set(s.land.x, s.land.y + 0.05, s.land.z)
        rings.current.setMatrixAt(nring++, _m.compose(_p, _q, _sc.setScalar(area(s.kind) * (0.35 + 0.65 * k))))
      }
    }
    for (const [mesh, n] of [
      [cards.current, nc],
      [gears.current, ng],
      [reports.current, nr],
      [flasks.current, nf],
      [rings.current, nring],
    ] as const) {
      if (!mesh) continue
      for (let i = n; i < mesh.count; i++) mesh.setMatrixAt(i, HIDDEN)
      mesh.instanceMatrix.needsUpdate = true
    }
  })

  return (
    <>
      <instancedMesh ref={cards} args={[undefined, looks.card, MAX]} frustumCulled={false}>
        <planeGeometry args={[0.55, 0.42]} />
      </instancedMesh>
      <instancedMesh ref={gears} args={[looks.gearGeo, looks.gear, MAX]} frustumCulled={false} castShadow />
      <instancedMesh ref={reports} args={[undefined, looks.report, MAX]} frustumCulled={false} castShadow>
        <boxGeometry args={[0.3, 0.05, 0.42]} />
      </instancedMesh>
      <instancedMesh ref={flasks} args={[undefined, looks.flask, MAX]} frustumCulled={false}>
        <cylinderGeometry args={[0.09, 0.14, 0.32, 10]} />
      </instancedMesh>
      <instancedMesh ref={rings} args={[undefined, looks.ring, MAX]} frustumCulled={false}>
        <ringGeometry args={[0.85, 1, 40]} />
      </instancedMesh>
    </>
  )
}

if (import.meta.env.DEV) (window as unknown as { __shots: unknown }).__shots = { shots, bosses }
