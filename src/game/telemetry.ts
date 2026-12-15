import { version } from '../../package.json'
import { fpsBucket, STATS_LIMITS, STATS_PATH, type StatsBatch, type StatsEvent, type StatsEventName } from '../../shared/telemetry'
import { useMenu } from './menu'
import { SERVER_HTTP, useNet } from './net'
import { useSettings } from './settings'
import { IS_TOUCH } from './touch'

// Anonymous stats for the owner's dashboard (party/stats.ts, /admin). A random id kept in this
// browser, no name, no IP. Events wait in a queue and go in one batch every 60 s and when the
// page is hidden. Nothing is sent when "Envoyer des statistiques anonymes" is off, nor from the
// dev server unless ?telemetry is in the URL. A server that doesn't take them yet: nothing happens.

const ON_HERE = !import.meta.env.DEV || new URLSearchParams(location.search).has('telemetry')
const EVERY_MS = 60_000
const QUEUE_MAX = 100
const ERRORS_MAX = 5
const PERF_AFTER_S = 60

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')
function anonId() {
  try {
    let id = localStorage.getItem('ensa.anon')
    if (!id || !/^[0-9a-f]{24}$/.test(id)) localStorage.setItem('ensa.anon', (id = randomId()))
    return id
  } catch {
    return randomId()
  }
}
const ANON = anonId()
/** New every page load */
const SESSION = randomId()

let queue: StatsEvent[] = []
const enabled = () => ON_HERE && useSettings.getState().telemetry

/** Something happened worth counting (dropped at once when stats are off) */
export function track(e: StatsEventName, data: Record<string, unknown> = {}) {
  if (!enabled()) return
  queue.push({ e, ...data })
  if (queue.length > QUEUE_MAX) queue = queue.slice(-QUEUE_MAX)
}

function mode() {
  const n = useNet.getState()
  return n.status === 'online' ? n.mode : 'solo'
}

/** Sends what is queued (at most 50 events; the rest wait for the next batch) */
function flush(heartbeat: boolean) {
  if (!enabled()) {
    queue = []
    return
  }
  if (heartbeat && !document.hidden) queue.push({ e: 'hb', menu: useMenu.getState().open })
  if (!queue.length) return
  const events = queue.slice(0, STATS_LIMITS.events)
  queue = queue.slice(STATS_LIMITS.events)
  const batch: StatsBatch = { anon: ANON, session: SESSION, v: version, device: IS_TOUCH ? 'phone' : 'desktop', mode: mode(), events }
  const body = JSON.stringify(batch)
  if (body.length > STATS_LIMITS.bodyBytes) return
  const url = SERVER_HTTP + STATS_PATH
  try {
    // text/plain: no CORS preflight, and sendBeacon still goes when the tab closes
    if (navigator.sendBeacon?.(url, new Blob([body], { type: 'text/plain' }))) return
    fetch(url, { method: 'POST', body, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(() => {})
  } catch {
    // never let the stats break the game
  }
}

/** Uncaught errors, cut to 200 characters, at most 5 a session */
let errors = 0
function trackError(message: unknown) {
  if (errors >= ERRORS_MAX) return
  errors++
  track('error', { msg: String(message ?? 'unknown').slice(0, 200) })
}

/** The average fps over the first 60 s of play (not counting menus or a hidden tab), once */
function watchFps() {
  let frames = 0
  let time = 0
  let last = performance.now()
  const step = (t: number) => {
    const dt = (t - last) / 1000
    last = t
    if (!useMenu.getState().open && !document.hidden && dt < 1) {
      frames++
      time += dt
    }
    if (time >= PERF_AFTER_S) return track('perf', { fps: fpsBucket(frames / time) })
    requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

let installed = false
export function installTelemetry() {
  if (installed) return
  installed = true
  setInterval(() => flush(true), EVERY_MS)
  // the first heartbeat soon after the page opens, so a short visit still counts
  setTimeout(() => flush(true), 5_000)
  document.addEventListener('visibilitychange', () => document.hidden && flush(false))
  addEventListener('pagehide', () => flush(false))
  addEventListener('error', (e) => trackError(e.message))
  addEventListener('unhandledrejection', (e) => trackError(e.reason instanceof Error ? e.reason.message : e.reason))
  watchFps()
  // Leaving the start menu starts a run (the game's code isn't loaded yet the first time, so
  // run.ts can't see it); a game over or "Rejouer" is counted in run.ts
  useMenu.subscribe((s, prev) => {
    if (prev.open && !s.open) {
      track('run_start', { team: useNet.getState().status === 'online' })
      // straight away, so the dashboard shows the game within seconds, not at the next minute
      // (once the mode is known: the room's mode arrives just after the menu closes)
      setTimeout(() => flush(true), 2_000)
    }
  })
}

if (import.meta.env.DEV) (window as unknown as { __telemetry: unknown }).__telemetry = { queue: () => queue, flush, track, ANON, SESSION }
