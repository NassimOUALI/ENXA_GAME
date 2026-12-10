import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useRapier } from '@react-three/rapier'
import { useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { FLOOR_H, PLANS } from './buildingPlans'
import { Character } from './character/Character'
import { CHARACTERS, type CharacterAction, type CharacterId } from './character/characters'
import { mapPixelToWorld } from './constants'
import { playerPosition, playerScript } from './Player'

// Jumping off an upper gallery into an atrium: a teacher appears behind the student, pulls them
// back onto the gallery and wags a finger "no". Works for every building with an atrium (H, F).
// Triggers once the student is over an atrium with no floor close under their feet, i.e. has
// jumped over the railing (F's stairs stand in its atrium, but have steps under them).

const TEACHER: CharacterId = 'man-shirt' // fictional teacher
const DROP = 2 // m: no floor within this under the feet = jumping off
const PULL_TIME = 0.45 // s
const GESTURE_TIME = 2.2 // s of wagging, the student can't move meanwhile
const STAY = 3.6 // s the teacher stays before leaving
useGLTF.preload(CHARACTERS[TEACHER].url)

type Edge = { a: THREE.Vector2; b: THREE.Vector2 }
const _p = new THREE.Vector2()
const _q = new THREE.Vector2()

/** Closest point on the polygon's edges, and whether p is inside it. */
function nearest(poly: THREE.Vector2[], edges: Edge[], p: THREE.Vector2) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  let best = Infinity
  const point = new THREE.Vector2()
  for (const { a, b } of edges) {
    const ab = _q.copy(b).sub(a)
    const t = THREE.MathUtils.clamp(_p.copy(p).sub(a).dot(ab) / ab.lengthSq(), 0, 1)
    const c = ab.multiplyScalar(t).add(a)
    const d = c.distanceTo(p)
    if (d < best) {
      best = d
      point.copy(c)
    }
  }
  return { inside, point }
}

// ---- The "no" gesture: right forearm raised, hand wagging, head shaking -----------------------
const _axis = new THREE.Vector3()
const _parentQ = new THREE.Quaternion()
const _rot = new THREE.Quaternion()
const _bodyQ = new THREE.Quaternion()

/** Rotate a bone around an axis given in world space (on top of whatever the animation set). */
function rotateWorld(bone: THREE.Object3D, axisWorld: THREE.Vector3, angle: number) {
  bone.parent!.getWorldQuaternion(_parentQ)
  _axis.copy(axisWorld).applyQuaternion(_parentQ.invert())
  bone.quaternion.premultiply(_rot.setFromAxisAngle(_axis, angle))
}

function wagNo(model: THREE.Object3D, t: number) {
  const bones = model.userData.noBones ??= {
    upper: model.getObjectByName('UpperArmR'),
    lower: model.getObjectByName('LowerArmR'),
    head: model.getObjectByName('Head'),
  }
  if (!bones.upper || !bones.lower || !bones.head) return
  // Ease in and out of the pose
  const w = THREE.MathUtils.smoothstep(t, 0, 0.3) * (1 - THREE.MathUtils.smoothstep(t, GESTURE_TIME - 0.35, GESTURE_TIME))
  if (w <= 0) return
  model.getWorldQuaternion(_bodyQ)
  const side = new THREE.Vector3(1, 0, 0).applyQuaternion(_bodyQ) // across the body
  const front = new THREE.Vector3(0, 0, 1).applyQuaternion(_bodyQ) // where he faces
  const up = new THREE.Vector3(0, 1, 0)
  rotateWorld(bones.upper, side, -0.75 * w) // upper arm forward
  rotateWorld(bones.lower, side, -1.9 * w) // forearm up, hand at face height
  rotateWorld(bones.lower, front, Math.sin(t * 13) * 0.38 * w) // wag side to side
  rotateWorld(bones.head, up, Math.sin(t * 9) * 0.28 * w) // head shake
}

export function AtriumGuard() {
  // Every atrium outline, in metres on the ground plane (x, z)
  const atriums = useMemo(
    () =>
      PLANS.filter((p) => p.atrium).map((p) => {
        const poly = p.atrium!.map(([px, py]) => new THREE.Vector2(...mapPixelToWorld(px, py)))
        const edges = poly.map((a, i) => ({ a, b: poly[(i + 1) % poly.length] }))
        return { poly, edges }
      }),
    [],
  )
  const [teacher, setTeacher] = useState<null | { position: [number, number, number]; yaw: number; key: number }>(null)
  const scene = useRef({ start: -Infinity })
  const action = useRef<CharacterAction>('idle')
  const { rapier, world } = useRapier()

  useFrame(() => {
    const now = performance.now() / 1000
    const s = scene.current
    if (teacher && now - s.start > STAY) setTeacher(null)
    if (now - s.start < STAY) return

    // Only on the upper floors, and only when not already being moved
    const p = playerPosition
    const floor = Math.floor(p.y / FLOOR_H)
    if (floor < 1 || playerScript.pull) return
    const at = new THREE.Vector2(p.x, p.z)
    for (const { poly, edges } of atriums) {
      const { inside, point } = nearest(poly, edges, at)
      if (!inside) continue
      // Height of the feet above whatever is under them (ignoring the student's own body)
      const hit = world.castRay(new rapier.Ray({ x: p.x, y: p.y, z: p.z }, { x: 0, y: -1, z: 0 }), 0.9 + DROP, true, undefined, undefined, undefined, undefined, (c) => !c.parent()?.isDynamic())
      const air = hit ? hit.timeOfImpact - 0.9 : Infinity
      if (air < DROP) continue
      // Outward from the atrium, onto the gallery
      const out = point.clone().sub(at)
      if (out.lengthSq() < 1e-6) out.set(1, 0)
      out.normalize()
      const standY = floor * FLOOR_H + 0.95
      const to = new THREE.Vector3(point.x + out.x * 1.2, standY, point.y + out.y * 1.2)
      playerScript.pull = { to, face: Math.atan2(out.x, out.y), duration: PULL_TIME }
      playerScript.frozenUntil = now + PULL_TIME + GESTURE_TIME
      s.start = now
      setTeacher({
        position: [point.x + out.x * 2.3, floor * FLOOR_H, point.y + out.y * 2.3],
        yaw: Math.atan2(-out.x, -out.y), // facing the student
        key: now,
      })
      break
    }
  })

  // Always mounted (hidden under the floor when not needed) so his first appearance doesn't stall
  return (
    <group position={teacher?.position ?? [0, -50, 0]} rotation-y={teacher?.yaw ?? 0}>
      <Character id={TEACHER} action={action} onFrame={(model) => wagNo(model, performance.now() / 1000 - scene.current.start - PULL_TIME * 0.5)} />
    </group>
  )
}
