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
const BEST_KEY = 'ensa.bestWave'
export function bestWave() {
  const n = Number(localStorage.getItem(BEST_KEY))
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}
/** Saves the wave if it beats the record; returns whether it did */
export function saveBestWave(wave: number) {
  if (wave <= bestWave()) return false
  localStorage.setItem(BEST_KEY, String(Math.floor(wave)))
  return true
}
