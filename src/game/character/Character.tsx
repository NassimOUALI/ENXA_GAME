import { useFrame } from '@react-three/fiber'
import { useMemo, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CHARACTERS, ONE_SHOT, type CharacterAction, type CharacterDef, type CharacterId } from './characters'

type Props = {
  id: CharacterId
  /** Current action, read every frame (a ref, so moving never re-renders React). */
  action: RefObject<CharacterAction>
  /** Per-material changes for this copy only, by material name (e.g. glowing 'Eyes' on enemies). */
  materials?: Record<string, { color?: string; emissive?: string; emissiveIntensity?: number }>
  /** Called every frame after the pose is applied: adjust joints here for gestures. */
  onFrame?: (model: THREE.Object3D, dt: number) => void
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

function buildRig(def: CharacterDef, overrides?: Props['materials']): Rig {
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
  let material: THREE.Material | THREE.Material[] = BODY_MAT
  if (eyeOverride) {
    const m = EYE_MAT.clone()
    m.name = 'Eyes'
    if (eyeOverride.color) m.color.set(eyeOverride.color)
    if (eyeOverride.emissive) m.emissive.set(eyeOverride.emissive)
    if (eyeOverride.emissiveIntensity !== undefined) m.emissiveIntensity = eyeOverride.emissiveIntensity
    material = [BODY_MAT, m]
  }
  const mesh = new THREE.SkinnedMesh(geometry, material)
  mesh.castShadow = true
  mesh.frustumCulled = false // the pose moves it outside its bind-pose bounds
  mesh.add(body)
  mesh.bind(new THREE.Skeleton(bones))

  const root = new THREE.Group()
  root.scale.setScalar(def.height / BASE)
  root.add(mesh)
  return { root, body, hips, spine, head, arm, fore, leg, shin }
}

// ---- poses ------------------------------------------------------------------------------------
// Angles in radians. Arms / legs: negative x swings forward. Elbows: negative bends the forearm
// forward. Knees: positive bends the shin back. armZ: out to the side.
type Pose = { hipsY: number; spineX: number; spineY: number; headX: number; armL: number; armR: number; armZ: number; elbowL: number; elbowR: number; legL: number; legR: number; kneeL: number; kneeR: number; fall: number }
const rest = (): Pose => ({ hipsY: 0, spineX: 0, spineY: 0, headX: 0, armL: 0, armR: 0, armZ: 0.08, elbowL: -0.12, elbowR: -0.12, legL: 0, legR: 0, kneeL: 0, kneeR: 0, fall: 0 })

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
    case 'punch':
      // left fist up as a guard, right one: wind up, strike straight out (~0.15-0.45 s), back
      o.armL = -0.9
      o.elbowL = -1.9
      o.legL = -0.25
      o.legR = 0.25
      o.kneeL = o.kneeR = 0.25
      o.hipsY = -0.04
      if (t < 0.12) {
        o.armR = -0.4
        o.elbowR = -2
        o.spineY = -0.2
      } else if (t < 0.45) {
        o.armR = -1.55
        o.elbowR = -0.05
        o.spineY = 0.35
      } else {
        o.armR = -0.5
        o.elbowR = -1.6
        o.spineY = 0.1
      }
      break
    case 'death':
      o.fall = THREE.MathUtils.smoothstep(t, 0.05, 0.75)
      o.armZ = 1.2
      o.kneeL = 0.3
      o.headX = -0.3
      break
  }
}

const GAIT_SPEED: Partial<Record<CharacterAction, number>> = { walk: Math.PI * 2 * 1.7, run: Math.PI * 2 * 2.7 }
const KEYS = Object.keys(rest()) as (keyof Pose)[]

/** A box character from the CHARACTERS list. Feet at y = 0, facing +z. */
export function Character({ id, action, onFrame, materials }: Props) {
  // eslint-disable-next-line react-hooks/exhaustive-deps -- materials are fixed per instance
  const rig = useMemo(() => buildRig(CHARACTERS[id], materials), [id])
  const st = useRef({ last: 'idle' as CharacterAction, t: 0, phase: 0, cur: rest(), tgt: rest() })

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.1)
    const s = st.current
    const a = action.current ?? 'idle'
    if (a !== s.last) {
      s.last = a
      s.t = 0
    } else s.t += dt
    s.phase += (GAIT_SPEED[a] ?? 0) * dt
    targetPose(a, s.t, s.phase, s.tgt)
    const rate = ONE_SHOT.includes(a) ? 20 : 12
    for (const k of KEYS) s.cur[k] = k === 'fall' ? s.tgt.fall : THREE.MathUtils.damp(s.cur[k], s.tgt[k], rate, dt)

    const p = s.cur
    const r = rig
    r.body.rotation.x = (-p.fall * Math.PI) / 2 // falls on its back
    r.body.position.y = p.fall * 0.12
    r.hips.position.y = 0.95 + p.hipsY
    r.spine.rotation.set(p.spineX, p.spineY, 0)
    r.head.rotation.set(p.headX, 0, 0)
    r.arm.L.rotation.set(p.armL, 0, p.armZ)
    r.arm.R.rotation.set(p.armR, 0, -p.armZ)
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
