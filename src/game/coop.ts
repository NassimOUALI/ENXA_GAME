import * as THREE from 'three'
import type { CharacterAction } from './character/characters'
import { useCombat } from './combat'
import { onNet, remotes, send, useNet } from './net'
import { playerPosition } from './Player'
import { usePlayer } from './stats'
import { useTravel } from './travel'
import { useUi } from './ui'

// Co-op glue for the fights. The host's enemies are the real ones: they chase the nearest
// player and send blows to whoever they hit. The others see copies (GhostEnemy) and send their
// hits to the host. Rewards for a K.O. go to whoever landed it.

/** What the host's enemies look like right now, sent to the others ~10 times a second */
export type EnemySnapshot = { kind: string; x: number; y: number; z: number; yaw: number; action: CharacterAction; hp: number; flashAt: number }
export const hostEnemies = new Map<number, EnemySnapshot>()

/** Host side: a client's hit on one of our enemies, handled by that enemy (registered by key) */
export const enemyHitHandlers = new Map<number, (damage: number, from: THREE.Vector3, knock: number, heavy: boolean, by: string) => void>()

const _foe = new THREE.Vector3()
const _r = new THREE.Vector3()
/** The player nearest to `pos` on the campus: null id = this game's own student */
export function nearestFoe(pos: THREE.Vector3): { id: string | null; position: THREE.Vector3 } {
  let id: string | null = null
  _foe.copy(playerPosition)
  let best = useTravel.getState().map === 'campus' ? _foe.distanceToSquared(pos) : Infinity
  for (const [rid, r] of remotes) {
    if (r.map !== 'campus') continue
    const d = _r.set(r.target.x, r.target.y, r.target.z).distanceToSquared(pos)
    if (d < best) {
      best = d
      id = rid
      _foe.copy(_r)
    }
  }
  return { id, position: _foe }
}

/** An enemy blow: on our student, or sent to the player it hit */
export function hurtPlayer(id: string | null, damage: number, from: THREE.Vector3) {
  if (id === null) useCombat.getState().hurt(damage, from)
  else send({ t: 'hurt', to: id, d: damage, f: [from.x, from.y, from.z] })
}

/** A big alert for everyone in the room (wave start and end), with an optional DH bonus each */
export function announce(title: string, text: string, icon: string, seconds: number, bonus = 0, reason = '') {
  useUi.getState().showAlert(title, text, icon, seconds)
  if (bonus) usePlayer.getState().earnDH(bonus, reason)
  send({ t: 'alert', title, text, icon, s: seconds, bonus, reason })
}

const _from = new THREE.Vector3()
onNet((msg) => {
  switch (msg.t) {
    case 'hurt': {
      const f = msg.f as [number, number, number]
      useCombat.getState().hurt(msg.d as number, _from.set(...f))
      break
    }
    case 'hit': {
      const handler = enemyHitHandlers.get(msg.k as number)
      const f = msg.f as [number, number, number]
      handler?.(msg.d as number, new THREE.Vector3(...f), msg.kn as number, !!msg.h, msg.from!)
      break
    }
    case 'ko':
      usePlayer.getState().earnDH(msg.dh as number, msg.name as string)
      break
    case 'alert':
      useUi.getState().showAlert(msg.title as string, msg.text as string, msg.icon as string, msg.s as number)
      if (msg.bonus) usePlayer.getState().earnDH(msg.bonus as number, msg.reason as string)
      break
  }
})

/** Send one of our hits on a ghost enemy to the host */
export function sendHit(key: number, damage: number, from: THREE.Vector3, knock: number, heavy: boolean) {
  const host = useNet.getState().host
  if (host) send({ t: 'hit', to: host, k: key, d: damage, f: [from.x, from.y, from.z], kn: knock, h: heavy })
}
