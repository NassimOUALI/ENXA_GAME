import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { Character } from './character/Character'
import type { CharacterAction, CharacterId } from './character/characters'
import { weaponModel } from './character/weapons'
import { remotes, useNet } from './net'
import { useTravel } from './travel'

const LOOK_IDS: CharacterId[] = ['student-2', 'student-3', 'student-4']
const FOOT = 0.9 // the sent position is the capsule centre; the character's feet are this far below

/** The other co-op players, drawn where they last said they were, on the same map as you. */
export function RemotePlayers() {
  const players = useNet((s) => s.players)
  return (
    <>
      {Object.entries(players).map(([id, p]) => (
        <RemotePlayer key={id} id={id} name={p.name} look={LOOK_IDS[p.look % LOOK_IDS.length]} />
      ))}
    </>
  )
}

function RemotePlayer({ id, name, look }: { id: string; name: string; look: CharacterId }) {
  const group = useRef<THREE.Group>(null)
  const action = useRef<CharacterAction>('idle')
  const actionId = useRef(0)
  const weapon = useRef<string | null>(null)
  const heldHolder = useMemo(() => new THREE.Group(), [])

  useFrame((_, delta) => {
    const r = remotes.get(id)
    const g = group.current
    if (!g) return
    const here = !!r && r.map === useTravel.getState().map
    g.visible = here
    if (!r || !here) return
    // Glide toward the last known pose (updates arrive ~15 times a second)
    const p = r.pos
    const t = r.target
    if (r.fresh || Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z) > 6) {
      Object.assign(p, t)
      r.yaw = r.targetYaw
      r.fresh = false
    } else {
      const k = 1 - Math.exp(-14 * Math.min(delta, 0.1))
      p.x += (t.x - p.x) * k
      p.y += (t.y - p.y) * k
      p.z += (t.z - p.z) * k
      let dy = r.targetYaw - r.yaw
      dy = Math.atan2(Math.sin(dy), Math.cos(dy))
      r.yaw += dy * k
    }
    g.position.set(r.pos.x, r.pos.y - FOOT, r.pos.z)
    g.rotation.y = r.yaw
    action.current = r.action
    actionId.current = r.actionId
    if (weapon.current !== r.weapon) {
      weapon.current = r.weapon
      heldHolder.clear()
      if (r.weapon) heldHolder.add(weaponModel(r.weapon))
    }
  })

  return (
    <group ref={group} visible={false}>
      <Character id={look} action={action} actionId={actionId} held={heldHolder} />
      <Html position={[0, 2.15, 0]} center zIndexRange={[4, 0]}>
        <div className="name-tag">{name}</div>
      </Html>
    </group>
  )
}
