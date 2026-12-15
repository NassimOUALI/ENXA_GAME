import { create } from 'zustand'

// The start menu: shown when the game opens, before anything moves. Solo or co-op.

const params = new URLSearchParams(location.search)
/** Dev test URLs (?spawn, ?top, ?play, ?at) go straight into the game */
const SKIP = import.meta.env.DEV && (params.has('spawn') || params.has('top') || params.has('play') || params.has('at'))

export const NAME_MAX = 16
const NAME_KEY = 'ensa.name'

type MenuState = { open: boolean; mode: 'solo' | 'coop' | null }
export const useMenu = create<MenuState>(() => ({ open: !SKIP, mode: SKIP ? 'solo' : null }))

/** Room code from a shared link (?room=ABCD), if any */
export const LINK_ROOM = (params.get('room') ?? '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4) || null

export function savedName() {
  return localStorage.getItem(NAME_KEY) ?? ''
}
export function cleanName(name: string) {
  return name.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX)
}
export function saveName(name: string) {
  localStorage.setItem(NAME_KEY, name)
}

// ---- Best wave (shown on the start menu, kept between visits) ----
// Modes with a last wave (Examen final): the fastest win, in seconds
const timeKey = (mode: string) => `ensa.bestTime.${mode}`
export function bestTime(mode: string) {
  const n = Number(localStorage.getItem(timeKey(mode)))
  return Number.isFinite(n) && n > 0 ? n : 0
}
/** Saves the time if it beats the mode's record (or is the first); returns whether it did */
export function saveBestTime(seconds: number, mode: string) {
  const best = bestTime(mode)
  if (best && seconds >= best) return false
  localStorage.setItem(timeKey(mode), String(Math.round(seconds * 10) / 10))
  return true
}

// One record per mode with waves: co-op (and solo) keep the old key, others get their own
const BEST_KEY = 'ensa.bestWave'
const bestKey = (mode: string) => (mode === 'coop' ? BEST_KEY : `${BEST_KEY}.${mode}`)
export function bestWave(mode = 'coop') {
  const n = Number(localStorage.getItem(bestKey(mode)))
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}
/** Saves the wave if it beats the mode's record; returns whether it did */
export function saveBestWave(wave: number, mode = 'coop') {
  if (wave <= bestWave(mode)) return false
  localStorage.setItem(bestKey(mode), String(Math.floor(wave)))
  return true
}
