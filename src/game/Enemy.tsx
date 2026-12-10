import { useFrame } from '@react-three/fiber'
import { CapsuleCollider, RigidBody, type RapierRigidBody } from '@react-three/rapier'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { Character } from './character/Character'
import type { CharacterAction, CharacterId } from './character/characters'
import { targets, useCombat, type Target } from './combat'
import { hitStop, isFrozen, popup, sfx, shake } from './fx'
import { PLAYER } from './constants'
import { usePlayer } from './stats'
import { playerPosition } from './Player'

// A melee enemy: waits until the student comes close, chases them, punches when in reach,
// takes the student's punches, dies, and comes back after a while. Built on the shared Character,
// so every enemy type is just a model + stats (see ENEMY_TYPES).

export type EnemyType = {
  model: CharacterId
  hp: number
  attack: number
  speed: number // m/s when chasing
  sight: number // m: starts chasing when the student is this close
  name: string // shown in the DH popup when knocked out
  dropDH: [number, number] // DH dropped when knocked out (min, max)
  materials?: Parameters<typeof Character>[0]['materials']
}

export const ENEMY_TYPES = {
  // The Graded: students turned compliant by the Director, eyes glowing grid-blue (02_STORY.md)
  graded: {
    model: 'man-casual',
    name: 'Étudiant Graded',
    dropDH: [10, 20],
    hp: 40,
    attack: 10,
    speed: 3.4,
    sight: 14,
    materials: { Eyes: { color: '#7fd0ff', emissive: '#3fa9ff', emissiveIntensity: 4 } },
  },
  // A Graded hall monitor: tougher, hits harder, slower, pays more
  monitor: {
    model: 'man-shirt',
    name: 'Surveillant Graded',
    dropDH: [35, 60],
    hp: 110,
    attack: 16,
    speed: 3,
    sight: 16,
    materials: { Eyes: { color: '#ff9b9b', emissive: '#ff3b30', emissiveIntensity: 4 } },
  },
} satisfies Record<string, EnemyType>

const REACH = 1.4 // m: stops and punches from here
const WINDUP = 0.5 // s arm pulled back before the punch: the student's cue to step away
const PUNCH_TIME = WINDUP + 0.5 // whole attack, wind-up included
const PUNCH_IMPACT = WINDUP + 0.12 // when the fist lands
const COOLDOWN = 1.6 // s between attacks
const STAGGER = 0.4 // s stunned after being hit
const HEAVY_STAGGER = 0.8 // after the last hit of a combo
const RESPAWN = 20 // s after dying
const CENTRE = PLAYER.halfHeight + PLAYER.radius

const _to = new THREE.Vector3()
const _q = new THREE.Quaternion()

export function Enemy({ type, spawn }: { type: keyof typeof ENEMY_TYPES; spawn: [number, number, number] }) {
  const def: EnemyType = ENEMY_TYPES[type]
  const body = useRef<RapierRigidBody>(null)
  const visual = useRef<THREE.Group>(null)
  const bar = useRef<THREE.Group>(null)
  const fill = useRef<THREE.Mesh>(null)
  const action = useRef<CharacterAction>('idle')
  const flashAt = useRef(-Infinity)
  const s = useRef({ hp: def.hp, punchAt: -Infinity, landed: true, nextPunch: 0, staggerUntil: 0, knock: new THREE.Vector3(), diedAt: -Infinity })

  // Hittable by the student while alive
  const target = useMemo<Target>(
    () => ({
      position: new THREE.Vector3(...spawn),
      hit: (damage, from, knock, heavy) => {
        const st = s.current
        if (st.hp <= 0) return
        const now = performance.now() / 1000
        st.hp = Math.max(0, st.hp - damage)
        st.staggerUntil = now + (heavy ? HEAVY_STAGGER : STAGGER)
        st.punchAt = -Infinity // a hit interrupts his attack, even mid wind-up
        st.knock.subVectors(target.position, from).setY(0).normalize().multiplyScalar(knock)
        flashAt.current = now
        const ko = st.hp === 0
        popup(target.position, ko ? 'K.O.' : String(damage), ko ? 'ko' : heavy ? 'heavy' : 'hit')
        sfx(ko ? 'ko' : heavy ? 'heavy' : 'hit')
        hitStop(ko ? 0.16 : heavy ? 0.1 : 0.06)
        shake(ko ? 0.5 : heavy ? 0.35 : 0.15)
        if (ko) {
          st.diedAt = now
          st.knock.multiplyScalar(1.6)
          targets.delete(target)
          usePlayer.getState().earnDH(def.dropDH[0] + Math.random() * (def.dropDH[1] - def.dropDH[0]), def.name)
        }
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  useEffect(() => {
    targets.add(target)
    return () => void targets.delete(target)
  }, [target])

  useFrame(({ camera }, dt) => {
    const rb = body.current
    if (!rb) return
    const st = s.current
    const now = performance.now() / 1000
    const t = rb.translation()
    target.position.set(t.x, t.y, t.z)
    const v = rb.linvel()

    // Hit-stop: hold still for the frozen moment
    if (isFrozen()) {
      rb.setLinvel({ x: 0, y: v.y, z: 0 }, true)
      return
    }

    // Dead: thrown back as he falls, lie there, then come back at the spawn point
    if (st.hp <= 0) {
      action.current = 'death'
      st.knock.multiplyScalar(Math.exp(-6 * dt))
      rb.setLinvel({ x: st.knock.x, y: v.y, z: st.knock.z }, true)
      if (bar.current) bar.current.visible = false
      if (now - st.diedAt > RESPAWN) {
        st.hp = def.hp
        rb.setTranslation({ x: spawn[0], y: spawn[1], z: spawn[2] }, true)
        targets.add(target)
      }
      return
    }

    _to.subVectors(playerPosition, target.position).setY(0)
    const dist = _to.length()
    const sameLevel = Math.abs(playerPosition.y - t.y) < 1.5
    const punching = now - st.punchAt < PUNCH_TIME
    const staggered = now < st.staggerUntil
    let vx = 0
    let vz = 0

    if (staggered) {
      // Knocked back a little, slowing down
      vx = st.knock.x
      vz = st.knock.z
      st.knock.multiplyScalar(Math.exp(-10 * dt))
    } else if (punching) {
      // Land the punch if the student is still in reach
      // Land the punch if the student is still in reach; a short lunge with the swing
      const into = now - st.punchAt
      if (into >= WINDUP && into < PUNCH_IMPACT && dist > 0.9) {
        _to.divideScalar(dist || 1)
        vx = _to.x * 3
        vz = _to.z * 3
      }
      if (!st.landed && into >= PUNCH_IMPACT) {
        st.landed = true
        if (dist < REACH + 0.35 && sameLevel) {
          useCombat.getState().hurt(def.attack, target.position)
          hitStop(0.07)
        } else sfx('swing')
      }
    } else if (dist < REACH && sameLevel) {
      if (now >= st.nextPunch) {
        st.punchAt = now
        st.landed = false
        st.nextPunch = now + COOLDOWN + Math.random() * 0.6
        sfx('windup')
      }
    } else if (dist < def.sight && sameLevel) {
      _to.divideScalar(dist || 1)
      vx = _to.x * def.speed
      vz = _to.z * def.speed
    }
    rb.setLinvel({ x: vx, y: v.y, z: vz }, true)

    // Face the student while engaged
    if (visual.current && dist < def.sight && sameLevel && dist > 0.01) {
      _q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan2(playerPosition.x - t.x, playerPosition.z - t.z))
      visual.current.quaternion.slerp(_q, 1 - Math.exp(-10 * dt))
    }
    const into = now - st.punchAt
    action.current = into < WINDUP ? 'windup' : into < PUNCH_TIME ? 'punch' : staggered ? 'idle' : Math.hypot(vx, vz) > 0.5 && !staggered ? (def.speed > 4 ? 'run' : 'walk') : 'idle'

    // Health bar over the head, facing the camera, only once hurt
    if (bar.current && fill.current) {
      bar.current.visible = st.hp < def.hp
      bar.current.quaternion.copy(camera.quaternion)
      const f = st.hp / def.hp
      fill.current.scale.x = Math.max(0.001, f)
      fill.current.position.x = -(1 - f) * 0.4
    }
  })

  return (
    <RigidBody ref={body} position={spawn} colliders={false} enabledRotations={[false, false, false]} friction={0} canSleep={false}>
      <CapsuleCollider args={[PLAYER.halfHeight, PLAYER.radius]} />
      <group ref={visual} position-y={-CENTRE}>
        <Character id={def.model} action={action} materials={def.materials} flashAt={flashAt} />
      </group>
      <group ref={bar} position-y={CENTRE + 0.12} visible={false}>
        <mesh>
          <planeGeometry args={[0.84, 0.1]} />
          <meshBasicMaterial color="#1a1a1a" depthTest={false} transparent opacity={0.7} />
        </mesh>
        <mesh ref={fill} position-z={0.001}>
          <planeGeometry args={[0.8, 0.07]} />
          <meshBasicMaterial color="#e0413a" depthTest={false} transparent />
        </mesh>
      </group>
    </RigidBody>
  )
}
