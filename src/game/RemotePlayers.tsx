import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { Character } from './character/Character'
import { PLAYER_LOOKS, type CharacterAction, type CharacterId } from './character/characters'
import { weaponModel } from './character/weapons'
import { targets, type Target } from './combat'
import { hitStop, popup, sfx, shake } from './fx'
import { isPvp, remotes, send, teammates, TEAMS, useNet } from './net'
import { MODES } from '../../shared/modes'
import { pvpDamage, shielded } from './pvp'
import { useTravel } from './travel'
import { catchable, FLAIR_RANGE, flairOn, hsOn, isCaught, isSeeker, SEEKER_LOOK, useHs } from './hideSeek'
import { playerPosition } from './Player'

const FOOT = 0.9 // the sent position is the capsule centre; the character's feet are this far below
const MAX_HP = 100

/** The other players, drawn where they last said they were, on the same map as you (hittable in PvP). */
export function RemotePlayers() {
  const players = useNet((s) => s.players)
  return (
    <>
      {Object.entries(players).map(([id, p]) => (
        <RemotePlayer key={id} id={id} name={p.name} look={PLAYER_LOOKS[p.look % PLAYER_LOOKS.length]} />
      ))}
    </>
  )
}

function RemotePlayer({ id, name, look: ownLook }: { id: string; name: string; look: CharacterId }) {
  // Cache-cache: the teacher of the round looks like one
  const seeker = useHs((s) => s.phase !== null && s.seeker === id)
  const look = seeker ? SEEKER_LOOK : ownLook
  const tag = useRef<HTMLDivElement>(null)
  const glow = useRef<THREE.Mesh>(null)
  // modes with teams: the name in the team's colour (re-read when the teams change)
  const team = useNet((s) => (MODES[s.mode].teams && s.status === 'online' ? (s.teams[id] ?? 0) : -1))
  const group = useRef<THREE.Group>(null)
  const action = useRef<CharacterAction>('idle')
  const actionId = useRef(0)
  const weapon = useRef<string | null>(null)
  const heldHolder = useMemo(() => new THREE.Group(), [])
  const flashAt = useRef(-Infinity)
  const bar = useRef<THREE.Group>(null)
  const fill = useRef<THREE.Mesh>(null)

  // PvP: this player can be hit like an enemy. The hit is felt here at once and sent to them; the
  // server and their game check it before it counts.
  const target = useMemo<Target>(
    () => ({
      position: new THREE.Vector3(),
      player: true,
      hit: (raw, from, knock, heavy) => {
        // Cache-cache: the teacher's blow catches a student (the server checks the distance)
        if (hsOn()) {
          if (!catchable(id)) return
          flashAt.current = performance.now() / 1000
          popup(target.position, 'Attrapé !', 'ko')
          sfx('ko')
          shake(0.2)
          send({ t: 'catch', to: id })
          return
        }
        const r = remotes.get(id)
        if (!r || r.shielded || r.hp <= 0 || shielded()) return
        const damage = pvpDamage(raw)
        const ko = damage >= r.hp
        flashAt.current = performance.now() / 1000
        popup(target.position, ko ? 'K.O.' : String(damage), ko ? 'ko' : heavy ? 'heavy' : 'hit')
        sfx(ko ? 'ko' : heavy ? 'heavy' : 'hit')
        hitStop(ko ? 0.14 : heavy ? 0.1 : 0.06)
        shake(ko ? 0.4 : heavy ? 0.3 : 0.12)
        send({ t: 'pvp', to: id, d: damage, f: [from.x, from.y, from.z], kn: knock, h: heavy })
      },
    }),
    [id],
  )
  useEffect(() => () => void targets.delete(target), [target])

  useFrame(({ camera }, delta) => {
    const r = remotes.get(id)
    const g = group.current
    if (!g) return
    const here = !!r && r.map === useTravel.getState().map
    // Cache-cache: a caught student is out of sight until the round ends
    const hs = hsOn()
    const gone = hs && isCaught(id)
    g.visible = here && !gone
    // Hittable only in a PvP room, on the same map, not while protected after a respawn, and not a teammate
    // (in Cache-cache: by the teacher, a student still hiding)
    if (hs ? !r || !here || !catchable(id) : !r || !here || !isPvp() || r.shielded || r.hp <= 0 || teammates(useNet.getState().id, id)) targets.delete(target)
    else targets.add(target)
    // Cache-cache: the teacher doesn't see the students' names through walls, except with the Flair,
    // which also lights them up in red
    const near = !!r && Math.hypot(r.pos.x - playerPosition.x, r.pos.z - playerPosition.z) < FLAIR_RANGE
    const sniffed = hs && !gone && here && flairOn() && near
    if (tag.current) tag.current.style.display = !hs || isSeeker(id) || !isSeeker(useNet.getState().id) || sniffed ? '' : 'none'
    if (glow.current) glow.current.visible = sniffed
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
    target.position.set(p.x, p.y, p.z)
    // Blinks while protected after a respawn
    if (r.shielded) g.visible = Math.floor(performance.now() / 120) % 2 === 0
    action.current = r.action
    actionId.current = r.actionId
    if (weapon.current !== r.weapon) {
      weapon.current = r.weapon
      heldHolder.clear()
      if (r.weapon) heldHolder.add(weaponModel(r.weapon))
    }
    // PvP: their health over their head, once hurt
    if (bar.current && fill.current) {
      bar.current.visible = isPvp() && r.hp > 0 && r.hp < MAX_HP
      // face the camera: undo the body's turn, then take the camera's rotation
      bar.current.quaternion.copy(g.quaternion).invert().multiply(camera.quaternion)
      const f = Math.max(0, Math.min(1, r.hp / MAX_HP))
      fill.current.scale.x = Math.max(0.001, f)
      fill.current.position.x = -(1 - f) * 0.4
    }
  })

  return (
    <group ref={group} visible={false}>
      <Character id={look} action={action} actionId={actionId} held={heldHolder} flashAt={flashAt} />
      <mesh ref={glow} position-y={1} visible={false} renderOrder={10}>
        <capsuleGeometry args={[0.45, 1.1, 4, 12]} />
        <meshBasicMaterial color="#ff453a" transparent opacity={0.45} depthTest={false} depthWrite={false} />
      </mesh>
      <Html position={[0, seeker ? 2.9 : 2.15, 0]} center zIndexRange={[4, 0]}>
        <div ref={tag} className="name-tag" style={team >= 0 ? { color: TEAMS[team].color, borderColor: TEAMS[team].color } : undefined}>
          {name}
        </div>
      </Html>
      <group ref={bar} position-y={1.95} visible={false}>
        <mesh>
          <planeGeometry args={[0.84, 0.1]} />
          <meshBasicMaterial color="#1a1a1a" depthTest={false} transparent opacity={0.7} />
        </mesh>
        <mesh position-z={0.001} ref={fill}>
          <planeGeometry args={[0.8, 0.07]} />
          <meshBasicMaterial color="#ff453a" depthTest={false} transparent />
        </mesh>
      </group>
    </group>
  )
}
