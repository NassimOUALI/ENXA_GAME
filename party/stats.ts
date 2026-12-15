import { DurableObject } from 'cloudflare:workers'
import { isModeId } from '../shared/modes'
import { STATS_EVENTS, STATS_LIMITS, type Field, type StatsEventName } from '../shared/telemetry'

// The anonymous stats behind the owner's dashboard (one Durable Object named "main").
// The game sends batches of events (src/game/telemetry.ts, shared/telemetry.ts); only the events
// and fields listed in shared/telemetry.ts are kept, numbers are clamped, and nothing names a
// player: an anonymous id made in their browser, no IP address. Anyone who reads the game's code
// can send made-up numbers, so this is for getting a feel for the game, not for exact figures.
//
// In memory: who sent a heartbeat in the last 2 minutes (= playing now) and the rate limits.
// In SQLite, per day (UTC): counters (`counters`, one row per day and key, such as 'wave:7' or
// 'buy:gen_msemen'), the players seen (`players`), the sessions with their length (`sessions`)
// and the errors grouped by message (`errors`). Days older than 90 days are deleted once a day.

const LIVE_MS = 2 * 60_000
/** Batches per anonymous id: a burst of 3, then one every 20 s */
const BURST = 3
const REFILL_MS = 20_000
const KEEP_DAYS = 90
const DAY_MS = 86_400_000
const ID = /^[0-9a-f]{24}$/
const KEY_PART = /^[A-Za-z0-9_-]+$/
const CONTROL = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g

export type LiveSession = { anon: string; at: number; mode: string; menu: boolean; device: string }

export const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10)

/** One field, as shared/telemetry.ts says it should be (undefined: dropped) */
function cleanField(f: Field, v: unknown): number | string | boolean | undefined {
  if ('n' in f) return typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(f.n[1], Math.max(f.n[0], v))) : undefined
  if ('b' in f) return v === true
  if (typeof v !== 'string') return undefined
  if ('id' in f) return v.length <= f.id && KEY_PART.test(v) ? v : undefined
  if ('ids' in f) {
    const ids = v.split(',').filter((s) => s.length <= 24 && KEY_PART.test(s)).slice(0, f.ids)
    return ids.length ? ids.join(',') : undefined
  }
  const text = v.replace(CONTROL, '').replace(/\s+/g, ' ').trim().slice(0, f.text)
  return text || undefined
}

/** An event with only its known fields, or null for an unknown event */
function cleanEvent(raw: unknown): { e: StatsEventName; f: Record<string, number | string | boolean> } | null {
  if (!raw || typeof raw !== 'object') return null
  const e = (raw as { e?: unknown }).e
  if (typeof e !== 'string' || !Object.hasOwn(STATS_EVENTS, e)) return null
  const spec = STATS_EVENTS[e as StatsEventName] as Record<string, Field>
  const f: Record<string, number | string | boolean> = {}
  for (const [k, field] of Object.entries(spec)) {
    const v = cleanField(field, (raw as Record<string, unknown>)[k])
    if (v !== undefined) f[k] = v
  }
  return { e: e as StatsEventName, f }
}

export class Stats extends DurableObject<object> {
  sql: SqlStorage
  sessionsNow = new Map<string, LiveSession>()
  limits = new Map<string, { tokens: number; at: number }>()

  constructor(ctx: DurableObjectState, env: object) {
    super(ctx, env)
    this.sql = ctx.storage.sql
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS counters (day TEXT NOT NULL, key TEXT NOT NULL, n REAL NOT NULL, PRIMARY KEY (day, key));
      CREATE TABLE IF NOT EXISTS players (day TEXT NOT NULL, anon TEXT NOT NULL, PRIMARY KEY (day, anon));
      CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, day TEXT NOT NULL, device TEXT NOT NULL, first INTEGER NOT NULL, last INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS sessions_day ON sessions (day);
      CREATE TABLE IF NOT EXISTS errors (day TEXT NOT NULL, msg TEXT NOT NULL, n INTEGER NOT NULL, last INTEGER NOT NULL, PRIMARY KEY (day, msg));
    `)
  }

  add(day: string, key: string, by = 1) {
    this.sql.exec('INSERT INTO counters (day, key, n) VALUES (?, ?, ?) ON CONFLICT (day, key) DO UPDATE SET n = n + excluded.n', day, key, by)
  }
  max(day: string, key: string, v: number) {
    this.sql.exec('INSERT INTO counters (day, key, n) VALUES (?, ?, ?) ON CONFLICT (day, key) DO UPDATE SET n = MAX(n, excluded.n)', day, key, v)
  }

  /** A batch from a game (the body of POST /stats/events): kept, malformed, or too soon after the last */
  async ingest(body: string): Promise<'ok' | 'bad' | 'busy'> {
    if (body.length > STATS_LIMITS.bodyBytes) return 'bad'
    let b: Record<string, unknown>
    try {
      b = JSON.parse(body)
    } catch {
      return 'bad'
    }
    const anon = typeof b.anon === 'string' && ID.test(b.anon) ? b.anon : null
    const session = typeof b.session === 'string' && ID.test(b.session) ? b.session : null
    if (!anon || !session || !Array.isArray(b.events)) return 'bad'
    if (!this.allow(anon)) return 'busy'
    const device = b.device === 'phone' ? 'phone' : 'desktop'
    const version = typeof b.v === 'string' && /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(b.v) ? b.v : 'unknown'
    const mode = b.mode === 'solo' || isModeId(b.mode) ? (b.mode as string) : 'solo'

    const now = Date.now()
    const day = dayOf(now)
    // a new session today: count it once, with its device and game version
    const known = this.sql.exec('SELECT 1 FROM sessions WHERE id = ?', session).toArray().length > 0
    if (known) this.sql.exec('UPDATE sessions SET last = ? WHERE id = ?', now, session)
    else {
      this.sql.exec('INSERT INTO sessions (id, day, device, first, last) VALUES (?, ?, ?, ?, ?)', session, day, device, now, now)
      this.add(day, 'sessions')
      this.add(day, `device:${device}`)
      this.add(day, `version:${version}`)
    }
    this.sql.exec('INSERT OR IGNORE INTO players (day, anon) VALUES (?, ?)', day, anon)

    for (const raw of b.events.slice(0, STATS_LIMITS.events)) {
      const ev = cleanEvent(raw)
      if (ev) this.count(day, now, ev.e, ev.f, { session, anon, mode, device })
    }
    await this.keepTidy()
    return 'ok'
  }

  count(day: string, now: number, e: StatsEventName, f: Record<string, number | string | boolean>, who: { session: string; anon: string; mode: string; device: string }) {
    switch (e) {
      case 'hb': {
        this.sessionsNow.set(who.session, { anon: who.anon, at: now, mode: who.mode, menu: f.menu === true, device: who.device })
        // the most students in a game at once (the start menu doesn't count)
        this.max(day, 'peak', this.playingNow().filter((s) => !s.menu).length)
        break
      }
      case 'run_start':
        this.add(day, 'runs_started')
        break
      case 'run_end': {
        const wave = Number(f.wave ?? 0)
        this.add(day, 'runs')
        this.add(day, `wave:${wave}`)
        this.max(day, 'best_wave', wave)
        this.add(day, f.team ? 'runs:team' : 'runs:solo')
        this.add(day, 'run_secs', Number(f.secs ?? 0))
        if (typeof f.cause === 'string') this.add(day, `ko:${f.cause}`)
        break
      }
      case 'boss_beaten':
        if (typeof f.boss !== 'string') break
        this.add(day, `boss:${f.boss}`)
        this.add(day, `boss_wave:${f.boss}`, Number(f.wave ?? 0))
        break
      case 'buy': {
        if (typeof f.item !== 'string') break
        const price = Number(f.price ?? 0)
        this.add(day, `buy:${f.item}`)
        this.add(day, `buy_dh:${f.item}`, price)
        this.add(day, 'dh_spent', price)
        break
      }
      case 'perk':
        if (typeof f.offered === 'string') for (const p of f.offered.split(',')) this.add(day, `perk_offered:${p}`)
        if (typeof f.picked === 'string') this.add(day, `perk_picked:${f.picked}`)
        break
      case 'room_join_failed':
        if (typeof f.why === 'string') this.add(day, `join_fail:${f.why}`)
        break
      case 'error':
        if (typeof f.msg !== 'string') break
        this.sql.exec('INSERT INTO errors (day, msg, n, last) VALUES (?, ?, 1, ?) ON CONFLICT (day, msg) DO UPDATE SET n = n + 1, last = excluded.last', day, f.msg, now)
        break
      case 'perf':
        if (typeof f.fps === 'string') this.add(day, `fps:${f.fps}`)
        break
    }
  }

  /** A burst of 3 batches, then one every 20 s, per anonymous id */
  allow(anon: string) {
    const now = Date.now()
    if (this.limits.size > 20_000) for (const [id, old] of this.limits) if (now - old.at > REFILL_MS * BURST) this.limits.delete(id)
    const l = this.limits.get(anon) ?? { tokens: BURST, at: now }
    l.tokens = Math.min(BURST, l.tokens + (now - l.at) / REFILL_MS)
    l.at = now
    this.limits.set(anon, l)
    if (l.tokens < 1) return false
    l.tokens -= 1
    return true
  }

  /** Sessions that sent a heartbeat in the last 2 minutes (forgets the older ones) */
  playingNow(): LiveSession[] {
    const now = Date.now()
    for (const [id, s] of this.sessionsNow) if (now - s.at > LIVE_MS) this.sessionsNow.delete(id)
    return [...this.sessionsNow.values()]
  }

  // ---- For the dashboard (party/admin.ts) ----

  /** Who is here right now: in a game by mode, and on the start menu */
  live() {
    const now = this.playingNow()
    const byMode: Record<string, number> = {}
    for (const s of now) if (!s.menu) byMode[s.mode] = (byMode[s.mode] ?? 0) + 1
    return { playing: now.filter((s) => !s.menu).length, menu: now.filter((s) => s.menu).length, byMode, phones: now.filter((s) => s.device === 'phone').length }
  }

  /** The totals of the last `days` days (today included): counters, players, sessions, errors */
  report(days: number) {
    const since = dayOf(Date.now() - (days - 1) * DAY_MS)
    const counters: Record<string, number> = {}
    for (const r of this.sql.exec<{ key: string; sum: number; top: number }>('SELECT key, SUM(n) AS sum, MAX(n) AS top FROM counters WHERE day >= ? GROUP BY key', since)) {
      // a maximum stays a maximum over several days; the rest add up
      counters[r.key] = r.key === 'peak' || r.key === 'best_wave' ? r.top : r.sum
    }
    const players = this.sql.exec<{ n: number }>('SELECT COUNT(DISTINCT anon) AS n FROM players WHERE day >= ?', since).one().n
    const s = this.sql.exec<{ n: number; avg: number | null; total: number | null }>('SELECT COUNT(*) AS n, AVG(last - first) AS avg, SUM(last - first) AS total FROM sessions WHERE day >= ?', since).one()
    const errors = this.sql.exec<{ msg: string; n: number; last: number }>('SELECT msg, SUM(n) AS n, MAX(last) AS last FROM errors WHERE day >= ? GROUP BY msg ORDER BY n DESC LIMIT 30', since).toArray()
    return { days, since, counters, players, sessions: { count: s.n, avgMs: s.avg ?? 0, totalMs: s.total ?? 0 }, errors, daily: this.daily(days), previous: this.previous(days) }
  }

  /** Day by day over the period (at least the last 14 days, so "today" has a trend too) */
  daily(days: number) {
    const span = Math.max(days, 14)
    const since = dayOf(Date.now() - (span - 1) * DAY_MS)
    const rows: Record<string, { day: string; players: number; sessions: number; avgMs: number; runs: number; runsStarted: number; dhSpent: number; peak: number; bestWave: number }> = {}
    for (let i = span - 1; i >= 0; i--) {
      const day = dayOf(Date.now() - i * DAY_MS)
      rows[day] = { day, players: 0, sessions: 0, avgMs: 0, runs: 0, runsStarted: 0, dhSpent: 0, peak: 0, bestWave: 0 }
    }
    for (const r of this.sql.exec<{ day: string; n: number }>('SELECT day, COUNT(*) AS n FROM players WHERE day >= ? GROUP BY day', since)) if (rows[r.day]) rows[r.day].players = r.n
    for (const r of this.sql.exec<{ day: string; n: number; avg: number | null }>('SELECT day, COUNT(*) AS n, AVG(last - first) AS avg FROM sessions WHERE day >= ? GROUP BY day', since)) {
      if (!rows[r.day]) continue
      rows[r.day].sessions = r.n
      rows[r.day].avgMs = r.avg ?? 0
    }
    const keys: Record<string, 'runs' | 'runsStarted' | 'dhSpent' | 'peak' | 'bestWave'> = { runs: 'runs', runs_started: 'runsStarted', dh_spent: 'dhSpent', peak: 'peak', best_wave: 'bestWave' }
    for (const r of this.sql.exec<{ day: string; key: string; n: number }>(`SELECT day, key, n FROM counters WHERE day >= ? AND key IN ('runs', 'runs_started', 'dh_spent', 'peak', 'best_wave')`, since)) {
      if (rows[r.day]) rows[r.day][keys[r.key]] = r.n
    }
    return Object.values(rows)
  }

  /** The same totals for the period just before (to compare): yesterday for "today", the 7 days before... */
  previous(days: number) {
    const from = dayOf(Date.now() - (2 * days - 1) * DAY_MS)
    const to = dayOf(Date.now() - (days - 1) * DAY_MS) // excluded
    const players = this.sql.exec<{ n: number }>('SELECT COUNT(DISTINCT anon) AS n FROM players WHERE day >= ? AND day < ?', from, to).one().n
    const s = this.sql.exec<{ n: number; avg: number | null; total: number | null }>('SELECT COUNT(*) AS n, AVG(last - first) AS avg, SUM(last - first) AS total FROM sessions WHERE day >= ? AND day < ?', from, to).one()
    const sum = (key: string) => this.sql.exec<{ n: number | null }>('SELECT SUM(n) AS n FROM counters WHERE day >= ? AND day < ? AND key = ?', from, to, key).one().n ?? 0
    const top = (key: string) => this.sql.exec<{ n: number | null }>('SELECT MAX(n) AS n FROM counters WHERE day >= ? AND day < ? AND key = ?', from, to, key).one().n ?? 0
    return { players, sessions: s.n, avgMs: s.avg ?? 0, totalMs: s.total ?? 0, runs: sum('runs'), runSecs: sum('run_secs'), dhSpent: sum('dh_spent'), peak: top('peak'), bestWave: top('best_wave') }
  }

  /** Wrong passwords at /admin: at most 5 a minute (for everyone, since no IP is kept) */
  badLogins: number[] = []
  loginBlocked() {
    const now = Date.now()
    this.badLogins = this.badLogins.filter((t) => now - t < 60_000)
    return this.badLogins.length >= 5
  }
  loginFailed() {
    this.badLogins.push(Date.now())
  }

  /** Once a day: forget the days older than 90 days, and the rate limits nobody uses */
  async keepTidy() {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + DAY_MS)
  }
  async alarm() {
    const cutoff = dayOf(Date.now() - KEEP_DAYS * DAY_MS)
    for (const table of ['counters', 'players', 'sessions', 'errors']) this.sql.exec(`DELETE FROM ${table} WHERE day < ?`, cutoff)
    const now = Date.now()
    for (const [anon, l] of this.limits) if (now - l.at > REFILL_MS * BURST) this.limits.delete(anon)
    await this.ctx.storage.setAlarm(now + DAY_MS)
  }
}
