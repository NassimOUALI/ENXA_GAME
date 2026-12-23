import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { AMPHI_SPAWNS } from './amphiPlan'
import { fToPx } from './buildingPlans'
import { CURB_HEIGHT, mapPixelToWorld, SPAWN_POINTS } from './constants'
import { BOSSES, Enemy, enemyScale, ELITE_CHANCE, ELITE_FROM_WAVE, ELITE_IDS, ELITES, ENEMY_TYPES, waveBuff, type EliteMod, type EnemyKind, type EnemyType } from './Enemy'
import { sfx } from './fx'
import { playerPosition } from './Player'
import { announce, hostEnemies, waveSeen } from './coop'
import { MAP_ORDER } from '../../shared/protocol'
import { GhostEnemy, ghosts } from './GhostEnemy'
import { useMenu } from './menu'
import { clearShots, Projectiles } from './projectiles'
import { inMenu } from './pause'
import { endRun, useRun } from './run'
import { cheatDeath, useCombat } from './combat'
import { action, fromHost, num, onNet, online, remotes, rules, send, useNet, useRules } from './net'
import { type MapId, useTravel } from './travel'

// ---------------------------------------------------------------------------------------------
// Fighting in waves: a wave of Graded comes at the student from round the courtyard; when the
// last one is down, a DH bonus, and the next, bigger and tougher wave starts when the student
// says so (the button on the wave badge, or Entrée). The waves follow the student everywhere:
// go into a building and the enemies still standing come in after you.
// ---------------------------------------------------------------------------------------------
const MIN_SPAWN_DISTANCE = 12 // m: enemies never appear right next to the student
const MAX_ALIVE = 9 // at most this many on the field at once; the rest join as others fall
const NEAREST_SPAWNS = 3 // enemies come in at one of this many far-enough points nearest the student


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

/** Examen final (waveSet 'bosses'): one teacher per wave, in turn, 20% stronger each wave */
export const examBoss = (n: number): EnemyKind => BOSSES[(n - 1) % BOSSES.length]
export const examBuff = (n: number) => 1 + 0.2 * Math.max(0, n - 1)
/** Who comes in wave n, and how much stronger, in this room's mode */
/** Dev only: window.__roster = ['monitor', ...] makes every wave those enemies (test scripts) */
const devRoster = () => (import.meta.env.DEV ? (window as unknown as { __roster?: EnemyKind[] }).__roster : undefined)
const rosterFor = (n: number) => devRoster()?.slice() ?? (rules().waveSet === 'bosses' ? [examBoss(n)] : waveRoster(n))
const buffFor = (n: number) => (rules().waveSet === 'bosses' ? examBuff(n) : waveBuff(n))
/** Dev only: window.__elite = 'explosif' (or 'any') makes every regular enemy an elite (test scripts) */
const devElite = () => (import.meta.env.DEV ? (window as unknown as { __elite?: EliteMod | 'any' }).__elite : undefined)
/** Elites: from wave 6, about 1 regular enemy in 10, one modifier each; never a teacher */
function withElites(kinds: EnemyKind[], wave: number): Queued[] {
  const forced = devElite()
  return kinds.map((kind) => {
    const may = !(ENEMY_TYPES[kind] as EnemyType).boss && rules().elites && (forced || (wave >= ELITE_FROM_WAVE && Math.random() < ELITE_CHANCE))
    if (!may) return { kind }
    return { kind, elite: forced && forced !== 'any' ? forced : ELITE_IDS[Math.floor(Math.random() * ELITE_IDS.length)] }
  })
}
/** Whether the last run ended in a win (a mode with a last wave), carried to the others in the wave message */
let lastRunWon = false

type WaveState = {
  wave: number // the current (or next) wave
  phase: 'waiting' | 'fighting'
  /** performance.now() / 1000 when the next wave starts (waiting) */
  nextAt: number
  left: number // enemies still standing or still to come in this wave
}
export const useWaves = create<WaveState>(() => ({ wave: 1, phase: 'waiting', nextAt: 0, left: 0 }))
// A new wave (or a new run): the Legendary Keystone's cheat_death is ready again
useWaves.subscribe((s, p) => {
  if (s.wave !== p.wave) cheatDeath.used = false
})

type Queued = { kind: EnemyKind; elite?: EliteMod }
type Spawned = Queued & { key: number; spawn: [number, number, number] }
let spawnKey = 0

/** Open floor where enemies can come in, on each map: x, floor height, z */
const px = (p: [number, number], y: number): [number, number, number] => {
  const [x, z] = mapPixelToWorld(p[0], p[1])
  return [x, y, z]
}
const SPAWNS: Record<MapId, [number, number, number][]> = {
  campus: SPAWN_POINTS.map((p) => px(p, CURB_HEIGHT)),
  // the library's room is 30 x 20 m round its centre: the open ends and the aisles along the long walls
  library: [[-14, 0, 0], [-14, 0, -9], [-14, 0, 9], [-2, 0, -9.2], [-2, 0, 9.2], [8, 0, -9], [8, 0, 9]],
  amphi: AMPHI_SPAWNS,
  // ground floors of H (atrium), F (atrium corners, clear of the stairs) and K (the hall)
  buildings: [px([190, 410], 0), px([255, 440], 0), px(fToPx(14, 24), 0), px(fToPx(-14, -24), 0), px([410, 165], 0), px([490, 240], 0)],
}

const AVOID_STUCK = 25 // m: an enemy put back after getting stuck doesn't come in near that spot again

/** Where an enemy comes in; `stuckAt`: where it got stuck (it's put back somewhere else, not on the same route) */
function pickSpawn(kind: EnemyKind, stuckAt?: { x: number; z: number }): [number, number, number] {
  const points = SPAWNS[useTravel.getState().map]
  const dist = (p: [number, number, number]) => Math.hypot(p[0] - playerPosition.x, p[2] - playerPosition.z)
  let far = points.filter((p) => dist(p) > MIN_SPAWN_DISTANCE)
  // small rooms: if nothing is far enough, the farthest point there is
  if (!far.length) far = [...points].sort((a, b) => dist(b) - dist(a)).slice(0, 1)
  // the nearest far-enough points, so they arrive quickly
  far.sort((a, b) => dist(a) - dist(b))
  if (stuckAt) {
    const away = far.filter((p) => Math.hypot(p[0] - stuckAt.x, p[2] - stuckAt.z) > AVOID_STUCK)
    if (away.length) far = away
  }
  // a teacher comes in at the nearest point far enough away, so the fight starts soon and in view
  const pool = !stuckAt && (ENEMY_TYPES[kind] as EnemyType).boss ? far.filter((p) => dist(p) > 18).slice(0, 1) : []
  if (!pool.length) pool.push(...far.slice(0, NEAREST_SPAWNS))
  const [x, y, z] = pool[Math.floor(Math.random() * pool.length)] ?? points[0]
  return [x + (Math.random() - 0.5) * 3, y + 1.1 * enemyScale(kind), z + (Math.random() - 0.5) * 3]
}

/** The last wave the student got to: the one being fought, or the last one cleared */
export function waveReached() {
  const w = useWaves.getState()
  return w.phase === 'fighting' ? w.wave : Math.max(0, w.wave - 1)
}

/** s everyone has to be down before the run ends (time to see it happen) */
const ALL_DOWN_DELAY = 2

/** Start the next wave now (host or solo; nothing happens during a wave, in a menu or on a client) */
export function startWave() {
  const w = useWaves.getState()
  if (w.phase !== 'waiting' || inMenu() || useCombat.getState().down) return
  const net = useNet.getState()
  if (net.status === 'online' && net.id !== net.host) return
  useWaves.setState({ nextAt: performance.now() / 1000 })
}
/** Maps in the order the co-op wave message carries them */
const MAP_IDS: readonly MapId[] = MAP_ORDER

/**
 * Runs the waves, on whatever map the student is on (mounted once, above the maps).
 * Co-op: only the host runs them (none in PvP rooms); the others see the host's enemies as ghosts (GhostEnemy).
 */
export function Waves() {
  const amHost = useNet((s) => s.status === 'off' || (s.status === 'online' && s.id === s.host))
  // Modes without waves (PvP): the students fight each other
  const waves = useRules().waves
  if (!waves) return null
  return amHost ? <HostWaves /> : <ClientWaves />
}

function HostWaves() {
  const [alive, setAlive] = useState<Spawned[]>([])
  const queue = useRef<Queued[]>([])
  const sentAt = useRef(0)
  /** When every student was first seen down (null: someone is standing) */
  const allDownAt = useRef<number | null>(null)
  // The wave as it was when this game became the host (read once: the setup below may run twice)
  const [atStart] = useState(() => ({ ...useWaves.getState(), online: online() }))
  const tookOver = useRef(false)

  // A run ended (here, or by going back to the menu): clear the field, back to wave 1
  useEffect(
    () =>
      useRun.subscribe((s, prev) => {
        if (s.id === prev.id) return
        queue.current = []
        setAlive([])
        hostEnemies.clear()
        clearShots()
        allDownAt.current = null
        useWaves.setState({ wave: 1, phase: 'waiting', nextAt: Infinity, left: 0 })
      }),
    [],
  )

  useEffect(() => {
    // A new host taking over (the host left) keeps the wave going: same number, and the enemies
    // that were still to beat come back in (the old host's copies went with them)
    const w = atStart
    const takeover = w.online && (w.wave > 1 || w.phase === 'fighting')
    if (takeover && w.phase === 'fighting' && w.left > 0) {
      queue.current = withElites(rosterFor(w.wave).slice(-w.left), w.wave)
      useWaves.setState({ wave: w.wave, phase: 'fighting', nextAt: Infinity, left: queue.current.length })
      if (!tookOver.current) announce("L'hôte est parti", `Tu prends le relais · la vague ${w.wave} continue`, '🔁', 3)
      tookOver.current = true
    } else useWaves.setState({ wave: takeover ? w.wave : 1, phase: 'waiting', nextAt: Infinity, left: 0 })
    // Entrée starts the next wave (not while typing in a field, or with a panel open)
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Enter' || e.repeat || (e.target as HTMLElement)?.tagName === 'INPUT') return
      startWave()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      useWaves.setState({ phase: 'waiting', left: 0 })
      hostEnemies.clear()
    }
  }, [])

  // One down: take it off the field, bring in the next from the queue, end the wave when all are down
  const gone = (key: number) => {
    setAlive((list) => list.filter((e) => e.key !== key))
    hostEnemies.delete(key)
    const left = useWaves.getState().left - 1
    useWaves.setState({ left })
    if (left <= 0) waveDone()
  }
  function waveDone() {
    const w = useWaves.getState()
    // the last wave of a mode that has one (Examen final): the run is won
    const last = rules().lastWave
    if (last && w.wave >= last) {
      lastRunWon = true
      endRun(useRun.getState().id + 1, w.wave, { team: online(), won: true })
      return
    }
    {
      const bonus = 15 * w.wave
      // no key in the text: it goes to the other players too, on a PC or a phone; the wave badge says how to start
      announce(`Vague ${w.wave} terminée`, `+${bonus} DH · prochaine : vague ${w.wave + 1}`, '🏆', 3.5, bonus, `Vague ${w.wave} terminée`)
      useWaves.setState({ wave: w.wave + 1, phase: 'waiting', nextAt: Infinity })
    }
  }

  // Into a building (or back out): the enemies still standing leave the old map and come in after
  // the student on the new one, the ones already down stay down
  const map = useTravel((t) => t.map)
  const lastMap = useRef(map)
  useEffect(() => {
    if (lastMap.current === map) return
    lastMap.current = map
    let down = 0
    const following: Queued[] = []
    for (const e of alive) {
      if ((hostEnemies.get(e.key)?.hp ?? 1) <= 0) down++
      else following.push({ kind: e.kind, elite: e.elite })
    }
    queue.current = [...following, ...queue.current]
    hostEnemies.clear()
    setAlive([])
    if (down) {
      const left = useWaves.getState().left - down
      useWaves.setState({ left })
      if (left <= 0 && !queue.current.length) waveDone()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map])

  useFrame(() => {
    const w = useWaves.getState()
    const now = performance.now() / 1000
    // Nothing starts while the start menu is up
    if (useMenu.getState().open) return
    // Every student down (solo: just ours): the run is over, for everyone in the room
    const allDown = useCombat.getState().down && Object.keys(useNet.getState().players).every((id) => (remotes.get(id)?.hp ?? 1) <= 0)
    if (!allDown) allDownAt.current = null
    else if (allDownAt.current === null) allDownAt.current = now
    else if (now - allDownAt.current >= ALL_DOWN_DELAY) {
      allDownAt.current = null
      lastRunWon = false
      endRun(useRun.getState().id + 1, waveReached(), { team: online() })
      return
    }
    if (w.phase === 'waiting' && now >= w.nextAt) {
      const roster = rosterFor(w.wave)
      queue.current = withElites(roster, w.wave)
      const elites = queue.current.filter((q) => q.elite).length
      useWaves.setState({ phase: 'fighting', left: roster.length })
      const strongest = roster[roster.length - 1]
      const exam = rules().waveSet === 'bosses'
      const teachers = exam ? roster : waveBosses(w.wave)
      const buff = buffFor(w.wave)
      const tougher = buff > 1 ? ` · ennemis +${Math.round((buff - 1) * 100)}%` : ''
      if (exam) announce(`Épreuve ${w.wave} / ${rules().lastWave}`, `${ENEMY_TYPES[roster[0]].name} entre dans la salle${buff > 1 ? ` · +${Math.round((buff - 1) * 100)}%` : ''}`, '📝', 3.5)
      else if (teachers.length) announce(`Vague ${w.wave} · BOSS`, `${teachers.map((k) => ENEMY_TYPES[k].name).join(' et ')} arrive${teachers.length > 1 ? 'nt' : ''} !${tougher}`, '🎓', 3.5)
      else announce(`Vague ${w.wave}`, `${roster.length} ennemis · jusqu'au niveau ${ENEMY_TYPES[strongest].level}${elites ? ` · ${elites} élite${elites > 1 ? 's' : ''}` : ''}${tougher}`, '⚔️', 2.5)
      sfx('windup')
    }
    // Bring enemies in while there is room on the field (not while the next map is loading)
    if (w.phase === 'fighting' && queue.current.length && alive.length < MAX_ALIVE && useTravel.getState().phase === 'idle') {
      const next = queue.current.shift()!
      setAlive((list) => [...list, { ...next, key: ++spawnKey, spawn: pickSpawn(next.kind) }])
    }
    // Co-op: the enemies and the wave, for the others, 10 times a second
    if (online() && now - sentAt.current >= 0.1) {
      sentAt.current = now
      const r2 = (v: number) => Math.round(v * 100) / 100
      // an elite's row carries two more: its modifier, and whether a Blindé's armour still holds (older games ignore them)
      const e = [...hostEnemies].map(([k, m]) => {
        const row = [k, m.kind, r2(m.x), r2(m.y), r2(m.z), r2(m.yaw), m.action, Math.round(m.hp), r2(m.flashAt), m.max]
        return m.elite ? [...row, m.elite, m.armour ? 1 : 0] : row
      })
      const fresh = useWaves.getState()
      send({ t: 'e', e, w: [fresh.wave, fresh.phase, lastRunWon ? 1 : 0, fresh.left, MAP_IDS.indexOf(useTravel.getState().map), useRun.getState().id] })
    }
  })

  // Everyone in the wave gets the same buff (fixed when they come in)
  const buff = buffFor(useWaves.getState().wave)
  return (
    <>
      {alive.map((e) => (
        <Enemy key={e.key} netKey={e.key} type={e.kind} elite={e.elite} spawn={e.spawn} buff={buff} onGone={() => gone(e.key)} relocate={(at) => pickSpawn(e.kind, at)} />
      ))}
      <Projectiles />
    </>
  )
}

/** Everyone but the host: the host's enemies, as they come in */
function ClientWaves() {
  const [keys, setKeys] = useState<number[]>([])
  useEffect(() => {
    useWaves.setState({ phase: 'waiting', nextAt: Infinity, left: 0 })
    // The host's run number: the first one heard is just taken; a new one means the run ended
    let knownRun: number | null = null
    const off = onNet((msg) => {
      // Only the host's enemies, and only what makes sense: known kinds, numbers in range
      if (msg.t !== 'e' || !fromHost(msg) || !Array.isArray(msg.w) || !Array.isArray(msg.e)) return
      const [wave, phase, won, left, mapIndex, runId] = msg.w as unknown[]
      const w = num(wave, 1, 10000)
      if (w === null || (phase !== 'waiting' && phase !== 'fighting')) return
      const run = num(runId, 0, 1e9)
      if (run !== null && run !== knownRun) {
        if (knownRun === null) useRun.setState({ id: run })
        else endRun(run, waveReached(), { team: true, won: won === 1 })
        knownRun = run
      }
      waveSeen.wave = w
      useWaves.setState({ wave: Math.floor(w), phase, nextAt: Infinity, left: Math.floor(num(left, 0, 1000) ?? 0) })
      // the host's enemies are on the host's map: none to show when this student is elsewhere
      const hostMap = MAP_IDS[Math.floor(num(mapIndex, 0, MAP_IDS.length - 1) ?? 0)]
      const rows = hostMap === useTravel.getState().map ? (msg.e as unknown[]).slice(0, 40) : []
      const seen = new Set<number>()
      let changed = false
      for (const row of rows) {
        if (!Array.isArray(row)) continue
        const [k, kind, x, y, z, yaw, act, hp, flashAt, maxHp, elite, armour] = row as unknown[]
        if (typeof kind !== 'string' || !Object.hasOwn(ENEMY_TYPES, kind)) continue
        const key = num(k, 0, 1e9)
        const px = num(x, -2000, 2000)
        const py = num(y, -2000, 2000)
        const pz = num(z, -2000, 2000)
        if (key === null || px === null || py === null || pz === null) continue
        // full health: at least the base, at most 10 times it (the wave buff, x2.5 for an elite)
        const base = ENEMY_TYPES[kind as EnemyKind].hp
        const max = Math.round(num(maxHp, base, base * 10) ?? base)
        const mod = typeof elite === 'string' && Object.hasOwn(ELITES, elite) ? (elite as EliteMod) : undefined
        const snap = { kind, x: px, y: py, z: pz, yaw: num(yaw, -10, 10) ?? 0, action: action(act), hp: num(hp, 0, max) ?? 0, flashAt: num(flashAt, -1e12, 1e12) ?? 0, max, elite: mod, armour: armour === 1 }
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
