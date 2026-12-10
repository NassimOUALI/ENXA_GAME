import { useFrame } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'
import { Enemy, ENEMY_TYPES, type EnemyKind } from './Enemy'
import { sfx } from './fx'
import { playerPosition } from './Player'
import { usePlayer } from './stats'
import { useUi } from './ui'

// ---------------------------------------------------------------------------------------------
// Fighting in waves: a wave of Graded comes at the student from round the courtyard; when the
// last one is down, a DH bonus and a short break, then the next, bigger and tougher wave.
// ---------------------------------------------------------------------------------------------

const FIRST_DELAY = 8 // s after arriving on campus
const BREAK = 10 // s between waves
const MIN_SPAWN_DISTANCE = 12 // m: enemies never appear right next to the student
const MAX_ALIVE = 9 // at most this many on the field at once; the rest join as others fall

/** Where enemies appear (map pixels): open ground round the courtyard and the gate */
const SPAWN_POINTS: [number, number][] = [
  [470, 400],
  [420, 330],
  [330, 420],
  [470, 450],
  [482, 760],
  [600, 780],
  [430, 702],
  [250, 585],
  [140, 500],
  [580, 112],
  [670, 160],
]

/** Cost of one enemy of each level in a wave's budget */
const COST: Record<EnemyKind, number> = { graded: 1, delegate: 2, monitor: 4, assistant: 7, head: 12 }
const ORDER: EnemyKind[] = ['graded', 'delegate', 'monitor', 'assistant', 'head']

/** Who comes in wave n (1, 2...): a growing budget, higher levels unlocked every two waves */
export function waveRoster(n: number): EnemyKind[] {
  let budget = 2 + n * 2
  const top = Math.min(ORDER.length - 1, Math.floor((n - 1) / 2)) // wave 1-2: level 1, 3-4: up to 2...
  const roster: EnemyKind[] = []
  // Every 5th wave opens with one of the strongest level unlocked so far
  if (n % 5 === 0) {
    roster.push(ORDER[top])
    budget -= COST[ORDER[top]]
  }
  while (budget > 0) {
    const affordable = ORDER.slice(0, top + 1).filter((k) => COST[k] <= budget)
    if (!affordable.length) break
    // lean toward the stronger ones as waves go on
    const k = affordable[Math.min(affordable.length - 1, Math.floor(Math.random() ** 0.7 * affordable.length))]
    roster.push(k)
    budget -= COST[k]
  }
  return roster.sort((a, b) => COST[a] - COST[b])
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

function pickSpawn(): [number, number, number] {
  const far = SPAWN_POINTS.map((px) => mapPixelToWorld(...px)).filter(([x, z]) => Math.hypot(x - playerPosition.x, z - playerPosition.z) > MIN_SPAWN_DISTANCE)
  // the nearer half of the far-enough points, so they arrive quickly
  far.sort((a, b) => Math.hypot(a[0] - playerPosition.x, a[1] - playerPosition.z) - Math.hypot(b[0] - playerPosition.x, b[1] - playerPosition.z))
  const pool = far.slice(0, Math.max(3, Math.ceil(far.length / 2)))
  const [x, z] = pool[Math.floor(Math.random() * pool.length)] ?? mapPixelToWorld(...SPAWN_POINTS[0])
  return [x + (Math.random() - 0.5) * 3, CURB_HEIGHT + 1.1, z + (Math.random() - 0.5) * 3]
}

/** Runs the waves on the campus. Leaving the campus and coming back starts again at wave 1. */
export function Waves() {
  const [alive, setAlive] = useState<Spawned[]>([])
  const queue = useRef<EnemyKind[]>([])

  useEffect(() => {
    useWaves.setState({ wave: 1, phase: 'waiting', nextAt: performance.now() / 1000 + FIRST_DELAY, left: 0 })
    return () => useWaves.setState({ phase: 'waiting', left: 0 })
  }, [])

  // One down: take it off the field, bring in the next from the queue, end the wave when all are down
  const gone = (key: number) => {
    setAlive((list) => list.filter((e) => e.key !== key))
    const w = useWaves.getState()
    const left = w.left - 1
    useWaves.setState({ left })
    if (left <= 0) {
      const bonus = 15 * w.wave
      usePlayer.getState().earnDH(bonus, `Vague ${w.wave} terminée`)
      useUi.getState().showAlert(`Vague ${w.wave} terminée`, `+${bonus} DH · la vague ${w.wave + 1} arrive dans ${BREAK} s`, '🏆', 3.5)
      useWaves.setState({ wave: w.wave + 1, phase: 'waiting', nextAt: performance.now() / 1000 + BREAK })
    }
  }

  useFrame(() => {
    const w = useWaves.getState()
    const now = performance.now() / 1000
    if (w.phase === 'waiting' && now >= w.nextAt) {
      const roster = waveRoster(w.wave)
      queue.current = roster
      useWaves.setState({ phase: 'fighting', left: roster.length })
      const strongest = roster[roster.length - 1]
      useUi.getState().showAlert(`Vague ${w.wave}`, `${roster.length} ennemis · jusqu'au niveau ${ENEMY_TYPES[strongest].level}`, '⚔️', 2.5)
      sfx('windup')
    }
    // Bring enemies in while there is room on the field
    if (w.phase === 'fighting' && queue.current.length && alive.length < MAX_ALIVE) {
      const kind = queue.current.shift()!
      setAlive((list) => [...list, { key: ++spawnKey, kind, spawn: pickSpawn() }])
    }
  })

  return (
    <>
      {alive.map((e) => (
        <Enemy key={e.key} type={e.kind} spawn={e.spawn} onGone={() => gone(e.key)} />
      ))}
    </>
  )
}

if (import.meta.env.DEV) (window as unknown as { __waves: typeof useWaves }).__waves = useWaves
