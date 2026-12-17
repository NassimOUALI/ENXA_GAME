import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { CapsuleCollider, RigidBody, useRapier, type RapierRigidBody } from '@react-three/rapier'
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { Character } from './character/Character'
import { CHARACTERS, type CharacterAction, type CharacterId } from './character/characters'
import { targets, type Target } from './combat'
import { enemyHitHandlers, hostEnemies, hurtPlayer, hurtPlayersNear, nearestFoe } from './coop'
import { online, send } from './net'
import { hitStop, isFrozen, popup, sfx, shake, timeScale } from './fx'
import { playerPosition } from './Player'
import { worldPaused } from './pause'
import { PLAYER } from './constants'
import { usePlayer } from './stats'
import { countKO } from './run'
import { CIRCLE, leaveAttack, mayAttack } from './attackSlots'
import { reportBoss, throwShot, type ShotKind } from './projectiles'
import { FX_LABELS, fxValue, hasStatus, HOLDS, type EnemyStatus } from './effects'
import { bossBeaten } from './progress'

// A melee enemy: waits until the student comes close, chases them, punches when in reach,
// takes the student's punches, dies, and comes back after a while. Built on the shared Character,
// so every enemy type is just a model + stats (see ENEMY_TYPES).

export type EnemyType = {
  level: number // 1-5
  bar: string // health bar colour
  model: CharacterId
  hp: number
  attack: number
  speed: number // m/s when chasing
  sight: number // m: starts chasing when the student is this close
  name: string // shown in the DH popup when knocked out
  dropDH: [number, number] // DH dropped when knocked out (min, max)
  materials?: Parameters<typeof Character>[0]['materials']
  /** Bosses: what they throw, how often (s), from how far (m, min and max), and how hard */
  boss?: { shot: ShotKind; every: number; min: number; max: number; damage: number }
  /**
   * Its own trick (regular enemies):
   *  - rally: enemies near it are faster and hit harder (an orange ring on the ground)
   *  - guard: blocks most of a hit from the front, unless it's a heavy hit or it is attacking
   *  - ranged: keeps its distance and throws flasks that land on a circle
   *  - charge: winds up, then rushes straight ahead; dazed if it runs into a wall
   */
  trait?: 'rally' | 'guard' | 'ranged' | 'charge'
}

const eyes = (color: string, glow: string) => ({ Eyes: { color, emissive: glow, emissiveIntensity: 4 } })

/** Five levels of Graded (people the Director turned compliant, 02_STORY.md), weakest first */
export const ENEMY_TYPES = {
  // 1: a student, grid-blue eyes
  graded: { level: 1, bar: '#e0413a', model: 'man-casual', name: 'Étudiant Graded', dropDH: [10, 20], hp: 40, attack: 8, speed: 3.3, sight: 14, materials: eyes('#7fd0ff', '#3fa9ff') },
  // 2: a class delegate: quicker, a little tougher
  delegate: { level: 2, bar: '#ff9f0a', model: 'man-delegate', name: 'Délégué Graded', dropDH: [18, 30], hp: 70, attack: 11, speed: 3.8, sight: 16, materials: eyes('#ffd08a', '#ff9f0a'), trait: 'rally' },
  // 3: a hall monitor: tough, hits hard, slower
  monitor: { level: 3, bar: '#ff453a', model: 'man-shirt', name: 'Surveillant Graded', dropDH: [35, 60], hp: 110, attack: 15, speed: 3.1, sight: 16, materials: eyes('#ff9b9b', '#ff3b30'), trait: 'guard' },
  // 4: a lab assistant: fast and tough
  assistant: { level: 4, bar: '#bf5af2', model: 'man-labcoat', name: 'Assistant Graded', dropDH: [60, 90], hp: 170, attack: 19, speed: 3.9, sight: 18, materials: eyes('#e3b6ff', '#bf5af2'), trait: 'ranged' },
  // 5: a head of department: a wall of health, crushing hits
  head: { level: 5, bar: '#ffd60a', model: 'man-boss', name: 'Chef de département Graded', dropDH: [120, 180], hp: 280, attack: 26, speed: 3.4, sight: 20, materials: eyes('#fff2a8', '#ffd60a'), trait: 'charge' },
  // Bosses (every 5 waves): three teachers, all fictional, a head taller than anyone, who throw things
  // computer science: volleys of pull requests flying straight
  'boss-info': { level: 6, bar: '#30d158', model: 'prof-info', name: "Prof d'Informatique", dropDH: [350, 450], hp: 900, attack: 28, speed: 3.0, sight: 300, materials: eyes('#b6ffc8', '#30d158'), boss: { shot: 'pr', every: 2.4, min: 4, max: 26, damage: 12 } },
  // mechanics: heavy gears rolling along the ground, bouncing off walls
  'boss-meca': { level: 6, bar: '#ff9f0a', model: 'prof-meca', name: 'Prof de Mécanique', dropDH: [380, 480], hp: 1100, attack: 32, speed: 2.7, sight: 300, materials: eyes('#ffd9a0', '#ff9f0a'), boss: { shot: 'gear', every: 3.0, min: 5, max: 28, damage: 20 } },
  // project management: reports thrown high, landing on a red circle
  'boss-gestion': { level: 6, bar: '#ff375f', model: 'prof-gestion', name: 'Prof de Gestion', dropDH: [360, 460], hp: 1000, attack: 30, speed: 2.9, sight: 300, materials: eyes('#ffb3c4', '#ff375f'), boss: { shot: 'report', every: 2.2, min: 5, max: 24, damage: 22 } },
} satisfies Record<string, EnemyType>

/** The three bosses, in the order they first come (waves 5, 10, 15) */
export const BOSSES: EnemyKind[] = ['boss-info', 'boss-meca', 'boss-gestion']

/** Every enemy past wave 5 gets stronger: +5% health and attack per wave, at most x2.5 (wave 10: x1.25, wave 20: x1.75, wave 35 on: x2.5) */
export const MAX_WAVE_BUFF = 2.5
export function waveBuff(wave: number) {
  return Math.min(MAX_WAVE_BUFF, 1 + 0.05 * Math.max(0, wave - 5))
}
/** How much bigger than a student this enemy is (bosses: ~1.46) */
export function enemyScale(kind: EnemyKind) {
  return CHARACTERS[ENEMY_TYPES[kind].model].height / 1.78
}

export type EnemyKind = keyof typeof ENEMY_TYPES

const REACH = 1.4 // m: stops and punches from here
const WINDUP = 0.5 // s arm pulled back before the punch: the student's cue to step away
const PUNCH_TIME = WINDUP + 0.5 // whole attack, wind-up included
const PUNCH_IMPACT = WINDUP + 0.12 // when the fist lands
const COOLDOWN = 1.6 // s between attacks
const STAGGER = 0.4 // s stunned after being hit
const HEAVY_STAGGER = 0.8 // after the last hit of a combo
const RESPAWN = 20 // s after dying
const THROW_WINDUP = 0.6 // s a boss holds the throw back (the cue to move)
const THROW_TIME = THROW_WINDUP + 0.45
const CENTRE = PLAYER.halfHeight + PLAYER.radius
/** A wave enemy farther than this (m) jogs in this many times faster, so a wave doesn't take half a minute to arrive */
const CATCH_UP_FROM = 25
const CATCH_UP = 2
/** s chasing without getting any closer before a wave enemy is put back at a spawn point */
const STUCK_TIME = 6
// Steering round walls while chasing: how often it looks ahead, how far, and the angles it tries
// (either side of the straight line, its own side first)
const STEER_EVERY = 0.2
const STEER_LOOK = 3.5
const STEER_ANGLES = [35, 70, 105, 140].map(THREE.MathUtils.degToRad)
/** m it must get closer to count as progress */
const PROGRESS = 0.75
/** m below where it came in: it fell through the floor */
const FALL_LIMIT = 12
/** Bosses shrug statuses off faster: stun, shock, knockdown and freeze last this share of the time */
const BOSS_HOLD = 0.35
/** s between two turns of a confused enemy */
const CONFUSED_TURN = 0.9
// Délégué: how far its rally reaches, and how much it adds (speed and attack)
export const RALLY_RADIUS = 7
const RALLY_BOOST = 1.2
// Surveillant: hits from within this angle of where it faces are blocked, and it takes this share
const GUARD_COS = Math.cos(THREE.MathUtils.degToRad(65))
const GUARD_TAKEN = 0.25
// Assistant: throws a flask every few seconds from this far, and tries to stay about KEEP away
const FLASK = { shot: 'flask' as ShotKind, every: 3.2, min: 5, max: 15, damage: 12 }
const RANGED_KEEP = 9
const RANGED_CLOSE = 4 // closer than this, it fights with its fists
// Chef de département: the charge
const CHARGE_EVERY = 7 // s between two charges
const CHARGE_MIN = 5 // m: starts a charge from between these distances
const CHARGE_MAX = 15
const CHARGE_WINDUP = 0.8 // s standing, aiming (the cue to step aside)
const CHARGE_TIME = 0.9 // s rushing
const CHARGE_SPEED = 13
const CHARGE_DAMAGE = 1.4 // x its attack
const CHARGE_KNOCK = 11
const CHARGE_DAZE = 1.6 // s dazed after running into a wall
/** Where each living Délégué is (their rally) */
const rallies = new Map<number, THREE.Vector3>()
/** Whether a Surveillant facing `yaw` at `at` blocks a hit coming from `from` (shared with the co-op copy) */
export function guardBlocks(kind: EnemyKind, yaw: number, at: THREE.Vector3, from: THREE.Vector3, heavy: boolean, action: CharacterAction) {
  if ((ENEMY_TYPES[kind] as EnemyType).trait !== 'guard' || heavy) return false
  if (action === 'windup' || action === 'punch' || action === 'death') return false
  const dx = from.x - at.x
  const dz = from.z - at.z
  const d = Math.hypot(dx, dz) || 1
  return (Math.sin(yaw) * dx + Math.cos(yaw) * dz) / d > GUARD_COS
}
/** The orange ring under a Délégué: how far its rally reaches */
export function RallyRing({ y, ring }: { y: number; ring?: React.Ref<THREE.Mesh> }) {
  return (
    <mesh ref={ring} rotation-x={-Math.PI / 2} position-y={y + 0.06} renderOrder={1}>
      <ringGeometry args={[RALLY_RADIUS - 0.12, RALLY_RADIUS, 72]} />
      <meshBasicMaterial color="#ff9f0a" transparent opacity={0.28} depthWrite={false} side={THREE.DoubleSide} />
    </mesh>
  )
}

// Elites (from wave 6, about 1 regular enemy in 10, never a teacher; Waves picks them): one
// modifier each, shown by a glow in its colour and its name over its head. 2.5 times the health,
// 3 times the DH.
export const ELITES = {
  rapide: { name: 'Rapide', color: '#64d2ff' }, // 40% faster
  blinde: { name: 'Blindé', color: '#d8e2ec' }, // half damage until its armour breaks
  explosif: { name: 'Explosif', color: '#ff7a1a' }, // blows up a moment after its K.O.
  vampire: { name: 'Vampire', color: '#bf5af2' }, // heals when it hits
  enrage: { name: 'Enragé', color: '#ff3b30' }, // hits faster when nearly down
} as const
export type EliteMod = keyof typeof ELITES
export const ELITE_IDS = Object.keys(ELITES) as EliteMod[]
export const ELITE_FROM_WAVE = 6
export const ELITE_CHANCE = 0.1
const ELITE_HP = 2.5
const ELITE_DH = 3
const RAPIDE_SPEED = 1.4
// Blindé: takes this share of each blow, until armor_break (an item) or this many hits break the armour
export const ARMOUR_TAKEN = 0.5
const ARMOUR_HITS = 5
// Explosif: goes off this long after its K.O., hurting every student this close (x its attack)
export const BLAST_DELAY = 1.5
const BLAST_RADIUS = 3
const BLAST_DAMAGE = 1.5
// Vampire: each blow that lands gives it back this share of its full health
const VAMPIRE_HEAL = 0.1
// Enragé: under this share of its health, its attacks come round this much sooner
export const ENRAGED_AT = 0.3
const ENRAGED_COOLDOWN = 0.4

/** What the elite marks need each frame: when it went down (-Infinity: standing), and its state */
export type EliteInfo = { diedAt: number; enraged: boolean; armour: boolean }

/** An elite's glow, name and (Explosif) the red ring that grows until it goes off; also on the co-op copies */
export function EliteMarks({ elite, centre, size, info }: { elite: EliteMod; centre: number; size: number; info: RefObject<EliteInfo> }) {
  const { name, color } = ELITES[elite]
  const aura = useRef<THREE.Mesh>(null)
  const floor = useRef<THREE.Mesh>(null)
  const blast = useRef<THREE.Group>(null)
  const tag = useRef<HTMLDivElement>(null)
  const boomed = useRef(false)
  useFrame(() => {
    const i = info.current
    const now = performance.now() / 1000
    const down = i.diedAt > -Infinity
    if (aura.current && floor.current) {
      aura.current.visible = floor.current.visible = !down
      // a slow pulse, a fast one when enraged
      ;(aura.current.material as THREE.MeshBasicMaterial).opacity = 0.28 + 0.12 * Math.sin(now * (i.enraged ? 14 : 4))
    }
    if (tag.current) {
      tag.current.style.display = down ? 'none' : ''
      tag.current.textContent = elite === 'blinde' && !i.armour ? 'Blindé · brisé' : i.enraged ? 'Enragé !' : name
    }
    // The blast's telegraph: a red ring growing to its full reach, then the bang
    if (blast.current) {
      const k = down ? (now - i.diedAt) / BLAST_DELAY : 0
      blast.current.visible = down && k < 1
      blast.current.scale.setScalar(Math.max(0.01, k) * BLAST_RADIUS)
      if (!down) boomed.current = false
      else if (k >= 1 && !boomed.current) {
        boomed.current = true
        const at = blast.current.getWorldPosition(new THREE.Vector3())
        popup(at.clone().setY(at.y + 1), 'BOUM', 'ko')
        sfx('ko')
        if (at.distanceTo(playerPosition) < BLAST_RADIUS * 3) shake(0.5)
      }
    }
  })
  return (
    <>
      <mesh ref={aura} position-y={0.05 * size} scale={size}>
        <capsuleGeometry args={[PLAYER.radius * 1.5, PLAYER.halfHeight * 2 + 0.1, 4, 14]} />
        <meshBasicMaterial color={color} transparent opacity={0.3} blending={THREE.AdditiveBlending} depthWrite={false} side={THREE.BackSide} />
      </mesh>
      <mesh ref={floor} rotation-x={-Math.PI / 2} position-y={-centre + 0.05}>
        <circleGeometry args={[0.75 * size, 32]} />
        <meshBasicMaterial color={color} transparent opacity={0.35} depthWrite={false} />
      </mesh>
      {elite === 'explosif' && (
        <group ref={blast} position-y={-centre + 0.07} visible={false}>
          <mesh rotation-x={-Math.PI / 2} renderOrder={1}>
            <ringGeometry args={[0.9, 1, 64]} />
            <meshBasicMaterial color="#ff3b30" transparent opacity={0.85} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} renderOrder={1}>
            <circleGeometry args={[0.9, 64]} />
            <meshBasicMaterial color="#ff3b30" transparent opacity={0.22} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
        </group>
      )}
      <Html position={[0, centre + 0.45, 0]} center zIndexRange={[4, 0]}>
        <div ref={tag} className="name-tag" style={{ color, borderColor: color, border: `1px solid ${color}` }}>
          {name}
        </div>
      </Html>
    </>
  )
}

let enemyIds = 0
const devEnemies = new Map<number, React.RefObject<RapierRigidBody | null>>()
if (import.meta.env.DEV) (window as unknown as { __enemies: unknown }).__enemies = devEnemies

const _to = new THREE.Vector3()
const _q = new THREE.Quaternion()
const yawOf = (q: THREE.Quaternion) => 2 * Math.atan2(q.y, q.w)

type EnemyProps = {
  type: EnemyKind
  spawn: [number, number, number]
  /** Wave enemies: always chase the student, never come back; called a few seconds after the K.O. */
  onGone?: () => void
  /** Co-op: its id for the other players (the host shares its enemies) */
  netKey?: number
  /** Health and attack multiplier (waveBuff); a little faster too */
  buff?: number
  /** Wave enemies: a new place to come in from, when this one is stuck or fell under the map */
  relocate?: (stuckAt: { x: number; z: number }) => [number, number, number]
  /** An elite's modifier (Waves picks them) */
  elite?: EliteMod
}

export function Enemy({ type, spawn, onGone, netKey, buff = 1, relocate, elite }: EnemyProps) {
  const sight = onGone ? 400 : ENEMY_TYPES[type].sight
  const goneRef = useRef(onGone)
  goneRef.current = onGone
  const def: EnemyType = ENEMY_TYPES[type]
  // What it throws: a boss's own throw, or an Assistant's flasks
  const thrower = def.boss ?? (def.trait === 'ranged' ? FLASK : undefined)
  const maxHp = Math.round(def.hp * buff * (elite ? ELITE_HP : 1))
  const attack = Math.round(def.attack * buff)
  const baseSpeed = def.speed * Math.min(1.25, 1 + (buff - 1) / 8) * (elite === 'rapide' ? RAPIDE_SPEED : 1)
  const size = enemyScale(type)
  const centre = CENTRE * size
  const reach = REACH * size
  const body = useRef<RapierRigidBody>(null)
  const visual = useRef<THREE.Group>(null)
  const bar = useRef<THREE.Group>(null)
  const fill = useRef<THREE.Mesh>(null)
  const ring = useRef<THREE.Mesh>(null)
  const action = useRef<CharacterAction>('idle')
  const flashAt = useRef(-Infinity)
  const id = useMemo(() => ++enemyIds, [])
  const eliteInfo = useRef<EliteInfo>({ diedAt: -Infinity, enraged: false, armour: elite === 'blinde' })
  const { world, rapier } = useRapier()
  // The angle to turn from (dx, dz) so the next `look` metres are clear, 0 when the way is open.
  // Two rays, one at each shoulder, so it doesn't clip a corner; enemies and students don't count.
  const steerAround = (from: { x: number; y: number; z: number }, dx: number, dz: number, look: number, half: number, side: number) => {
    if (look <= 0.5) return 0
    const flags = rapier.QueryFilterFlags.EXCLUDE_DYNAMIC | rapier.QueryFilterFlags.EXCLUDE_KINEMATIC | rapier.QueryFilterFlags.EXCLUDE_SENSORS
    const clear = (a: number) => {
      const x = dx * Math.cos(a) - dz * Math.sin(a)
      const z = dx * Math.sin(a) + dz * Math.cos(a)
      for (const o of [-half, half]) {
        const ray = new rapier.Ray({ x: from.x - z * o, y: from.y, z: from.z + x * o }, { x, y: 0, z })
        if (world.castRay(ray, look, true, flags)) return false
      }
      return true
    }
    if (clear(0)) return 0
    for (const a of STEER_ANGLES) {
      if (clear(a * side)) return a * side
      if (clear(-a * side)) return -a * side
    }
    return Math.PI // boxed in: back off
  }
  // best / progressAt: the closest it got to its student, and when (stuck check); circleDir: which
  // way it goes round the student while waiting for its turn
  // fx: statuses on it (until when, strength); dotBy: who infected it (the K.O. reward)
  const fx = useRef(new Map<EnemyStatus, { until: number; v: number }>())
  const s = useRef({ dotAt: 0, dotBy: undefined as string | undefined, wander: new THREE.Vector3(), wanderAt: 0, best: Infinity, progressAt: performance.now() / 1000, circleDir: Math.random() < 0.5 ? -1 : 1, hp: maxHp, throwAt: -Infinity, thrown: true, nextThrow: performance.now() / 1000 + 2.5, punchAt: -Infinity, landed: true, nextPunch: 0, staggerUntil: 0, knock: new THREE.Vector3(), diedAt: -Infinity, gone: false, chargeAt: -Infinity, nextCharge: performance.now() / 1000 + 3 + Math.random() * 3, chargeHit: false, chargeDir: new THREE.Vector3(), rallied: false, armourHits: 0, blasted: false, steerAt: Math.random() * STEER_EVERY, steer: 0, steerSide: Math.random() < 0.5 ? -1 : 1 })

  // Hittable by the student while alive
  const target = useMemo<Target>(
    () => ({
      position: new THREE.Vector3(...spawn),
      hit: (damage, from, knock, heavy, by, newFx, crit) => {
        const st = s.current
        if (st.hp <= 0) return
        const now = performance.now() / 1000
        // Statuses from the blow or the item: bosses get out of the holding ones quicker
        for (const f of newFx ?? []) {
          const d = f.d * (def.boss && HOLDS.has(f.s) ? BOSS_HOLD : 1)
          const was = fx.current.get(f.s)
          fx.current.set(f.s, { until: Math.max(was?.until ?? 0, now + d), v: fxValue(f.s, f.v) ?? 0 })
          if (f.s === 'dot') st.dotBy = by
          popup(target.position.clone().setY(target.position.y + 0.6), FX_LABELS[f.s], 'status')
        }
        // Only statuses (an item), or nothing left to do
        if (damage <= 0) return
        // A Surveillant facing the blow takes only a little of it, and doesn't flinch
        const q = visual.current?.quaternion
        if (knock > 0 && q && now >= st.staggerUntil && guardBlocks(type, yawOf(q), target.position, from, heavy, action.current)) {
          damage = Math.max(1, Math.round(damage * GUARD_TAKEN))
          knock = 0
          popup(target.position.clone().setY(target.position.y + 0.6), 'Bloqué', 'status')
        }
        // Rushing at full speed, a Chef de département doesn't stop for a hit
        if (now - st.chargeAt >= CHARGE_WINDUP && now - st.chargeAt < CHARGE_WINDUP + CHARGE_TIME) knock = 0
        // Armour broken, defense lowered: it takes more
        for (const k of ['armor_break', 'weak'] as const) {
          const f = fx.current.get(k)
          if (f && f.until > now) damage = Math.round(damage * (1 + f.v / 100))
        }
        // A Blindé elite takes half of it, until armor_break or a few hits break its armour
        const ei = eliteInfo.current
        if (ei.armour) {
          if ((fx.current.get('armor_break')?.until ?? 0) > now) ei.armour = false
          else {
            damage = Math.max(1, Math.round(damage * ARMOUR_TAKEN))
            if (++st.armourHits >= ARMOUR_HITS) ei.armour = false
          }
          if (!ei.armour) {
            popup(target.position.clone().setY(target.position.y + 0.9), 'Armure brisée', 'status')
            sfx('heavy')
          }
        }
        st.hp = Math.max(0, st.hp - damage)
        // A tick of damage over time (knock 0) doesn't stop it in its tracks
        if (knock > 0) {
          st.staggerUntil = now + (heavy ? HEAVY_STAGGER : STAGGER)
          st.punchAt = -Infinity // a hit interrupts his attack, even mid wind-up
          if (now - st.chargeAt < CHARGE_WINDUP) st.chargeAt = -Infinity // and a charge being aimed
          st.knock.subVectors(target.position, from).setY(0).normalize().multiplyScalar(knock)
        }
        flashAt.current = now
        const ko = st.hp === 0
        popup(target.position, ko ? 'K.O.' : crit ? `${damage}!` : String(damage), ko ? 'ko' : crit ? 'crit' : heavy ? 'heavy' : 'hit')
        sfx(ko ? 'ko' : heavy || crit ? 'heavy' : 'hit')
        // Another player's hit (co-op): no freeze or shake on this screen
        if (!by && knock > 0) {
          hitStop(ko ? 0.16 : heavy ? 0.1 : 0.06)
          shake(ko ? 0.5 : heavy ? 0.35 : 0.15)
        }
        if (ko) {
          st.diedAt = now
          eliteInfo.current.diedAt = now
          st.knock.multiplyScalar(1.6)
          targets.delete(target)
          leaveAttack(id)
          rallies.delete(id)
          fx.current.clear()
          // A teacher beaten: their filière opens (shop and Imprimerie weapons)
          if (def.boss) bossBeaten(type)
          // The K.O. reward goes to whoever landed it
          const dh = Math.min(1500, Math.round((def.dropDH[0] + Math.random() * (def.dropDH[1] - def.dropDH[0])) * buff * (elite ? ELITE_DH : 1)))
          if (by) send({ t: 'ko', to: by, dh, name: def.name })
          else {
            usePlayer.getState().earnDH(dh, def.name)
            countKO()
          }
        }
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  // Dev only: each enemy's body, for test scripts (window.__enemies)
  useEffect(() => {
    if (!import.meta.env.DEV) return
    devEnemies.set(id, body)
    return () => void devEnemies.delete(id)
  }, [id])
  useEffect(() => {
    targets.add(target)
    if (netKey !== undefined) enemyHitHandlers.set(netKey, (d, from, knock, heavy, by, fx) => target.hit(d, from, knock, heavy, by, fx))
    return () => {
      targets.delete(target)
      leaveAttack(id)
      rallies.delete(id)
      if (netKey !== undefined) {
        enemyHitHandlers.delete(netKey)
        hostEnemies.delete(netKey)
      }
    }
  }, [target, netKey, id])

  // Co-op host: what the others should see of this enemy
  const publish = () => {
    if (netKey === undefined || !online()) return
    const t = target.position
    const q = visual.current?.quaternion
    hostEnemies.set(netKey, { kind: type, x: t.x, y: t.y, z: t.z, yaw: q ? yawOf(q) : 0, action: action.current, hp: s.current.hp, max: maxHp, flashAt: flashAt.current, elite, armour: eliteInfo.current.armour })
  }

  useFrame(({ camera }, dt) => {
    const rb = body.current
    if (!rb) return
    const st = s.current
    if (ring.current) ring.current.visible = st.hp > 0
    const now = performance.now() / 1000
    const t = rb.translation()
    target.position.set(t.x, t.y, t.z)
    const v = rb.linvel()

    // Hit-stop, or a menu open in solo: hold still
    if (isFrozen() || worldPaused()) {
      rb.setLinvel({ x: 0, y: v.y, z: 0 }, true)
      return
    }

    // Dead: thrown back as he falls, lie there, then come back at the spawn point
    if (st.hp <= 0) {
      action.current = 'death'
      publish()
      st.knock.multiplyScalar(Math.exp(-6 * dt))
      rb.setLinvel({ x: st.knock.x, y: v.y, z: st.knock.z }, true)
      if (bar.current) bar.current.visible = false
      // An Explosif elite goes off a moment after its K.O. (EliteMarks shows the ring growing)
      if (elite === 'explosif' && !st.blasted && now - st.diedAt >= BLAST_DELAY) {
        st.blasted = true
        hurtPlayersNear(target.position, BLAST_RADIUS, Math.round(attack * BLAST_DAMAGE), type)
      }
      if (goneRef.current) {
        if (now - st.diedAt > 3.5 && !st.gone) {
          st.gone = true
          goneRef.current()
        }
        return
      }
      if (now - st.diedAt > RESPAWN) {
        st.hp = maxHp
        st.diedAt = -Infinity
        eliteInfo.current.diedAt = -Infinity
        rb.setTranslation({ x: spawn[0], y: spawn[1], z: spawn[2] }, true)
        targets.add(target)
      }
      return
    }

    // Goes for the nearest player (in co-op, maybe someone else's student)
    const foe = nearestFoe(target.position)
    const foePos = foe.position
    _to.subVectors(foePos, target.position).setY(0)
    const dist = _to.length()
    const sameLevel = Math.abs(foePos.y - t.y) < 1.5
    // Statuses: held (stun, shock, knockdown, freeze), rooted, slowed, confused, infected
    const on = (k: EnemyStatus) => {
      const f = fx.current.get(k)
      if (f && f.until <= now) fx.current.delete(k)
      return f && f.until > now ? f : null
    }
    const held = on('stun') || on('shock') || on('knockdown') || on('freeze')
    const rooted = !!on('root')
    const confused = !!on('confused')
    const slow = on('slow')
    const dot = on('dot')
    if (dot && now - st.dotAt >= 1) {
      st.dotAt = now
      target.hit(Math.round(dot.v), target.position, 0, false, st.dotBy)
      if (st.hp <= 0) return
    }
    // A Délégué rallies those round it; one near another Délégué gets the rally too
    if (def.trait === 'rally') rallies.set(id, target.position)
    let rallied = false
    for (const [k, p] of rallies) if (k !== id && p.distanceToSquared(target.position) < RALLY_RADIUS * RALLY_RADIUS) rallied = true
    if (rallied && !st.rallied) popup(target.position.clone().setY(target.position.y + 0.8), 'Motivé', 'status')
    st.rallied = rallied
    const boost = rallied ? RALLY_BOOST : 1
    // An Enragé elite nearly down: its attacks come round much sooner
    const enraged = elite === 'enrage' && st.hp < maxHp * ENRAGED_AT
    if (enraged && !eliteInfo.current.enraged) popup(target.position.clone().setY(target.position.y + 0.9), 'Enragé !', 'status')
    eliteInfo.current.enraged = enraged
    const rest = enraged ? ENRAGED_COOLDOWN : 1
    // A Vampire elite: a blow that lands gives it some health back
    const drink = () => {
      if (elite !== 'vampire' || st.hp >= maxHp) return
      const heal = Math.min(maxHp - st.hp, Math.round(maxHp * VAMPIRE_HEAL))
      st.hp += heal
      popup(target.position.clone().setY(target.position.y + 0.9), `+${heal}`, 'status')
    }
    const hitFor = Math.round(attack * boost)
    const speed = baseSpeed * boost * (slow ? Math.max(0.2, 1 - slow.v / 100) : 1)
    const punching = !held && now - st.punchAt < PUNCH_TIME
    const throwing = !held && !!thrower && now - st.throwAt < THROW_TIME
    const chargeFor = now - st.chargeAt
    const charging = !held && chargeFor < CHARGE_WINDUP + CHARGE_TIME
    const staggered = now < st.staggerUntil || !!held
    // The Cheat Sheet's aggro_up: every Graded comes for our student at once, and hits sooner
    const aggro = foe.id === null && hasStatus('aggro_up')
    // Only a few go for the same student at once; the others wait their turn (bosses never wait)
    const attacker = !!def.boss || aggro || mayAttack(id, foe.id ?? '', dist, now, punching)
    let vx = 0
    let vz = 0

    if (staggered) {
      // Knocked back a little, slowing down
      vx = st.knock.x
      vz = st.knock.z
      st.knock.multiplyScalar(Math.exp(-10 * dt))
    } else if (confused) {
      // Wanders about, attacking no one
      if (now >= st.wanderAt) {
        st.wanderAt = now + CONFUSED_TURN
        const a = Math.random() * Math.PI * 2
        st.wander.set(Math.sin(a), 0, Math.cos(a))
      }
      vx = st.wander.x * speed * 0.6
      vz = st.wander.z * speed * 0.6
    } else if (charging) {
      if (chargeFor < CHARGE_WINDUP) {
        // Aiming: stands still, turned toward the student; the way it will go is set at the end
        _to.divideScalar(dist || 1)
        st.chargeDir.set(_to.x, 0, _to.z)
      } else {
        vx = st.chargeDir.x * CHARGE_SPEED
        vz = st.chargeDir.z * CHARGE_SPEED
        // Runs into the student: a big blow, thrown back hard
        if (!st.chargeHit && dist < reach + 0.4 && sameLevel) {
          st.chargeHit = true
          hurtPlayer(foe.id, Math.round(hitFor * CHARGE_DAMAGE), target.position, type, CHARGE_KNOCK)
          drink()
          if (foe.id === null) {
            hitStop(0.1)
            shake(0.5)
          }
        }
        // Runs into a wall: dazed for a moment, an opening to hit it
        if (chargeFor > CHARGE_WINDUP + 0.15 && Math.hypot(v.x, v.z) < CHARGE_SPEED * 0.3) {
          st.chargeAt = -Infinity
          fx.current.set('stun', { until: now + CHARGE_DAZE, v: 0 })
          popup(target.position.clone().setY(target.position.y + 0.8), 'Sonné', 'status')
          sfx('heavy')
          if (dist < 15) shake(0.3)
          vx = vz = 0
        }
      }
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
        if (dist < reach + 0.35 && sameLevel) {
          hurtPlayer(foe.id, hitFor, target.position, type)
          drink()
          if (foe.id === null) hitStop(0.07)
        } else sfx('swing')
      }
    } else if (throwing) {
      // A boss's throw: stands still, holds it back, then lets go at the student
      if (!st.thrown && now - st.throwAt >= THROW_WINDUP && thrower) {
        st.thrown = true
        _to.divideScalar(dist || 1)
        const hand: [number, number, number] = [t.x + _to.x * 0.6 * size, t.y + 0.8 * size, t.z + _to.z * 0.6 * size]
        throwShot(thrower.shot, hand, [foePos.x, foePos.y, foePos.z], Math.round(thrower.damage * buff * boost))
      }
    } else if (thrower && now >= st.nextThrow && dist > thrower.min && dist < thrower.max && Math.abs(foePos.y - t.y) < 3) {
      st.throwAt = now
      st.thrown = false
      st.nextThrow = now + thrower.every * (0.8 + Math.random() * 0.4) * rest
      sfx('windup')
    } else if (def.trait === 'charge' && now >= st.nextCharge && dist > CHARGE_MIN && dist < CHARGE_MAX && sameLevel) {
      st.chargeAt = now
      st.chargeHit = false
      st.nextCharge = now + CHARGE_EVERY * (0.8 + Math.random() * 0.4) * rest
      popup(target.position.clone().setY(target.position.y + 1.1 * size), '!', 'status')
      sfx('windup')
    } else if (def.trait === 'ranged' && dist > RANGED_CLOSE && dist < thrower!.max + 4 && sameLevel) {
      // An Assistant keeps its distance between throws, sidestepping
      _to.divideScalar(dist || 1)
      const out = THREE.MathUtils.clamp((RANGED_KEEP - dist) * 0.6, -1, 1)
      vx = (-_to.z * st.circleDir * 0.45 - _to.x * out) * speed
      vz = (_to.x * st.circleDir * 0.45 - _to.z * out) * speed
    } else if (!attacker && dist < CIRCLE + 1 && sameLevel) {
      // Waiting for a turn: walk round the student, keeping to the ring
      _to.divideScalar(dist || 1)
      const out = THREE.MathUtils.clamp((CIRCLE - dist) * 1.5, -1, 1) // > 0: too close, step back
      vx = (-_to.z * st.circleDir * 0.5 - _to.x * out) * speed
      vz = (_to.x * st.circleDir * 0.5 - _to.z * out) * speed
    } else if (dist < reach && sameLevel) {
      if (now >= st.nextPunch) {
        st.punchAt = now
        st.landed = false
        st.nextPunch = now + (COOLDOWN + Math.random() * 0.6) * (aggro ? 0.6 : 1) * rest
        sfx('windup')
      }
    } else if (dist < sight && sameLevel) {
      _to.divideScalar(dist || 1)
      const pace = onGone && dist > CATCH_UP_FROM ? speed * CATCH_UP : speed
      // A wall between it and the student: go round it, not into it
      if (now >= st.steerAt) {
        st.steerAt = now + STEER_EVERY
        st.steer = steerAround(t, _to.x, _to.z, Math.min(STEER_LOOK, dist - 1), PLAYER.radius * size, st.steerSide)
        if (st.steer !== 0) st.steerSide = Math.sign(st.steer)
      }
      const c = Math.cos(st.steer)
      const sn = Math.sin(st.steer)
      vx = (_to.x * c - _to.z * sn) * pace
      vz = (_to.x * sn + _to.z * c) * pace
    }
    if (rooted && !staggered) vx = vz = 0
    // a perfect dodge's slow motion
    const ts = timeScale()
    rb.setLinvel({ x: vx * ts, y: v.y, z: vz * ts }, true)

    // Wave enemies never get stuck for good: not getting closer for a while (behind a wall, in a
    // corner, on a roof), or fallen through the floor, it comes in again at a spawn point
    if (relocate) {
      // Not stuck: already round the student, held back by a status, or below a student who is
      // upstairs (they'll come down). Stranded on a roof or a floor above counts as stuck too.
      // (an Assistant holding back to throw is where it means to be)
      const near = sameLevel && (dist < CIRCLE + 1.5 || (def.trait === 'ranged' && dist < FLASK.max + 4))
      const below = t.y < foePos.y - 1.5
      if (near || below || held || rooted || slow) {
        st.best = dist
        st.progressAt = now
      } else if (dist < st.best - PROGRESS) {
        st.best = dist
        st.progressAt = now
      }
      if (now - st.progressAt > STUCK_TIME || t.y < spawn[1] - FALL_LIMIT) {
        const [x, y, z] = relocate(t)
        rb.setTranslation({ x, y, z }, true)
        rb.setLinvel({ x: 0, y: 0, z: 0 }, true)
        st.best = Infinity
        st.progressAt = now
      }
    }

    // Face the student while engaged
    if (visual.current && dist < sight && sameLevel && dist > 0.01) {
      _q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.atan2(foePos.x - t.x, foePos.z - t.z))
      visual.current.quaternion.slerp(_q, 1 - Math.exp(-10 * dt))
    }
    const into = now - st.punchAt
    const thrownFor = now - st.throwAt
    action.current = charging ? (chargeFor < CHARGE_WINDUP ? 'windup' : 'run') : throwing ? (thrownFor < THROW_WINDUP ? 'windup' : 'punch') : into < WINDUP ? 'windup' : into < PUNCH_TIME ? 'punch' : staggered ? 'idle' : Math.hypot(vx, vz) > 0.5 && !staggered ? (Math.hypot(vx, vz) > 4 ? 'run' : 'walk') : 'idle'
    // A boss's health shows across the top of the screen instead of over its head
    if (def.boss) reportBoss(netKey ?? -1, def.name, def.bar, st.hp, maxHp)

    publish()

    // Health bar over the head, facing the camera, only once hurt
    if (bar.current && fill.current) {
      bar.current.visible = !def.boss && st.hp < maxHp
      bar.current.quaternion.copy(camera.quaternion)
      const f = st.hp / maxHp
      fill.current.scale.x = Math.max(0.001, f)
      fill.current.position.x = -(1 - f) * 0.4
    }
  })

  return (
    <RigidBody ref={body} position={spawn} colliders={false} enabledRotations={[false, false, false]} friction={0} canSleep={false}>
      <CapsuleCollider args={[PLAYER.halfHeight * size, PLAYER.radius * size]} />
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
    </RigidBody>
  )
}
