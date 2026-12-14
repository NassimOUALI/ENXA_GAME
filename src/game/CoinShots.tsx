import { useFrame } from '@react-three/fiber'
import { useRapier } from '@react-three/rapier'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { targets, type Target } from './combat'
import { hitContext, type EnemyFx } from './effects'
import { worldPaused } from './pause'

// The Dirham Coin Launcher's coins: fired by the student (Player), flying straight and fast,
// stopped by walls, hitting the first enemy they pass close to. Drawn as one batch of gold discs.

const SPEED = 32 // m/s
const HIT = 0.7 // m from an enemy's centre
const MAX = 24

type Coin = { pos: THREE.Vector3; vel: THREE.Vector3; left: number; damage: number; fx: EnemyFx[]; crit: boolean; spin: number }
const coins: Coin[] = []

/** Fire a coin from `from` along `dir` (normalised), flying at most `range` m */
export function fireCoin(from: THREE.Vector3, dir: THREE.Vector3, range: number, damage: number, fx: EnemyFx[], crit: boolean) {
  coins.push({ pos: from.clone(), vel: dir.clone().multiplyScalar(SPEED), left: range, damage, fx, crit, spin: 0 })
  if (coins.length > MAX) coins.shift()
}

const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0)
const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _s = new THREE.Vector3(1, 1, 1)
const _dir = new THREE.Vector3()
const _off = new THREE.Vector3()

export function CoinShots() {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const { world, rapier } = useRapier()
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#e8c766', metalness: 0.8, roughness: 0.3, emissive: '#6b5410', emissiveIntensity: 0.6 }), [])

  useFrame((_, delta) => {
    if (worldPaused()) return
    const dt = Math.min(delta, 0.05)
    for (let i = coins.length - 1; i >= 0; i--) {
      const c = coins[i]
      const step = c.vel.length() * dt
      _dir.copy(c.vel).normalize()
      // A wall in the way ends it there (players and enemies are skipped: dynamic bodies)
      const wall = world.castRay(new rapier.Ray(c.pos, _dir), step, true, rapier.QueryFilterFlags.EXCLUDE_DYNAMIC)
      const travel = wall ? wall.timeOfImpact : step
      // The first enemy along this step
      let hit: Target | null = null
      let best = travel + HIT
      for (const t of targets) {
        const along = _off.subVectors(t.position, c.pos).dot(_dir)
        if (along < -HIT || along > best) continue
        const off = _off.addScaledVector(_dir, -along)
        if (Math.hypot(off.x, off.z) < HIT && Math.abs(off.y) < 1.2) {
          hit = t
          best = along
        }
      }
      if (hit) {
        hitContext.ranged = true
        hit.hit(c.damage, c.pos, 3, false, undefined, c.fx, c.crit)
        hitContext.ranged = false
        coins.splice(i, 1)
        continue
      }
      c.pos.addScaledVector(_dir, travel)
      c.left -= travel
      c.spin += dt * 20
      if (wall || c.left <= 0) coins.splice(i, 1)
    }
    const m = mesh.current
    if (!m) return
    let n = 0
    for (const c of coins) {
      _e.set(Math.PI / 2, c.spin, 0)
      _q.setFromEuler(_e)
      m.setMatrixAt(n++, _m.compose(c.pos, _q, _s))
    }
    for (let i = n; i < MAX; i++) m.setMatrixAt(i, HIDDEN)
    m.instanceMatrix.needsUpdate = true
  })

  return (
    <instancedMesh ref={mesh} args={[undefined, mat, MAX]} frustumCulled={false}>
      <cylinderGeometry args={[0.09, 0.09, 0.02, 14]} />
    </instancedMesh>
  )
}
