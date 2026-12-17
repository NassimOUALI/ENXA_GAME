import * as THREE from 'three'
import type { CharacterAction } from './character/characters'
import { useCombat } from './combat'
import { clampNum, fromHost, isHost, num, onNet, remotes, send, str, useNet, vec3 } from './net'
import { playerPosition } from './Player'
import { countKO } from './run'
import { ENEMY_STATUSES, FX_MAX_DURATION, FX_MAX_V, type EnemyFx, type EnemyStatus } from './effects'
import { unlockFromNet } from './progress'
import { hasStatus } from './effects'
import { usePlayer } from './stats'
import { useTravel } from './travel'
import { useUi } from './ui'
import type { EliteMod } from './Enemy'

// Co-op glue for the fights. The host's enemies are the real ones: they chase the nearest
// player and send blows to whoever they hit. The others see copies (GhostEnemy) and send their
// hits to the host. Rewards for a K.O. go to whoever landed it.

/** What the host's enemies look like right now, sent to the others ~10 times a second */
/** elite: its modifier (an elite enemy), armour: a Blindé's armour still holds */
export type EnemySnapshot = { kind: string; x: number; y: number; z: number; yaw: number; action: CharacterAction; hp: number; max: number; flashAt: number; elite?: EliteMod; armour?: boolean }
export const hostEnemies = new Map<number, EnemySnapshot>()

/** Host side: a client's hit on one of our enemies, handled by that enemy (registered by key) */
export const enemyHitHandlers = new Map<number, (damage: number, from: THREE.Vector3, knock: number, heavy: boolean, by: string, fx?: EnemyFx[]) => void>()

const _foe = new THREE.Vector3()
const _r = new THREE.Vector3()
/**
 * The player nearest to `pos`, on the host's map (where the enemies are), not counting anyone who
 * is down: null id = this game's own student (also the answer when nobody is left standing)
 */
export function nearestFoe(pos: THREE.Vector3): { id: string | null; position: THREE.Vector3 } {
  let id: string | null = null
  const map = useTravel.getState().map
  _foe.copy(playerPosition)
  // Down, or invisible (an item): the enemies look for someone else
  let best = useCombat.getState().down || hasStatus('invisible') ? Infinity : _foe.distanceToSquared(pos)
  for (const [rid, r] of remotes) {
    if (r.map !== map || r.hp <= 0) continue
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
export function hurtPlayer(id: string | null, damage: number, from: THREE.Vector3, by: string, knock?: number) {
  if (id === null) useCombat.getState().hurt(damage, from, { by, knock })
  else send({ t: 'hurt', to: id, d: damage, f: [from.x, from.y, from.z], k: by, ...(knock ? { kn: knock } : {}) })
}

/** A blast (an Explosif elite): every standing student on this map within `radius` of `pos` is hurt */
export function hurtPlayersNear(pos: THREE.Vector3, radius: number, damage: number, by: string) {
  if (!useCombat.getState().down && playerPosition.distanceTo(pos) < radius) useCombat.getState().hurt(damage, pos, { by, knock: 9 })
  const map = useTravel.getState().map
  for (const [id, r] of remotes) {
    if (r.map !== map || r.hp <= 0) continue
    if (_r.set(r.target.x, r.target.y, r.target.z).distanceTo(pos) < radius) hurtPlayer(id, damage, pos, by, 9)
  }
}

/** A big alert for everyone in the room (wave start and end), with an optional DH bonus each */
export function announce(title: string, text: string, icon: string, seconds: number, bonus = 0, reason = '') {
  useUi.getState().showAlert(title, text, icon, seconds)
  if (bonus) usePlayer.getState().earnDH(bonus, reason)
  send({ t: 'alert', title, text, icon, s: seconds, bonus, reason })
}

// Limits for what other games may claim (the real game never goes past these)
const MAX_ENEMY_HIT = 120 // strongest blow: a boss at the top wave buff is ~80 (32 x 2.5); some margin
const MAX_PLAYER_HIT = 300 // strongest weapon on the heaviest combo hit: ~280
const MAX_KNOCK = 15
const MAX_KO_DH = 1500 // biggest K.O. drop: a boss late on (capped at 1500)
const MIN_HIT_GAP = 0.12 // s between two hits from one player (fastest combos: ~0.35 s a move)
const HIT_RANGE = 7 // m from where that player last said they were (reach + lag)
const RANGED_HIT_RANGE = 22 // the Coin Launcher reaches 18 m
const MAX_FX = 3 // statuses one hit can carry

/** The wave the host last told us about (ClientWaves keeps it up to date) */
export const waveSeen = { wave: 1 }

/** Host side: when each player last hit, to refuse impossible hit rates */
const lastHit = new Map<string, number>()
/** When the last blows from the host's enemies landed on us */
const hurtTimes: number[] = []

const _from = new THREE.Vector3()
onNet((msg) => {
  switch (msg.t) {
    case 'hurt': {
      // Only the host's enemies hurt us
      const f = vec3(msg.f)
      const d = num(msg.d, 0, MAX_ENEMY_HIT)
      if (!fromHost(msg) || !f || d === null) return
      // At most ~8 blows a second, whatever the host sends (9 enemies on a 1.6 s cooldown: ~6)
      const now = performance.now() / 1000
      hurtTimes.push(now)
      while (hurtTimes.length && now - hurtTimes[0] > 1) hurtTimes.shift()
      if (hurtTimes.length > 8) return
      const by = typeof msg.k === 'string' && /^[a-z0-9-]{1,24}$/.test(msg.k) ? msg.k : 'unknown'
      const knock = msg.kn === undefined ? undefined : (num(msg.kn, 0, MAX_KNOCK) ?? undefined)
      useCombat.getState().hurt(d, _from.set(...f), { by, knock })
      break
    }
    case 'hit': {
      // Another player says they hit one of our enemies: check it could really have happened
      if (!isHost() || !msg.from) return
      const handler = enemyHitHandlers.get(msg.k as number)
      const f = vec3(msg.f)
      const d = num(msg.d, 0, MAX_PLAYER_HIT)
      const who = remotes.get(msg.from)
      const enemy = hostEnemies.get(msg.k as number)
      if (!handler || !f || d === null || !who || who.map !== useTravel.getState().map || !enemy) return
      const now = performance.now() / 1000
      if (now - (lastHit.get(msg.from) ?? -Infinity) < MIN_HIT_GAP) return
      if (Math.hypot(enemy.x - who.target.x, enemy.z - who.target.z) > (msg.r === 1 ? RANGED_HIT_RANGE : HIT_RANGE)) return
      lastHit.set(msg.from, now)
      handler(Math.round(d), new THREE.Vector3(...f), clampNum(msg.kn, 0, MAX_KNOCK), msg.h === true, msg.from, readFx(msg.fx))
      break
    }
    case 'ko': {
      const dh = num(msg.dh, 0, MAX_KO_DH)
      if (!fromHost(msg) || dh === null) return
      usePlayer.getState().earnDH(Math.round(dh), str(msg.name, 40))
      countKO()
      break
    }
    case 'alert': {
      if (!fromHost(msg)) return
      useUi.getState().showAlert(str(msg.title, 60), str(msg.text, 120), str(msg.icon, 4), clampNum(msg.s, 1, 6, 3))
      // A boss beaten in the host's game opens its filière here too
      unlockFromNet(msg.u)
      // Wave bonus: 15 DH per wave number, so it can't be more than the wave reached allows
      const bonus = num(msg.bonus, 0, 15 * waveSeen.wave + 15)
      if (bonus) usePlayer.getState().earnDH(Math.round(bonus), str(msg.reason, 40))
      break
    }
  }
})

/** Send one of our hits on a ghost enemy to the host */
export function sendHit(key: number, damage: number, from: THREE.Vector3, knock: number, heavy: boolean, fx?: EnemyFx[], ranged = false) {
  const host = useNet.getState().host
  if (host) send({ t: 'hit', to: host, k: key, d: damage, f: [from.x, from.y, from.z], kn: knock, h: heavy, ...(fx?.length ? { fx } : {}), ...(ranged ? { r: 1 } : {}) })
}

/** Statuses on a teammate's hit: only known ones, a few, short and not too strong */
function readFx(raw: unknown): EnemyFx[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const out: EnemyFx[] = []
  for (const f of raw.slice(0, MAX_FX)) {
    if (!f || typeof f !== 'object' || !ENEMY_STATUSES.has((f as EnemyFx).s)) continue
    const d = num((f as EnemyFx).d, 0, FX_MAX_DURATION)
    const v = (f as EnemyFx).v === undefined ? undefined : num((f as EnemyFx).v, 0, FX_MAX_V)
    if (d === null || v === null) continue
    out.push({ s: (f as EnemyFx).s as EnemyStatus, d, v })
  }
  return out
}
