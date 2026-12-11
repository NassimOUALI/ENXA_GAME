import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { CURB_HEIGHT, mapPixelToWorld, SPAWN_POINTS } from './constants'
import { BOSSES, Enemy, enemyScale, ENEMY_TYPES, waveBuff, type EnemyKind, type EnemyType } from './Enemy'
import { sfx } from './fx'
import { playerPosition } from './Player'
import { announce, hostEnemies, waveSeen } from './coop'
import { GhostEnemy, ghosts } from './GhostEnemy'
import { useMenu } from './menu'
import { Projectiles } from './projectiles'
import { action, fromHost, num, onNet, online, send, useNet } from './net'

// ---------------------------------------------------------------------------------------------
// Fighting in waves: a wave of Graded comes at the student from round the courtyard; when the
// last one is down, a DH bonus and a short break, then the next, bigger and tougher wave.
// ---------------------------------------------------------------------------------------------

const FIRST_DELAY = 8 // s after arriving on campus
const BREAK = 10 // s between waves
const MIN_SPAWN_DISTANCE = 12 // m: enemies never appear right next to the student
const MAX_ALIVE = 9 // at most this many on the field at once; the rest join as others fall


/** Cost of one enemy of each level in a wave's budget */
const COST: Record<EnemyKind, number> = { graded: 1, delegate: 2, monitor: 4, assistant: 7, head: 12, 'boss-info': 20, 'boss-meca': 20, 'boss-gestion': 20 }
const ORDER: EnemyKind[] = ['graded', 'delegate', 'monitor', 'assistant', 'head']

/** The teachers who come in wave n: one every 5th wave, in turn; two at once from wave 20 */
export function waveBosses(n: number): EnemyKind[] {
  if (n % 5 !== 0) return []
  const i = n / 5 - 1
  return n >= 20 ? [BOSSES[i % 3], BOSSES[(i + 1) % 3]] : [BOSSES[i % 3]]
}

/** Who comes in wave n (1, 2...): a growing budget, higher levels unlocked every two waves */
export function waveRoster(n: number): EnemyKind[] {
  let budget = 2 + n * 2
  const top = Math.min(ORDER.length - 1, Math.floor((n - 1) / 2)) // wave 1-2: level 1, 3-4: up to 2...
  const roster: EnemyKind[] = []
  // Boss waves: half the usual crowd round the teacher(s)
  if (n % 5 === 0) budget = Math.ceil(budget / 2)
  while (budget > 0) {
    const affordable = ORDER.slice(0, top + 1).filter((k) => COST[k] <= budget)
    if (!affordable.length) break
    // lean toward the stronger ones as waves go on
    const k = affordable[Math.min(affordable.length - 1, Math.floor(Math.random() ** 0.7 * affordable.length))]
    roster.push(k)
    budget -= COST[k]
  }
  // the teachers come first, then the rest, weakest first
  return [...waveBosses(n), ...roster.sort((a, b) => COST[a] - COST[b])]
}

type WaveState = {
  wave: number // the current (or next) wave
  phase: 'waiting' | 'fighting'
  /** performance.now() / 1000 when the next wave starts (waiting) */
  nextAt: number
  left: number // enemies still standing or still to come in this wave
}
export const useWaves = create<WaveState>(() => ({ wave: 1, phase: 'waiting', nextAt: 0, left: 0 }))

type Spawned = { key: number; kind: EnemyKind; spawn: [number, number, number] }
let spawnKey = 0

function pickSpawn(kind: EnemyKind): [number, number, number] {
  const far = SPAWN_POINTS.map((px) => mapPixelToWorld(...px)).filter(([x, z]) => Math.hypot(x - playerPosition.x, z - playerPosition.z) > MIN_SPAWN_DISTANCE)
  // the nearer half of the far-enough points, so they arrive quickly
  far.sort((a, b) => Math.hypot(a[0] - playerPosition.x, a[1] - playerPosition.z) - Math.hypot(b[0] - playerPosition.x, b[1] - playerPosition.z))
  // a teacher comes in at the nearest point far enough away, so the fight starts soon and in view
  const pool = (ENEMY_TYPES[kind] as EnemyType).boss ? far.filter(([x, z]) => Math.hypot(x - playerPosition.x, z - playerPosition.z) > 18).slice(0, 1) : []
  if (!pool.length) pool.push(...far.slice(0, Math.max(3, Math.ceil(far.length / 2))))
  const [x, z] = pool[Math.floor(Math.random() * pool.length)] ?? mapPixelToWorld(...SPAWN_POINTS[0])
  return [x + (Math.random() - 0.5) * 3, CURB_HEIGHT + 1.1 * enemyScale(kind), z + (Math.random() - 0.5) * 3]
}

/**
 * Runs the waves on the campus. Leaving the campus and coming back starts again at wave 1.
 * Co-op: only the host runs them (none in PvP rooms); the others see the host's enemies as ghosts (GhostEnemy).
 */
export function Waves() {
  const amHost = useNet((s) => s.status === 'off' || (s.status === 'online' && s.id === s.host))
  // PvP rooms: the students fight each other, no waves
  const pvp = useNet((s) => s.status === 'online' && s.mode === 'pvp')
  if (pvp) return null
  return amHost ? <HostWaves /> : <ClientWaves />
}

function HostWaves() {
  const [alive, setAlive] = useState<Spawned[]>([])
  const queue = useRef<EnemyKind[]>([])
  const sentAt = useRef(0)

  useEffect(() => {
    // A new host taking over keeps the wave number; the wave starts again shortly
    const w = useWaves.getState()
    const takeover = online() && w.wave > 1
    useWaves.setState({ wave: takeover ? w.wave : 1, phase: 'waiting', nextAt: performance.now() / 1000 + (takeover ? 5 : FIRST_DELAY), left: 0 })
    return () => {
      useWaves.setState({ phase: 'waiting', left: 0 })
      hostEnemies.clear()
    }
  }, [])

  // One down: take it off the field, bring in the next from the queue, end the wave when all are down
  const gone = (key: number) => {
    setAlive((list) => list.filter((e) => e.key !== key))
    hostEnemies.delete(key)
    const w = useWaves.getState()
    const left = w.left - 1
    useWaves.setState({ left })
    if (left <= 0) {
      const bonus = 15 * w.wave
      announce(`Vague ${w.wave} terminée`, `+${bonus} DH · la vague ${w.wave + 1} arrive dans ${BREAK} s`, '🏆', 3.5, bonus, `Vague ${w.wave} terminée`)
      useWaves.setState({ wave: w.wave + 1, phase: 'waiting', nextAt: performance.now() / 1000 + BREAK })
    }
  }

  useFrame(() => {
    const w = useWaves.getState()
    const now = performance.now() / 1000
    // Nothing starts while the start menu is up
    if (useMenu.getState().open) {
      if (w.phase === 'waiting' && w.nextAt - now < FIRST_DELAY - 0.25) useWaves.setState({ nextAt: now + FIRST_DELAY })
      return
    }
    if (w.phase === 'waiting' && now >= w.nextAt) {
      const roster = waveRoster(w.wave)
      queue.current = roster
      useWaves.setState({ phase: 'fighting', left: roster.length })
      const strongest = roster[roster.length - 1]
      const teachers = waveBosses(w.wave)
      const buff = waveBuff(w.wave)
      const tougher = buff > 1 ? ` · ennemis +${Math.round((buff - 1) * 100)}%` : ''
      if (teachers.length) announce(`Vague ${w.wave} · BOSS`, `${teachers.map((k) => ENEMY_TYPES[k].name).join(' et ')} arrive${teachers.length > 1 ? 'nt' : ''} !${tougher}`, '🎓', 3.5)
      else announce(`Vague ${w.wave}`, `${roster.length} ennemis · jusqu'au niveau ${ENEMY_TYPES[strongest].level}${tougher}`, '⚔️', 2.5)
      sfx('windup')
    }
    // Bring enemies in while there is room on the field
    if (w.phase === 'fighting' && queue.current.length && alive.length < MAX_ALIVE) {
      const kind = queue.current.shift()!
      setAlive((list) => [...list, { key: ++spawnKey, kind, spawn: pickSpawn(kind) }])
    }
    // Co-op: the enemies and the wave, for the others, 10 times a second
    if (online() && now - sentAt.current >= 0.1) {
      sentAt.current = now
      const r2 = (v: number) => Math.round(v * 100) / 100
      const e = [...hostEnemies].map(([k, m]) => [k, m.kind, r2(m.x), r2(m.y), r2(m.z), r2(m.yaw), m.action, Math.round(m.hp), r2(m.flashAt), m.max])
      const fresh = useWaves.getState()
      send({ t: 'e', e, w: [fresh.wave, fresh.phase, r2(Math.max(0, fresh.nextAt - now)), fresh.left] })
    }
  })

  // Everyone in the wave gets the same buff (fixed when they come in)
  const buff = waveBuff(useWaves.getState().wave)
  return (
    <>
      {alive.map((e) => (
        <Enemy key={e.key} netKey={e.key} type={e.kind} spawn={e.spawn} buff={buff} onGone={() => gone(e.key)} />
      ))}
      <Projectiles />
    </>
  )
}

/** Everyone but the host: the host's enemies, as they come in */
function ClientWaves() {
  const [keys, setKeys] = useState<number[]>([])
  useEffect(() => {
    useWaves.setState({ phase: 'waiting', nextAt: performance.now() / 1000 + FIRST_DELAY, left: 0 })
    const off = onNet((msg) => {
      // Only the host's enemies, and only what makes sense: known kinds, numbers in range
      if (msg.t !== 'e' || !fromHost(msg) || !Array.isArray(msg.w) || !Array.isArray(msg.e)) return
      const [wave, phase, inS, left] = msg.w as unknown[]
      const w = num(wave, 1, 10000)
      if (w === null || (phase !== 'waiting' && phase !== 'fighting')) return
      waveSeen.wave = w
      useWaves.setState({ wave: Math.floor(w), phase, nextAt: performance.now() / 1000 + (num(inS, 0, 60) ?? 0), left: Math.floor(num(left, 0, 1000) ?? 0) })
      const seen = new Set<number>()
      let changed = false
      for (const row of (msg.e as unknown[]).slice(0, 40)) {
        if (!Array.isArray(row)) continue
        const [k, kind, x, y, z, yaw, act, hp, flashAt, maxHp] = row as unknown[]
        if (typeof kind !== 'string' || !Object.hasOwn(ENEMY_TYPES, kind)) continue
        const key = num(k, 0, 1e9)
        const px = num(x, -2000, 2000)
        const py = num(y, -2000, 2000)
        const pz = num(z, -2000, 2000)
        if (key === null || px === null || py === null || pz === null) continue
        // full health: at least the base, at most 10 times it (the wave buff)
        const base = ENEMY_TYPES[kind as EnemyKind].hp
        const max = Math.round(num(maxHp, base, base * 10) ?? base)
        const snap = { kind, x: px, y: py, z: pz, yaw: num(yaw, -10, 10) ?? 0, action: action(act), hp: num(hp, 0, max) ?? 0, flashAt: num(flashAt, -1e12, 1e12) ?? 0, max }
        seen.add(key)
        const g = ghosts.get(key)
        if (g) g.snap = snap
        else {
          ghosts.set(key, { snap, pos: new THREE.Vector3(px, py, pz), yaw: snap.yaw, fresh: true })
          changed = true
        }
      }
      for (const k of ghosts.keys())
        if (!seen.has(k)) {
          ghosts.delete(k)
          changed = true
        }
      if (changed) setKeys([...ghosts.keys()])
    })
    return () => {
      off()
      ghosts.clear()
    }
  }, [])
  return (
    <>
      {keys.map((k) => (
        <GhostEnemy key={k} netKey={k} />
      ))}
      <Projectiles />
    </>
  )
}

if (import.meta.env.DEV) (window as unknown as { __waves: typeof useWaves }).__waves = useWaves
