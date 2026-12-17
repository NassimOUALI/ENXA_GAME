import * as THREE from 'three'
import { useSettings } from './settings'

// ---------------------------------------------------------------------------------------------
// Fight "feel": hit-stop (animations freeze for a few hundredths of a second on impact),
// camera shake, floating damage numbers and small synthesized sounds (no audio files).
// Everything is plain module state read every frame, so nothing here re-renders React.
// ---------------------------------------------------------------------------------------------

const now = () => performance.now() / 1000

export const fx = {
  /** Animations hold their pose until this time */
  freezeUntil: 0,
  /** Camera shake strength, 0..1, decays by itself (see Player) */
  shake: 0,
  /** Slow motion: enemies, throws and animations run at `slowScale` until this time */
  slowUntil: 0,
  slowScale: 1,
}

export function hitStop(seconds: number) {
  fx.freezeUntil = Math.max(fx.freezeUntil, now() + seconds)
}
export const isFrozen = () => now() < fx.freezeUntil

/** Slow the world down to `scale` (0.4 = 40%) for a moment (a perfect dodge) */
export function slowMo(seconds: number, scale: number) {
  fx.slowUntil = now() + seconds
  fx.slowScale = scale
}
/** How fast the world runs right now: 1, or less during slow motion */
export const timeScale = () => (now() < fx.slowUntil ? fx.slowScale : 1)

export function shake(amount: number) {
  fx.shake = Math.min(1, Math.max(fx.shake, amount))
}

// ---- floating numbers ---------------------------------------------------------------------------
export type PopupKind = 'hit' | 'heavy' | 'ko' | 'hurt' | 'crit' | 'status'
export type Popup = { pos: THREE.Vector3; text: string; kind: PopupKind; at: number; drift: number; el?: HTMLDivElement }
/** Read and drawn by CombatFx */
export const popups: Popup[] = []

export function popup(pos: THREE.Vector3, text: string, kind: PopupKind = 'hit') {
  popups.push({ pos: pos.clone(), text, kind, at: now(), drift: (Math.random() - 0.5) * 0.6 })
}

// ---- sounds ----------------------------------------------------------------------------------
export type Sound = 'swing' | 'hit' | 'heavy' | 'hurt' | 'ko' | 'windup' | 'click' | 'buzz'
let ctx: AudioContext | null = null
let noiseBuf: AudioBuffer | null = null
/** Every sound goes through this, at the volume from the settings */
let master: GainNode | null = null

function audio() {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    if (!master) {
      master = ctx.createGain()
      master.connect(ctx.destination)
    }
    master.gain.value = useSettings.getState().volume
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate)
      const d = noiseBuf.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    }
    return ctx
  } catch {
    return null
  }
}

/** A filtered noise burst (the slap / whoosh) */
function noise(c: AudioContext, at: number, dur: number, freq: number, q: number, gain: number, sweepTo?: number) {
  const src = c.createBufferSource()
  src.buffer = noiseBuf
  const f = c.createBiquadFilter()
  f.type = 'bandpass'
  f.frequency.setValueAtTime(freq, at)
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, at + dur)
  f.Q.value = q
  const g = c.createGain()
  g.gain.setValueAtTime(gain, at)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  src.connect(f).connect(g).connect(master!)
  src.start(at)
  src.stop(at + dur + 0.02)
}

/** A falling sine (the thump in the chest) */
function thump(c: AudioContext, at: number, dur: number, from: number, to: number, gain: number) {
  const o = c.createOscillator()
  o.frequency.setValueAtTime(from, at)
  o.frequency.exponentialRampToValueAtTime(to, at + dur)
  const g = c.createGain()
  g.gain.setValueAtTime(gain, at)
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
  o.connect(g).connect(master!)
  o.start(at)
  o.stop(at + dur + 0.02)
}

export function sfx(kind: Sound) {
  const c = audio()
  if (!c) return
  const t = c.currentTime
  const pitch = 0.9 + Math.random() * 0.2
  switch (kind) {
    case 'swing':
      noise(c, t, 0.12, 900 * pitch, 1.2, 0.06, 2600)
      break
    case 'windup':
      noise(c, t, 0.25, 400, 2, 0.05, 1200)
      break
    case 'hit':
      noise(c, t, 0.08, 1800 * pitch, 0.9, 0.35)
      thump(c, t, 0.12, 160 * pitch, 60, 0.45)
      break
    case 'heavy':
      noise(c, t, 0.14, 1200 * pitch, 0.8, 0.45)
      thump(c, t, 0.22, 120 * pitch, 40, 0.7)
      break
    case 'hurt':
      noise(c, t, 0.1, 700 * pitch, 1, 0.3)
      thump(c, t, 0.18, 110, 45, 0.55)
      break
    case 'click':
      noise(c, t, 0.03, 3000, 1, 0.2)
      break
    case 'buzz': {
      // a dull error buzz: a low square wave
      const o = c.createOscillator()
      o.type = 'square'
      o.frequency.value = 110
      const g = c.createGain()
      g.gain.setValueAtTime(0.06, t)
      g.gain.setValueAtTime(0.06, t + 0.35)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45)
      o.connect(g).connect(master!)
      o.start(t)
      o.stop(t + 0.5)
      break
    }
    case 'ko':
      thump(c, t, 0.45, 90, 30, 0.8)
      noise(c, t + 0.05, 0.35, 300, 0.7, 0.25, 120)
      break
  }
}
