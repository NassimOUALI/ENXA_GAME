import { unlock, useAchievements } from './achievements'
import { useCombat } from './combat'
import { useHs } from './hideSeek'
import { rules, useNet } from './net'
import { PERKS, usePerks } from './perks'
import { BOSS_UNLOCKS, useProgress } from './progress'
import { usePvp } from './pvp'
import { useRun } from './run'
import { useWaves, waveBosses } from './Waves'

// Watches what the game already keeps and unlocks the Succès (achievements.ts). Imported once by
// the game, like xp.ts. The few that need a moment the stores don't show are hooked where they
// happen: run.ts (Examen won), stats.ts (buy), Revive (a teammate back up), pvp.ts (team round won).

const mode = () => (useNet.getState().status === 'online' ? useNet.getState().mode : 'coop')

// ---- Waves ----
/** performance.now() / 1000 when the wave being fought started (to know if we were hit since) */
let waveStart = 0
useWaves.subscribe((s, prev) => {
  if (s.phase === 'fighting' && prev.phase !== 'fighting') waveStart = performance.now() / 1000
  if (!(s.wave === prev.wave + 1 && prev.phase === 'fighting')) return
  const cleared = prev.wave
  const c = useCombat.getState()
  unlock('wave_1')
  if (cleared >= 10) unlock('wave_10')
  if (cleared >= 20) unlock('wave_20')
  // Survie: one life, so still standing means we never fell
  if (mode() === 'survie' && cleared >= 10 && !c.down) unlock('survie_10')
  const prof = rules().waveSet === 'bosses' || waveBosses(cleared).length > 0
  if (prof && !c.down && c.hurtAt < waveStart) unlock('boss_clean')
})

// ---- Profs beaten (the flags are saved, so ones beaten before the Succès existed count too) ----
function checkBosses() {
  const flags = useProgress.getState().flags
  const beaten = Object.values(BOSS_UNLOCKS).filter((b) => flags.includes(b.flag)).length
  if (beaten >= 1) unlock('boss_1')
  if (beaten >= 3) unlock('boss_3')
}
checkBosses()
useProgress.subscribe(checkBosses)

// ---- K.O.s ----
useRun.subscribe((s, prev) => {
  if (s.kos <= prev.kos) return
  const kos = useAchievements.getState().kos + s.kos - prev.kos
  useAchievements.setState({ kos })
  if (kos >= 100) unlock('ko_100')
  if (s.kos >= 50) unlock('ko_run_50')
})

// ---- Perks ----
usePerks.subscribe((s) => {
  if (PERKS.every((p) => s.taken.includes(p.id))) unlock('perks_all')
})

// ---- PvP: our K.O.s in this game (the score itself starts again each round) ----
let pvpKos = 0
useNet.subscribe((s, prev) => {
  if (s.room !== prev.room) pvpKos = 0
})
usePvp.subscribe((s, prev) => {
  const me = useNet.getState().id
  if (!me || (s.kills[me] ?? 0) <= (prev.kills[me] ?? 0)) return
  pvpKos++
  unlock('pvp_1')
  if (pvpKos >= 10) unlock('pvp_10')
})

// ---- Cache-cache: a round just ended ----
useHs.subscribe((s, prev) => {
  const me = useNet.getState().id
  if (s.phase !== 'end' || prev.phase === 'end' || !me) return
  if (s.seeker === me && s.reason === 'all') unlock('hide_all')
  if (s.seeker !== me && s.reason === 'time' && !s.caught.includes(me)) unlock('hide_safe')
})
