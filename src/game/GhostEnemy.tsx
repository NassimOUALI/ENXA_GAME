import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { Character } from './character/Character'
import type { CharacterAction } from './character/characters'
import { targets, type Target } from './combat'
import { hitContext } from './effects'
import { sendHit, type EnemySnapshot } from './coop'
import { PLAYER } from './constants'
import { ARMOUR_TAKEN, EliteMarks, ENRAGED_AT, enemyScale, ENEMY_TYPES, guardBlocks, RallyRing, type EliteInfo, type EnemyKind, type EnemyType } from './Enemy'
import { hitStop, popup, sfx, shake } from './fx'
import { reportBoss } from './projectiles'

// Co-op, for everyone but the host: a copy of one of the host's enemies. It shows where the host
// says the enemy is, and it can be hit: the hit is felt here at once and sent to the host, who
// applies it to the real enemy.

export type Ghost = { snap: EnemySnapshot; pos: THREE.Vector3; yaw: number; fresh: boolean }
export const ghosts = new Map<number, Ghost>()

const CENTRE = PLAYER.halfHeight + PLAYER.radius

export function GhostEnemy({ netKey }: { netKey: number }) {
  const kind = ghosts.get(netKey)!.snap.kind as EnemyKind
  const def: EnemyType = ENEMY_TYPES[kind]
  const size = enemyScale(kind)
  const centre = CENTRE * size
  // An elite's modifier comes with the enemy from the host (fixed for its life)
  const elite = ghosts.get(netKey)!.snap.elite
  const eliteInfo = useRef<EliteInfo>({ diedAt: -Infinity, enraged: false, armour: elite === 'blinde' })
  const group = useRef<THREE.Group>(null)
  const visual = useRef<THREE.Group>(null)
  const bar = useRef<THREE.Group>(null)
  const fill = useRef<THREE.Mesh>(null)
  const ring = useRef<THREE.Mesh>(null)
  const action = useRef<CharacterAction>('idle')
  const flashAt = useRef(-Infinity)
  const st = useRef({ lastHostFlash: -Infinity, predictedHp: ghosts.get(netKey)!.snap.max })

  const target = useMemo<Target>(
    () => ({
      position: new THREE.Vector3(),
      hit: (damage, from, knock, heavy, _by, fx, crit) => {
        const s = st.current
        if (s.predictedHp <= 0) return
        // Only statuses (an item): the host shows them
        if (damage <= 0) {
          sendHit(netKey, 0, from, 0, false, fx)
          return
        }
        // A Surveillant facing us blocks most of it (the host decides; this is our guess)
        const g = ghosts.get(netKey)
        if (knock > 0 && g && guardBlocks(kind, g.yaw, target.position, from, heavy, action.current)) {
          damage = Math.max(1, Math.round(damage * 0.25))
          popup(target.position.clone().setY(target.position.y + 0.6), 'Bloqué', 'status')
        }
        // A Blindé whose armour holds takes half (the host counts the hits that break it)
        if (g?.snap.armour) damage = Math.max(1, Math.round(damage * ARMOUR_TAKEN))
        s.predictedHp = Math.max(0, s.predictedHp - damage)
        const ko = s.predictedHp === 0
        flashAt.current = performance.now() / 1000
        popup(target.position, ko ? 'K.O.' : crit ? `${damage}!` : String(damage), ko ? 'ko' : crit ? 'crit' : heavy ? 'heavy' : 'hit')
        sfx(ko ? 'ko' : heavy ? 'heavy' : 'hit')
        hitStop(ko ? 0.16 : heavy ? 0.1 : 0.06)
        shake(ko ? 0.5 : heavy ? 0.35 : 0.15)
        sendHit(netKey, damage, from, knock, heavy, fx, hitContext.ranged)
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  useEffect(() => {
    targets.add(target)
    return () => void targets.delete(target)
  }, [target])

  useFrame(({ camera }, delta) => {
    const g = ghosts.get(netKey)
    if (!g || !group.current) return
    const snap = g.snap
    // Glide toward the host's latest position (sent ~10 times a second)
    const goal = new THREE.Vector3(snap.x, snap.y, snap.z)
    if (g.fresh) {
      g.pos.copy(goal)
      g.yaw = snap.yaw
      g.fresh = false
    } else {
      const k = 1 - Math.exp(-12 * Math.min(delta, 0.1))
      g.pos.lerp(goal, k)
      let dy = snap.yaw - g.yaw
      dy = Math.atan2(Math.sin(dy), Math.cos(dy))
      g.yaw += dy * k
    }
    group.current.position.copy(g.pos)
    if (visual.current) visual.current.rotation.y = g.yaw
    target.position.copy(g.pos)
    action.current = snap.action
    if (ring.current) ring.current.visible = snap.hp > 0

    const s = st.current
    // The host's word on health wins over our guess (other players hit it too)
    if (snap.hp > 0 || s.predictedHp > 0) s.predictedHp = Math.min(s.predictedHp, snap.hp)
    if (snap.hp > s.predictedHp && performance.now() / 1000 - flashAt.current > 0.6) s.predictedHp = snap.hp
    if (snap.hp <= 0) targets.delete(target)
    // The elite marks: when it went down (Explosif's ring), enraged under 30%, a Blindé's armour
    const ei = eliteInfo.current
    if (snap.hp <= 0 && ei.diedAt === -Infinity) ei.diedAt = performance.now() / 1000
    ei.enraged = elite === 'enrage' && snap.hp > 0 && snap.hp < snap.max * ENRAGED_AT
    if (ei.armour && !snap.armour && snap.hp > 0) popup(g.pos.clone().setY(g.pos.y + 0.9), 'Armure brisée', 'status')
    ei.armour = !!snap.armour
    // Flash when someone else's hit lands
    if (snap.flashAt !== s.lastHostFlash) {
      if (s.lastHostFlash !== -Infinity && performance.now() / 1000 - flashAt.current > 0.2) flashAt.current = performance.now() / 1000
      s.lastHostFlash = snap.flashAt
    }

    const hp = Math.min(snap.hp, s.predictedHp)
    if (def.boss) reportBoss(netKey, def.name, def.bar, hp, snap.max)
    if (bar.current && fill.current) {
      bar.current.visible = !def.boss && hp > 0 && hp < snap.max
      bar.current.quaternion.copy(camera.quaternion)
      const f = hp / snap.max
      fill.current.scale.x = Math.max(0.001, f)
      fill.current.position.x = -(1 - f) * 0.4
    }
  })

  return (
    <group ref={group}>
      <group ref={visual} position-y={-centre}>
        <Character id={def.model} action={action} materials={def.materials} flashAt={flashAt} />
      </group>
      {def.trait === 'rally' && <RallyRing y={-centre} ring={ring} />}
      {elite && <EliteMarks elite={elite} centre={centre} size={size} info={eliteInfo} />}
      <group ref={bar} position-y={centre + 0.12} visible={false}>
        <mesh>
          <planeGeometry args={[0.84, 0.1]} />
          <meshBasicMaterial color="#1a1a1a" depthTest={false} transparent opacity={0.7} />
        </mesh>
        <mesh ref={fill} position-z={0.001}>
          <planeGeometry args={[0.8, 0.07]} />
          <meshBasicMaterial color={def.bar} depthTest={false} transparent />
        </mesh>
      </group>
    </group>
  )
}
