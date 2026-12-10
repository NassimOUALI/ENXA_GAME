import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { isFrozen } from '../fx'
import { CHARACTERS, ONE_SHOT, type CharacterAction, type CharacterDef, type CharacterId } from './characters'

type Props = {
  id: CharacterId
  /** Current action, read every frame (a ref, so moving never re-renders React). */
  action: RefObject<CharacterAction>
  /** Per-material changes for this copy only, by material name (e.g. glowing 'Eyes' on enemies). */
  materials?: Record<string, { color?: string; emissive?: string; emissiveIntensity?: number }>
  /** Called every frame after the pose is applied: adjust joints here for gestures. */
  onFrame?: (model: THREE.Object3D, dt: number) => void
  /** performance.now() / 1000 of the last hit taken: the body flashes white for a moment */
  flashAt?: RefObject<number>
  /** A model held in the right fist (see weaponModel) */
  held?: THREE.Object3D | null
  /** Plays one-shot actions (attacks) this much faster (slow heavy weapons: below 1) */
  actionSpeed?: RefObject<number>
  /** Bumped to restart the current action from its start (the same attack twice in a row) */
  actionId?: RefObject<number>
}

// ---------------------------------------------------------------------------------------------
// A character made of a few dozen boxes on a small skeleton, animated in code. Feet at y = 0,
// facing +z. All the boxes are merged into ONE skinned mesh (colours per vertex), so a character
// costs a single draw call (plus one for overridden eyes). Bones are named like the usual rig
// (Hips, Spine, Head, UpperArmL/R, LowerArmL/R, UpperLegL/R, LowerLegL/R) so gesture code can
// find them by name.
// ---------------------------------------------------------------------------------------------
const BASE = 1.8 // height the rig is modelled at (m)
const BODY_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })
const EYE_MAT = new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.6 })

type Rig = {
  root: THREE.Group
  body: THREE.Bone
  hips: THREE.Bone
  spine: THREE.Bone
  head: THREE.Bone
  arm: { L: THREE.Bone; R: THREE.Bone }
  fore: { L: THREE.Bone; R: THREE.Bone }
  leg: { L: THREE.Bone; R: THREE.Bone }
  shin: { L: THREE.Bone; R: THREE.Bone }
}

type Part = { bone: THREE.Bone; size: [number, number, number]; at: [number, number, number]; color: string; eyes?: boolean }

function buildRig(def: CharacterDef, overrides?: Props['materials'], ownBody = false): Rig & { bodyMat: THREE.MeshStandardMaterial } {
  const extras = def.extras ?? []
  const jacket = extras.includes('jacket')
  const sleeve = jacket ? (def.accent ?? def.top) : def.top
  const bones: THREE.Bone[] = []
  const parts: Part[] = []
  const box = (bone: THREE.Bone, size: Part['size'], at: Part['at'], color: string, eyes = false) => parts.push({ bone, size, at, color, eyes })
  const joint = (parent: THREE.Object3D | null, name: string, at: [number, number, number]) => {
    const b = new THREE.Bone()
    b.name = name
    b.position.set(...at)
    parent?.add(b)
    bones.push(b)
    return b
  }

  const body = joint(null, 'Body', [0, 0, 0]) // pivot at the feet, for falling over
  const hips = joint(body, 'Hips', [0, 0.95, 0])
  box(hips, [0.34, 0.16, 0.21], [0, 0, 0], def.bottom)
  const spine = joint(hips, 'Spine', [0, 0.06, 0])
  box(spine, [0.38, 0.48, 0.22], [0, 0.25, 0], jacket ? sleeve : def.top)
  if (jacket) box(spine, [0.12, 0.42, 0.01], [0, 0.27, 0.112], def.top) // shirt between the lapels
  if (extras.includes('tie')) box(spine, [0.05, 0.3, 0.01], [0, 0.3, jacket ? 0.118 : 0.113], def.accent ?? '#7a2430')
  if (extras.includes('backpack')) box(spine, [0.3, 0.36, 0.14], [0, 0.27, -0.18], def.accent ?? '#2b2b2e')
  box(spine, [0.09, 0.06, 0.09], [0, 0.51, 0], def.skin) // neck
  const head = joint(spine, 'Head', [0, 0.53, 0])
  box(head, [0.22, 0.24, 0.23], [0, 0.12, 0], def.skin)
  box(head, [0.235, 0.07, 0.245], [0, 0.235, -0.005], def.hair)
  box(head, [0.235, 0.14, 0.05], [0, 0.16, -0.1], def.hair)
  for (const x of [-0.05, 0.05]) box(head, [0.035, 0.03, 0.01], [x, 0.13, 0.116], '#1a1a1a', true)
  if (extras.includes('glasses')) {
    box(head, [0.21, 0.012, 0.01], [0, 0.152, 0.123], '#222222')
    for (const x of [-0.05, 0.05]) box(head, [0.065, 0.045, 0.004], [x, 0.13, 0.124], '#9fb7c4')
  }
  const arm = {} as Rig['arm']
  const fore = {} as Rig['fore']
  const leg = {} as Rig['leg']
  const shin = {} as Rig['shin']
  // Facing +z, the character's right is -x
  for (const [side, x] of [['L', 1], ['R', -1]] as const) {
    arm[side] = joint(spine, `UpperArm${side}`, [x * 0.24, 0.46, 0])
    box(arm[side], [0.1, 0.3, 0.11], [0, -0.15, 0], sleeve)
    fore[side] = joint(arm[side], `LowerArm${side}`, [0, -0.3, 0])
    box(fore[side], [0.09, 0.25, 0.095], [0, -0.125, 0], def.sleeves === 'long' || jacket ? sleeve : def.skin)
    box(fore[side], [0.085, 0.09, 0.09], [0, -0.29, 0], def.skin)
    leg[side] = joint(hips, `UpperLeg${side}`, [x * 0.095, -0.03, 0])
    box(leg[side], [0.14, 0.44, 0.15], [0, -0.22, 0], def.bottom)
    shin[side] = joint(leg[side], `LowerLeg${side}`, [0, -0.44, 0])
    box(shin[side], [0.125, 0.42, 0.13], [0, -0.21, 0], def.bottom)
    box(shin[side], [0.13, 0.07, 0.25], [0, -0.445, 0.04], def.shoes)
  }

  // Bake every box into the bind pose with its colour and its bone, then merge: body first, eyes last
  body.updateMatrixWorld(true)
  const color = new THREE.Color()
  const bake = (list: Part[]) =>
    list.map((p) => {
      const g = new THREE.BoxGeometry(...p.size).toNonIndexed()
      g.translate(...p.at)
      g.applyMatrix4(p.bone.matrixWorld)
      const n = g.attributes.position.count
      color.set(p.color) // already converted to linear by three.js colour management
      const bi = bones.indexOf(p.bone)
      g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).map((_, k) => [color.r, color.g, color.b][k % 3]), 3))
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4).map((_, k) => (k % 4 === 0 ? bi : 0)), 4))
      g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Float32Array(n * 4).map((_, k) => (k % 4 === 0 ? 1 : 0)), 4))
      g.deleteAttribute('uv')
      return g
    })
  const eyeOverride = overrides?.Eyes
  const main = parts.filter((p) => !(p.eyes && eyeOverride))
  const eyes = parts.filter((p) => p.eyes && eyeOverride)
  const bodyGeo = mergeGeometries(bake(main))!
  const geometry = eyes.length ? mergeGeometries([bodyGeo, mergeGeometries(bake(eyes))!], true)! : bodyGeo // 2 groups at most
  // A copy that flashes on its own needs its own body material
  const bodyMat = ownBody ? BODY_MAT.clone() : BODY_MAT
  let material: THREE.Material | THREE.Material[] = bodyMat
  if (eyeOverride) {
    const m = EYE_MAT.clone()
    m.name = 'Eyes'
    if (eyeOverride.color) m.color.set(eyeOverride.color)
    if (eyeOverride.emissive) m.emissive.set(eyeOverride.emissive)
    if (eyeOverride.emissiveIntensity !== undefined) m.emissiveIntensity = eyeOverride.emissiveIntensity
    material = [bodyMat, m]
  }
  const mesh = new THREE.SkinnedMesh(geometry, material)
  mesh.castShadow = true
  mesh.frustumCulled = false // the pose moves it outside its bind-pose bounds
  mesh.add(body)
  mesh.bind(new THREE.Skeleton(bones))

  const root = new THREE.Group()
  root.scale.setScalar(def.height / BASE)
  root.add(mesh)
  return { root, body, hips, spine, head, arm, fore, leg, shin, bodyMat }
}

// ---- poses ------------------------------------------------------------------------------------
// Angles in radians. Arms / legs: negative x swings forward. Elbows: negative bends the forearm
// forward. Knees: positive bends the shin back. armZ: out to the side.
// armLZ / armRZ: one arm out to its side (negative: across the body); spin: the whole body turning
type Pose = { hipsY: number; spineX: number; spineY: number; headX: number; armL: number; armR: number; armZ: number; armLZ: number; armRZ: number; elbowL: number; elbowR: number; legL: number; legR: number; kneeL: number; kneeR: number; fall: number; spin: number }
const rest = (): Pose => ({ hipsY: 0, spineX: 0, spineY: 0, headX: 0, armL: 0, armR: 0, armZ: 0.08, armLZ: 0, armRZ: 0, elbowL: -0.12, elbowR: -0.12, legL: 0, legR: 0, kneeL: 0, kneeR: 0, fall: 0, spin: 0 })

/** Where the joints want to be for this action, t seconds into it, at gait phase p */
function targetPose(a: CharacterAction, t: number, p: number, o: Pose) {
  Object.assign(o, rest())
  const s = Math.sin(p)
  const c = Math.cos(p)
  switch (a) {
    case 'idle':
      o.spineX = 0.025 * Math.sin(t * 1.8)
      o.armZ = 0.1
      break
    case 'walk':
      o.legL = 0.45 * s
      o.legR = -0.45 * s
      o.kneeL = 0.1 + 0.6 * Math.max(0, -c)
      o.kneeR = 0.1 + 0.6 * Math.max(0, c)
      o.armL = -0.4 * s
      o.armR = 0.4 * s
      o.elbowL = o.elbowR = -0.25
      o.hipsY = 0.02 * Math.cos(2 * p) - 0.01
      break
    case 'run':
      o.legL = 0.8 * s
      o.legR = -0.8 * s
      o.kneeL = 0.2 + 1.1 * Math.max(0, -c)
      o.kneeR = 0.2 + 1.1 * Math.max(0, c)
      o.armL = -0.75 * s
      o.armR = 0.75 * s
      o.elbowL = o.elbowR = -1.4
      o.spineX = -0.18
      o.hipsY = 0.04 * Math.cos(2 * p) - 0.04
      break
    case 'jump':
      o.legL = -0.6
      o.legR = -0.2
      o.kneeL = 1.1
      o.kneeR = 0.6
      o.armL = o.armR = -2.5
      o.elbowL = o.elbowR = -0.3
      break
    case 'ride':
    case 'pedal': {
      // sitting on the seat, leaning a little forward, both hands on the handlebar
      o.spineX = a === 'pedal' ? 0.35 : 0.2
      o.armL = o.armR = a === 'pedal' ? -1.2 : -1.05
      o.elbowL = o.elbowR = -0.35
      o.armZ = 0.12
      o.headX = -0.15
      // thighs forward, shins hanging; pedalling turns them round in turn
      const k = a === 'pedal' ? 1 : 0
      o.legL = -1.3 - 0.35 * s * k
      o.legR = -1.3 + 0.35 * s * k
      o.kneeL = 1.35 + 0.45 * s * k
      o.kneeR = 1.35 - 0.45 * s * k
      break
    }
    case 'jab':
      // quick left straight (~0.05-0.22 s), right fist guarding the chin
      stance(o)
      o.armR = -0.9
      o.elbowR = -1.9
      if (t < 0.05) {
        o.armL = -0.5
        o.elbowL = -2
        o.spineY = 0.15
      } else if (t < 0.22) {
        o.armL = -1.55
        o.elbowL = -0.05
        o.spineY = -0.35
        o.spineX = -0.08
      } else {
        o.armL = -0.9
        o.elbowL = -1.9
      }
      break
    case 'punch':
      // right cross: short wind-up, strike straight out (~0.07-0.3 s), back to guard
      stance(o)
      o.armL = -0.9
      o.elbowL = -1.9
      if (t < 0.07) {
        o.armR = -0.4
        o.elbowR = -2
        o.spineY = -0.25
      } else if (t < 0.3) {
        o.armR = -1.55
        o.elbowR = -0.05
        o.spineY = 0.45
        o.spineX = -0.1
      } else {
        o.armR = -0.6
        o.elbowR = -1.6
        o.spineY = 0.1
      }
      break
    case 'hook':
      // big right hook: coil (~0.2 s), swing across with the whole body, hold, recover
      stance(o)
      o.armL = -0.9
      o.elbowL = -1.9
      if (t < 0.2) {
        o.armR = -0.7
        o.elbowR = -1.7
        o.spineY = -0.75
        o.hipsY = -0.09
        o.kneeL = o.kneeR = 0.45
      } else if (t < 0.5) {
        o.armR = -1.6
        o.elbowR = -0.8
        o.spineY = 0.85
        o.spineX = -0.2
        o.legL = -0.45
      } else {
        o.armR = -0.6
        o.elbowR = -1.5
        o.spineY = 0.2
      }
      break
    // ---- weapon styles (the weapon is in the right hand and extends the forearm) ----
    case 'swing':
      // forehand: arm out to the right, sweep across to the left
      stance(o)
      guardL(o)
      if (t < 0.13) Object.assign(o, { armR: -0.8, armRZ: 1.35, elbowR: -0.5, spineY: -0.75 })
      else if (t < 0.34) Object.assign(o, { armR: -1.45, armRZ: -0.2, elbowR: -0.15, spineY: 0.8, spineX: -0.1 })
      else Object.assign(o, { armR: -0.9, armRZ: 0.2, elbowR: -0.9, spineY: 0.3 })
      break
    case 'backswing':
      // backhand: from across the chest back out to the right
      stance(o)
      guardL(o)
      if (t < 0.13) Object.assign(o, { armR: -1.2, armRZ: -0.6, elbowR: -1.1, spineY: 0.75 })
      else if (t < 0.34) Object.assign(o, { armR: -1.3, armRZ: 1.35, elbowR: -0.15, spineY: -0.7, spineX: -0.1 })
      else Object.assign(o, { armR: -0.9, armRZ: 0.4, elbowR: -0.9, spineY: -0.2 })
      break
    case 'chop':
      // overhead chop: up high and back, down hard with the whole body
      stance(o)
      guardL(o)
      if (t < 0.22) Object.assign(o, { armR: -2.9, elbowR: -0.7, spineX: 0.18, headX: -0.1 })
      else if (t < 0.5) Object.assign(o, { armR: -0.9, elbowR: -0.1, spineX: -0.4, hipsY: -0.12, kneeL: 0.5, kneeR: 0.5, legL: -0.5 })
      else Object.assign(o, { armR: -0.7, elbowR: -0.6, spineX: -0.1 })
      break
    case 'slam':
    case 'bigslam': {
      // two hands up over the head, smash down; the big one jumps into it
      const big = a === 'bigslam'
      stance(o)
      const up = big ? 0.32 : 0.26
      if (t < up) Object.assign(o, { armR: -3, armL: -3, elbowR: -0.5, elbowL: -0.5, spineX: 0.22, hipsY: big ? 0.06 : 0 })
      else if (t < up + 0.32)
        Object.assign(o, { armR: -0.75, armL: -0.75, elbowR: -0.1, elbowL: -0.1, spineX: big ? -0.6 : -0.45, hipsY: big ? -0.2 : -0.14, kneeL: 0.65, kneeR: 0.65, legL: -0.45, legR: 0.1 })
      else Object.assign(o, { armR: -0.6, armL: -0.6, elbowR: -0.5, elbowL: -0.5, spineX: -0.15, hipsY: -0.05 })
      break
    }
    case 'thrust':
    case 'lunge': {
      // pull back, stab straight out; the lunge steps far forward into it
      const big = a === 'lunge'
      stance(o)
      guardL(o)
      const back = big ? 0.2 : 0.1
      if (t < back) Object.assign(o, { armR: -1.25, elbowR: -2.2, spineY: -0.45, spineX: 0.05 })
      else if (t < back + (big ? 0.3 : 0.2))
        Object.assign(o, { armR: -1.6, elbowR: 0, spineY: 0.3, spineX: big ? -0.3 : -0.15, legL: big ? -0.95 : -0.6, kneeL: big ? 0.55 : 0.35, legR: big ? 0.5 : 0.3, hipsY: big ? -0.13 : -0.06 })
      else Object.assign(o, { armR: -1.1, elbowR: -1.4, spineY: 0 })
      break
    }
    case 'whip':
      // lash: arm up and back over the shoulder, crack it down in front
      stance(o)
      guardL(o)
      if (t < 0.16) Object.assign(o, { armR: -2.7, armRZ: 0.6, elbowR: -1.3, spineY: -0.45, spineX: 0.1 })
      else if (t < 0.38) Object.assign(o, { armR: -0.7, armRZ: 0.25, elbowR: -0.05, spineY: 0.5, spineX: -0.22 })
      else Object.assign(o, { armR: -0.5, armRZ: 0.3, elbowR: -0.6, spineY: 0.1 })
      break
    case 'spin':
      // a full turn on the spot with the arm straight out: hits all around
      stance(o)
      Object.assign(o, { armR: -1.45, armRZ: 1.2, elbowR: -0.05, armL: -0.5, armLZ: 0.6, hipsY: -0.08 })
      if (t < 0.1) o.spineY = -0.5
      else if (t < 0.55) o.spin = ((t - 0.1) / 0.45) * Math.PI * 2
      break
    case 'windup':
      // telegraph before a punch: right arm pulled back high, body leaning back and turned
      stance(o)
      o.armL = -0.8
      o.elbowL = -1.8
      o.armR = 0.55
      o.elbowR = -2.3
      o.spineY = -0.55
      o.spineX = 0.12
      o.headX = 0.1
      break
    case 'death':
      o.fall = THREE.MathUtils.smoothstep(t, 0.05, 0.75)
      o.armZ = 1.2
      o.kneeL = 0.3
      o.headX = -0.3
      break
  }
}

/** Left fist up guarding while the right hand works */
function guardL(o: Pose) {
  o.armL = -0.9
  o.elbowL = -1.9
}

/** Fighting stance: feet apart, knees bent, a little lower */
function stance(o: Pose) {
  o.legL = -0.25
  o.legR = 0.25
  o.kneeL = o.kneeR = 0.25
  o.hipsY = -0.04
}

const GAIT_SPEED: Partial<Record<CharacterAction, number>> = { walk: Math.PI * 2 * 1.7, run: Math.PI * 2 * 2.7, pedal: Math.PI * 2 * 1.3 }
const KEYS = Object.keys(rest()) as (keyof Pose)[]

/** A box character from the CHARACTERS list. Feet at y = 0, facing +z. */
export function Character({ id, action, onFrame, materials, flashAt, held, actionSpeed, actionId }: Props) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- materials are fixed per instance
  const rig = useMemo(() => buildRig(CHARACTERS[id], materials, !!flashAt), [id])
  useEffect(() => {
    if (!held) return
    held.position.set(0, -0.29, 0) // in the fist
    rig.fore.R.add(held)
    return () => void rig.fore.R.remove(held)
  }, [held, rig])
  const st = useRef({ lastId: 0, last: 'idle' as CharacterAction, t: 0, phase: 0, cur: rest(), tgt: rest() })

  useFrame((_, delta) => {
    // Hit-stop: everyone holds their pose for a moment on a hit
    const dt = isFrozen() ? 0 : Math.min(delta, 0.1)
    const s = st.current
    if (flashAt) {
      const k = Math.max(0, 1 - (performance.now() / 1000 - (flashAt.current ?? -Infinity)) / 0.14)
      rig.bodyMat.emissive.setScalar(k * 0.9)
    }
    const a = action.current ?? 'idle'
    const aid = actionId?.current ?? 0
    if (a !== s.last || aid !== s.lastId) {
      s.last = a
      s.lastId = aid
      s.t = 0
    } else s.t += ONE_SHOT.includes(a) ? dt * (actionSpeed?.current ?? 1) : dt
    s.phase += (GAIT_SPEED[a] ?? 0) * dt
    targetPose(a, s.t, s.phase, s.tgt)
    const rate = a === 'death' ? 20 : ONE_SHOT.includes(a) ? 28 : 12
    for (const k of KEYS) s.cur[k] = k === 'fall' || k === 'spin' ? s.tgt[k] : THREE.MathUtils.damp(s.cur[k], s.tgt[k], rate, dt)

    const p = s.cur
    const r = rig
    r.body.rotation.set((-p.fall * Math.PI) / 2, p.spin, 0) // falls on its back; spins on the spot
    r.body.position.y = p.fall * 0.12
    r.hips.position.y = 0.95 + p.hipsY
    r.spine.rotation.set(p.spineX, p.spineY, 0)
    r.head.rotation.set(p.headX, 0, 0)
    r.arm.L.rotation.set(p.armL, 0, p.armZ + p.armLZ)
    r.arm.R.rotation.set(p.armR, 0, -(p.armZ + p.armRZ))
    r.fore.L.rotation.set(p.elbowL, 0, 0)
    r.fore.R.rotation.set(p.elbowR, 0, 0)
    r.leg.L.rotation.set(p.legL, 0, 0)
    r.leg.R.rotation.set(p.legR, 0, 0)
    r.shin.L.rotation.set(p.kneeL, 0, 0)
    r.shin.R.rotation.set(p.kneeR, 0, 0)
    onFrame?.(r.root, dt)
  })

  return <primitive object={rig.root} />
}
