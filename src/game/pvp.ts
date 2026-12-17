import * as THREE from 'three'
import { create } from 'zustand'
import { unlock } from './achievements'
import { playerHit, useCombat } from './combat'
import { CURB_HEIGHT, mapPixelToWorld, SPAWN_POINTS } from './constants'
import { sfx } from './fx'
import { savedName } from './menu'
import { clampNum, fromHost, isHost, isPvp, num, onNet, remotes, rules, send, teamOf, teammates, TEAMS, useNet, vec3 } from './net'
import { useUi } from './ui'

// PvP rooms: the students fight each other instead of the waves (first written in PR #1 by YChahidi).
//
// Each attacker's game decides its own hits, like hits on co-op ghost enemies: the other players are
// targets in combat.ts, and a hit on one is sent to that player as a 'pvp' message. The server checks
// it (damage cap, reach, rate) on the way, and the victim's game checks it again before applying it.
// When the victim goes down their game sends 'kill'; the server fills in who gets the credit (the
// last player who really hit them) and tells everyone, and every game keeps the score.

/** The most K.O.s a score can show (a round is won at the mode's scoreToWin, 10 or 15) */
const SCORE_MAX = 100
/** s of protection after a respawn (can't be hit, can't hit) */
const SHIELD_TIME = 2.5
/** Most entries in the kill feed */
const FEED_MAX = 4
/** Most damage one PvP hit may do (the server caps it too) */
const MAX_PVP_HIT = 60
/** m: an attacker farther than this from us (by their last position) can't have hit us */
const PVP_REACH = 8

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
let feedKey = 0

export const shielded = () => now() < usePvp.getState().shieldedUntil

/** Someone in the room right now (us included) */
const inRoom = (id: unknown): id is string => typeof id === 'string' && (id === useNet.getState().id || !!useNet.getState().players[id])

/** A player's name, ours included */
export function nameOf(id: string | null | undefined) {
  if (!id) return '?'
  if (id === useNet.getState().id) return savedName() || 'Toi'
  return useNet.getState().players[id]?.name ?? '?'
}

/** Counts a K.O. (killer null: fell off the world, or nobody hit them lately) */
function record(killer: string | null, victim: string) {
  const s = usePvp.getState()
  const kills = { ...s.kills }
  const deaths = { ...s.deaths, [victim]: (s.deaths[victim] ?? 0) + 1 }
  if (killer) kills[killer] = (kills[killer] ?? 0) + 1
  const feed = [...s.feed, { key: ++feedKey, killer: killer ?? '', victim, at: now() }].slice(-FEED_MAX)
  usePvp.setState({ kills, deaths, feed })
  const me = useNet.getState().id
  if (killer === me) sfx('ko')
  if (victim === me && killer) useUi.getState().showAlert('K.O.', `par ${nameOf(killer)}`, '💥', 2)
  // Round over: everyone's game sees the same K.O.s, so everyone shows it and starts again.
  // With teams, a team's K.O.s add up
  const win = rules().scoreToWin
  if (!killer || !win) return
  const team = teamOf(killer)
  const score = team >= 0 ? teamScore(kills, team) : kills[killer]
  if (score >= win) {
    if (team >= 0 && teamOf(useNet.getState().id) === team) unlock('team_win')
    useUi.getState().showAlert(team >= 0 ? `Les ${TEAMS[team].name} gagnent la manche` : `${nameOf(killer)} gagne la manche`, `${win} K.O. · nouvelle manche`, '🏆', 4)
    usePvp.setState({ kills: {}, deaths: {} })
  }
}

/** A team's K.O.s: its players' added up */
export function teamScore(kills: Record<string, number>, team: number) {
  let n = 0
  for (const [id, k] of Object.entries(kills)) if (teamOf(id) === team) n += k
  return n
}

/**
 * Our student is down (Player calls this before respawning): tell the server, which credits the
 * K.O. and tells everyone (us included); come back protected. Returns where to respawn on the campus.
 */
export function knockedOut(): [number, number, number] {
  send({ t: 'kill' })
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

/** A score table from the host, keeping only players in the room and believable numbers */
function cleanScores(raw: unknown, max: number) {
  const out: Record<string, number> = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = num(v, 0, max)
    if (inRoom(id) && n !== null) out[id] = Math.floor(n)
  }
  return out
}

const _from = new THREE.Vector3()
onNet((msg) => {
  switch (msg.t) {
    case 'welcome':
      usePvp.setState({ kills: {}, deaths: {}, feed: [], shieldedUntil: 0 })
      break
    // Another player hit us: check it could have happened before taking it
    case 'pvp': {
      if (!isPvp() || shielded() || useCombat.getState().hp <= 0 || !msg.from || teammates(msg.from, useNet.getState().id)) break
      const who = remotes.get(msg.from)
      const d = num(msg.d, 0, MAX_PVP_HIT)
      const f = vec3(msg.f)
      if (!who || d === null || !f) break
      if (Math.hypot(who.target.x - playerHit.position.x, who.target.z - playerHit.position.z) > PVP_REACH) break
      useCombat.getState().hurt(Math.round(d), _from.set(...f), { knock: clampNum(msg.kn, 0, 14, 4), pierce: true, by: 'pvp' })
      break
    }
    // Someone went down (the server says who got the credit)
    case 'kill': {
      if (!isPvp() || !inRoom(msg.from)) break
      record(inRoom(msg.killer) && msg.killer !== msg.from ? msg.killer : null, msg.from)
      break
    }
    // Someone joined: the host tells them the score so far
    case 'hello':
      if (isPvp() && isHost() && msg.from) {
        const s = usePvp.getState()
        send({ t: 'pvp-score', to: msg.from, kills: s.kills, deaths: s.deaths })
      }
      break
    case 'pvp-score':
      if (!isPvp() || !fromHost(msg)) break
      usePvp.setState({ kills: cleanScores(msg.kills, SCORE_MAX), deaths: cleanScores(msg.deaths, 1e6) })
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
