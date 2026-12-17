import { create } from 'zustand'
import { unlock } from './achievements'
import { lastBlow, useCombat } from './combat'
import { bestTime, saveBestTime, saveBestWave, bestWave, useMenu } from './menu'
import { rules, useNet } from './net'
import { clearPerks } from './perks'
import { energyMax, stat, usePlayer } from './stats'
import { track } from './telemetry'
import { useUi } from './ui'

// A run: from the first wave until everyone is knocked out (or the student goes back to the start
// menu). Counts what the student did, shows the results when it ends, and puts them back on their
// feet for the next one, at wave 1. DH and the bag are kept.
//
// Who decides that a run is over: the host (or the solo game), when every student is down
// (HostWaves). The run number goes out with the waves, so everyone in the room ends it together.

export type Results = {
  /** The wave the student was on when the run ended */
  wave: number
  kos: number
  dh: number
  seconds: number
  best: number
  record: boolean
  /** Co-op: the whole team went down */
  team: boolean
  /** Modes with a last wave (Examen final): it was beaten */
  won?: boolean
  /** That last wave (0: endless) */
  of: number
  /** The fastest win so far (s), and whether this one is it */
  bestTime: number
  timeRecord: boolean
}

type RunState = {
  /** The run number: goes up each time a run ends */
  id: number
  /** Enemies this student knocked out this run */
  kos: number
  /** DH earned this run */
  dh: number
  startedAt: number
  /** Results of the run that just ended (shown by the results panel) */
  results: Results | null
  /** Goes up when the student must go back to the map's spawn point (Player watches it) */
  respawn: number
  /** Co-op, while down: how far a teammate is through reviving us (0..1), and who */
  revive: { progress: number; by: string | null }
}

const now = () => performance.now() / 1000

export const useRun = create<RunState>(() => ({ id: 0, kos: 0, dh: 0, startedAt: now(), results: null, respawn: 0, revive: { progress: 0, by: null } }))

/** One more enemy knocked out by this student */
export function countKO() {
  useRun.setState((s) => ({ kos: s.kos + 1 }))
}

// DH earned: every rise of the wallet (spending only ever lowers it)
usePlayer.subscribe((s, prev) => {
  if (s.dh > prev.dh) useRun.setState((r) => ({ dh: r.dh + s.dh - prev.dh }))
})
// Leaving the start menu starts the count again
useMenu.subscribe((s, prev) => {
  if (prev.open && !s.open) useRun.setState({ kos: 0, dh: 0, startedAt: now() })
})

/**
 * The run is over: save the best wave, show the results (unless `show` is false: back to the
 * menu), and put the student back on their feet at the spawn point, ready for wave 1.
 * `id` is the new run number (the host's, in co-op). `wave` is the wave reached.
 */
export function endRun(id: number, wave: number, { show = true, team = false, won = false } = {}) {
  const r = useRun.getState()
  const net = useNet.getState()
  const mode = net.status === 'online' ? net.mode : 'coop'
  const seconds = now() - r.startedAt
  // a student lying K.O. lost the run; standing up means it was left (back to the menu)
  const cause = useCombat.getState().down || useCombat.getState().hp <= 0 ? lastBlow.by || 'unknown' : 'quit'
  track('run_end', { wave, kos: r.kos, dh: r.dh, secs: Math.round(seconds), team, cause })
  if (show) track('run_start', { team })
  const before = bestWave(mode)
  const record = saveBestWave(wave, mode)
  const of = rules().lastWave
  const timeRecord = won && saveBestTime(seconds, mode)
  // Succès: the banner waits for the results to close
  if (won && mode === 'examen') {
    unlock('examen')
    if (seconds < 300) unlock('examen_5min')
  }
  const results: Results | null = show ? { wave, kos: r.kos, dh: r.dh, seconds, best: Math.max(before, wave), record, team, won, of, bestTime: bestTime(mode), timeRecord } : null
  useRun.setState({ id, kos: 0, dh: 0, startedAt: now(), results, respawn: r.respawn + 1, revive: { progress: 0, by: null } })
  // this run's perks go: back to the health and energy the gear gives
  clearPerks()
  usePlayer.setState({ buffs: [], overTime: [], statuses: [] })
  const maxHp = Math.max(1, Math.round(stat('hp')))
  useCombat.setState({ maxHp, hp: maxHp, down: false })
  usePlayer.setState({ energy: energyMax(), stress: 0 })
  if (show) useUi.getState().open({ kind: 'results' })
}

/** Back on their feet where they lie, with part of their health (revived, or the wave was cleared) */
export function standUp(share = 0.5) {
  const c = useCombat.getState()
  if (!c.down) return
  useCombat.setState({ down: false, hp: Math.max(1, Math.round(c.maxHp * share)) })
  useRun.setState({ revive: { progress: 0, by: null } })
}

/** Co-op: the downed teammate this student is reviving right now (sent with our position) */
export const reviving = { target: null as string | null }
