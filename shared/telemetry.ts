// The anonymous stats events, shared by the game (src/game/telemetry.ts) and the server
// (party/stats.ts). The server keeps only the events and fields listed here, and clamps them.

export const STATS_PATH = '/stats/events'
export const STATS_LIMITS = { bodyBytes: 16 * 1024, events: 50 }

/**
 * A field's kind: a number clamped to [min, max]; an id (letters, digits, - and _, kept as a
 * counter key); a list of ids separated by commas; free text (only error messages); a yes/no.
 */
export type Field = { n: [number, number] } | { id: number } | { ids: number } | { text: number } | { b: true }

const wave: Field = { n: [0, 999] }
export const STATS_EVENTS = {
  /** Sent with every batch (every 60 s while the page is open and shown): "still here" */
  hb: { menu: { b: true } },
  run_start: { team: { b: true } },
  /** cause: what knocked the student out (enemy kind, boss, 'pvp'), or 'quit' */
  run_end: { wave, kos: { n: [0, 9999] }, dh: { n: [0, 1e6] }, secs: { n: [0, 86400] }, team: { b: true }, cause: { id: 24 } },
  boss_beaten: { boss: { id: 24 }, wave },
  /** a dodge roll; perfect: a hit came right as it started */
  dodge: { perfect: { b: true } },
  buy: { item: { id: 40 }, shop: { id: 40 }, price: { n: [0, 1e6] } },
  perk: { picked: { id: 24 }, offered: { ids: 3 } },
  room_join_failed: { why: { id: 16 } },
  error: { msg: { text: 200 } },
  perf: { fps: { id: 8 } },
  /** A Succès unlocked (src/game/achievements.ts), once per browser */
  achievement: { id: { id: 32 } },
} satisfies Record<string, Record<string, Field>>

export type StatsEventName = keyof typeof STATS_EVENTS
export type StatsEvent = { e: StatsEventName; [field: string]: unknown }
export type Device = 'desktop' | 'phone'
/** One POST: who sends (anonymous), then the events since the last one */
export type StatsBatch = { anon: string; session: string; v: string; device: Device; mode: string; events: StatsEvent[] }

/** The fps buckets of the 'perf' event */
export const FPS_BUCKETS = ['<20', '20-40', '40-60', '60+'] as const
export const fpsBucket = (fps: number) => (fps < 20 ? '<20' : fps < 40 ? '20-40' : fps < 60 ? '40-60' : '60+')
