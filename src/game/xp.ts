import { addXp, XP } from './profile'
import { useRun } from './run'
import { useWaves } from './Waves'
import { usePvp } from './pvp'
import { useNet } from './net'

// Experience from playing (profile.ts): each wave cleared, each enemy this student knocks out,
// each K.O. in PvP. Imported once by the game.

useWaves.subscribe((s, prev) => {
  if (s.wave === prev.wave + 1 && prev.phase === 'fighting') addXp(XP.wave)
})
useRun.subscribe((s, prev) => {
  if (s.kos > prev.kos) addXp((s.kos - prev.kos) * XP.ko)
})
usePvp.subscribe((s, prev) => {
  const me = useNet.getState().id
  if (me && (s.kills[me] ?? 0) > (prev.kills[me] ?? 0)) addXp(XP.pvpKo)
})
