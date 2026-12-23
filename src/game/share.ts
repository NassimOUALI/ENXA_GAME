import { renderSVG } from 'uqr'

// Sharing the game: the room link (the phone's share sheet, or copied on a PC), its QR code, the
// score picture of a run, and the service worker that lets Chrome install the game.

const BASE = import.meta.env.BASE_URL

/** The game's address, without the query (e.g. https://nassimouali.github.io/ENXA_GAME/) */
export function gameLink() {
  return new URL(BASE, location.href).toString()
}
/** The link that brings a friend into a room */
export function roomLink(room: string) {
  const url = new URL(BASE, location.href)
  url.search = `?room=${room}`
  return url.toString()
}

/** A phone or tablet (a finger, not a mouse): it gets the share sheet, a PC the clipboard */
const PHONE = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

/** Shared through the share sheet, copied, or neither (cancelled, or the browser said no) */
export type Shared = 'shared' | 'copied' | null

export async function inviteToRoom(room: string): Promise<Shared> {
  const url = roomLink(room)
  if (PHONE && navigator.share) {
    try {
      await navigator.share({ title: 'ENXA GAME', text: `Rejoins ma partie ENXA GAME : code ${room}`, url })
      return 'shared'
    } catch (e) {
      // cancelled: nothing to do; anything else: fall back to copying
      if ((e as Error).name === 'AbortError') return null
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    return 'copied'
  } catch {
    return null
  }
}

/** The room link as a QR code (an SVG data URL), for a friend's phone camera */
export function qrCode(text: string) {
  return `data:image/svg+xml;utf8,${encodeURIComponent(renderSVG(text, { border: 2, pixelSize: 8 }))}`
}

// ---- Installed (home screen / app) ----
/** Opened from the home screen or as an installed app (no browser bars) */
export function installed() {
  return (
    (typeof matchMedia !== 'undefined' && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches)) ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}
const ua = navigator.userAgent
/** iPhone or iPad (iPads say they are a Mac, but have a touch screen) */
const IOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
/** Safari itself: other iPhone browsers (Chrome, Firefox, Edge…) say so in their user agent */
const SAFARI = IOS && /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA|Instagram|FBAN|FBAV/.test(ua)
const TIP_KEY = 'ensa.iosTip'
/** The "add to home screen" tip: only in Safari on an iPhone, not installed, not dismissed */
export function showIosTip() {
  return SAFARI && !installed() && !localStorage.getItem(TIP_KEY)
}
export function dismissIosTip() {
  localStorage.setItem(TIP_KEY, '1')
}

// ---- Full screen ----
/** Android phones and tablets (a touch screen, not an iPhone): the page may take the whole screen,
 *  without the browser's bars. Not once installed: it opens without them already. */
export function canFullscreen() {
  return PHONE && !IOS && !installed() && typeof document.documentElement.requestFullscreen === 'function' && document.fullscreenEnabled !== false
}
/** iPhone Safari has no full screen for a game: putting it on the home screen gives it the whole screen */
export function fullscreenByHomeScreen() {
  return SAFARI && !installed()
}
export function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
  else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {})
}

/** Lets Chrome offer to install the game: its install prompt wants a service worker (public/sw.js) */
export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  addEventListener('load', () => navigator.serviceWorker.register(`${BASE}sw.js`, { scope: BASE }).catch(() => {}))
}

// ---- The score picture ----
export type ScoreCard = {
  /** The mode's name (Solo, Coop, Survie…) */
  mode: string
  /** What the run is about: "Vague 12", "Examen réussi"… */
  title: string
  /** The big number and what it is */
  value: string
  label: string
  /** The record line ("Nouveau record : vague 12 !", "Meilleure vague : 15") */
  record: string
  name: string
  kos: number
}

const W = 1080
const H = 1350

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

/** Draws the run's picture: the campus, the logo, the mode, the wave or time, the record, the name, the link */
export async function drawScore(s: ScoreCard) {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const g = canvas.getContext('2d')!
  // the logo gets a size first: Firefox won't draw an SVG without one on a canvas
  const svg = (await (await fetch(`${BASE}ui/logo.svg`)).text()).replace('<svg ', '<svg width="456" height="250" ')
  const logoUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  const [bg, logo] = await Promise.all([loadImage(`${BASE}ui/menu-background.webp`), loadImage(logoUrl)]).finally(() => URL.revokeObjectURL(logoUrl))
  // the campus, cut to fill the picture, darker so the text reads
  const k = Math.max(W / bg.width, H / bg.height)
  g.drawImage(bg, (W - bg.width * k) / 2, (H - bg.height * k) / 2, bg.width * k, bg.height * k)
  const shade = g.createLinearGradient(0, 0, 0, H)
  shade.addColorStop(0, 'rgba(10,14,22,0.35)')
  shade.addColorStop(0.45, 'rgba(10,14,22,0.75)')
  shade.addColorStop(1, 'rgba(10,14,22,0.92)')
  g.fillStyle = shade
  g.fillRect(0, 0, W, H)
  // the logo (456 × 250 in its own units)
  const lw = 760
  g.drawImage(logo, (W - lw) / 2, 50, lw, (lw * 250) / 456)

  g.textAlign = 'center'
  g.textBaseline = 'alphabetic'
  const text = (t: string, y: number, size: number, color: string, weight = 900) => {
    g.font = `${weight} ${size}px "Arial Black", Arial, Helvetica, sans-serif`
    g.lineWidth = size / 6
    g.strokeStyle = 'rgba(10,14,22,0.9)'
    g.lineJoin = 'round'
    g.strokeText(t, W / 2, y)
    g.fillStyle = color
    g.fillText(t, W / 2, y)
  }
  // the mode, in a gold pill
  g.font = '900 40px "Arial Black", Arial, sans-serif'
  const pill = g.measureText(s.mode.toUpperCase()).width + 70
  g.fillStyle = '#f2b632'
  g.beginPath()
  g.roundRect((W - pill) / 2, 520, pill, 72, 36)
  g.fill()
  g.fillStyle = '#1f1300'
  g.fillText(s.mode.toUpperCase(), W / 2, 572)

  text(s.title, 690, 64, '#ffffff')
  text(s.label.toUpperCase(), 790, 38, '#8fd3ff')
  text(s.value, 960, 190, '#ffcf4a')
  text(s.record, 1050, 44, '#ffffff', 700)
  text(`${s.name} · ${s.kos} ennemi${s.kos > 1 ? 's' : ''} mis K.O.`, 1130, 38, '#c9d4e3', 700)
  text(gameLink().replace(/^https?:\/\//, '').replace(/\/$/, ''), 1270, 36, '#8fd3ff', 700)
  return canvas
}

/** The run's picture as a file, ready before the button is pressed (the share sheet must open at once) */
export async function scoreFile(s: ScoreCard) {
  const canvas = await drawScore(s)
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'))
  return blob ? new File([blob], 'enxa-game-score.png', { type: 'image/png' }) : null
}

/** Shares the run's picture (phone share sheet with the file) or downloads it (PC) */
export async function shareScore(file: File, s: ScoreCard): Promise<'shared' | 'saved' | null> {
  const text = `${s.title} : ${s.value} sur ENXA GAME (${s.mode}). Viens me battre ! ${gameLink()}`
  if (PHONE && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'ENXA GAME', text })
      return 'shared'
    } catch (e) {
      if ((e as Error).name === 'AbortError') return null
    }
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
  return 'saved'
}
