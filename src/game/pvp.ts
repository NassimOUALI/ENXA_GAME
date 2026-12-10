import * as THREE from 'three'
import { create } from 'zustand'
import { useCombat } from './combat'
import { CURB_HEIGHT, mapPixelToWorld, SPAWN_POINTS } from './constants'
import { sfx } from './fx'
import { savedName } from './menu'
import { isHost, isPvp, onNet, remotes, send, useNet } from './net'
import { useUi } from './ui'

// PvP rooms: the students fight each other instead of the waves.
//
// Each attacker's game decides its own hits (like hits on co-op ghost enemies): the other players
// are targets in combat.ts, and a hit on one is sent to that player as a 'pvp' message. The server
// checks it (damage cap, reach, rate) before passing it on. The victim's game applies it, and when
// their health runs out it tells everyone who got the K.O. ('kill'); every game keeps the score.

/** First to this many K.O.s wins the round; then the score starts again */
export const WIN_KILLS = 10
/** s of protection after a respawn (can't be hit, can't hit) */
const SHIELD_TIME = 2.5
/** A K.O. counts for the last player who hit you within this many seconds */
const CREDIT_TIME = 6
/** Most entries in the kill feed */
const FEED_MAX = 4

/**
 * PvP damage from a raw hit (attack x move multiplier). Weapons still matter, but much less than
 * against enemies: bare fists take about 3 combos to K.O. someone, the best weapons about 1.5,
 * never a one-shot. Defense is not taken off on top (the curve already evens things out).
 */
export function pvpDamage(raw: number) {
  return Math.max(1, Math.round(10 * Math.sqrt(Math.max(0, raw) / 10)))
}

type FeedEntry = { key: number; killer: string; victim: string; at: number }
type PvpState = {
  kills: Record<string, number>
  deaths: Record<string, number>
  feed: FeedEntry[]
  /** performance.now() / 1000 until which we can't be hit (just respawned) */
  shieldedUntil: number
}
export const usePvp = create<PvpState>(() => ({ kills: {}, deaths: {}, feed: [], shieldedUntil: 0 }))

const now = () => performance.now() / 1000
/** Who hit us last, for the K.O. credit */
let lastHitBy: { id: string; at: number } | null = null
let feedKey = 0

export const shielded = () => now() < usePvp.getState().shieldedUntil

/** A player's name, ours included */
export function nameOf(id: string | null | undefined) {
  if (!id) return '?'
  if (id === useNet.getState().id) return savedName() || 'Toi'
  return useNet.getState().players[id]?.name ?? '?'
}

/** Counts a K.O. (killer may be null: fell off the world, or nobody hit them lately) */
function record(killer: string | null, victim: string) {
  const s = usePvp.getState()
  const kills = { ...s.kills }
  const deaths = { ...s.deaths, [victim]: (s.deaths[victim] ?? 0) + 1 }
  if (killer) kills[killer] = (kills[killer] ?? 0) + 1
  const feed = [...s.feed, { key: ++feedKey, killer: killer ?? '', victim, at: now() }].slice(-FEED_MAX)
  usePvp.setState({ kills, deaths, feed })
  if (killer === useNet.getState().id) sfx('ko')
  // Round over: everyone's game sees the same K.O.s, so everyone shows it and starts again
  if (killer && kills[killer] >= WIN_KILLS) {
    useUi.getState().showAlert(`${nameOf(killer)} gagne la manche`, `${WIN_KILLS} K.O. · nouvelle manche`, '🏆', 4)
    usePvp.setState({ kills: {}, deaths: {} })
  }
}

/**
 * Our student is down (Player calls this before respawning): tell everyone who got the K.O.,
 * then come back protected. Returns where to respawn on the campus.
 */
export function knockedOut(): [number, number, number] {
  const me = useNet.getState().id!
  const killer = lastHitBy && now() - lastHitBy.at < CREDIT_TIME ? lastHitBy.id : null
  lastHitBy = null
  record(killer, me)
  send({ t: 'kill', killer })
  if (killer) useUi.getState().showAlert('K.O.', `par ${nameOf(killer)}`, '💥', 2)
  usePvp.setState({ shieldedUntil: now() + SHIELD_TIME })
  return pickSpawn()
}

/** The campus spawn point farthest from everyone else */
function pickSpawn(): [number, number, number] {
  let best = SPAWN_POINTS[0]
  let bestD = -1
  for (const px of SPAWN_POINTS) {
    const [x, z] = mapPixelToWorld(...px)
    let nearest = Infinity
    for (const r of remotes.values()) if (r.map === 'campus') nearest = Math.min(nearest, Math.hypot(r.target.x - x, r.target.z - z))
    // a little randomness so you don't always land on the same spot
    const d = Math.min(nearest, 200) + Math.random() * 15
    if (d > bestD) {
      bestD = d
      best = px
    }
  }
  const [x, z] = mapPixelToWorld(...best)
  return [x, CURB_HEIGHT + 2, z]
}

const _from = new THREE.Vector3()
onNet((msg) => {
  switch (msg.t) {
    case 'welcome':
      usePvp.setState({ kills: {}, deaths: {}, feed: [], shieldedUntil: 0 })
      break
    // Another player hit us
    case 'pvp': {
      if (!isPvp() || shielded() || useCombat.getState().hp <= 0) break
      lastHitBy = { id: msg.from!, at: now() }
      const f = msg.f as [number, number, number]
      useCombat.getState().hurt(msg.d as number, _from.set(...f), { knock: msg.kn as number, pierce: true })
      break
    }
    // Someone else went down
    case 'kill':
      record((msg.killer as string | null) ?? null, msg.from!)
      break
    // Someone joined: the host tells them the score so far
    case 'hello':
      if (isPvp() && isHost()) {
        const s = usePvp.getState()
        send({ t: 'pvp-score', to: msg.from, kills: s.kills, deaths: s.deaths })
      }
      break
    case 'pvp-score':
      usePvp.setState({ kills: (msg.kills as Record<string, number>) ?? {}, deaths: (msg.deaths as Record<string, number>) ?? {} })
      break
    case 'leave': {
      const id = msg.id as string
      const s = usePvp.getState()
      const kills = { ...s.kills }
      const deaths = { ...s.deaths }
      delete kills[id]
      delete deaths[id]
      usePvp.setState({ kills, deaths })
      break
    }
  }
})

if (import.meta.env.DEV) Object.assign(window, { __pvp: usePvp })
