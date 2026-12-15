import { create } from 'zustand'
import { useComputer } from './computer'
import { useMenu } from './menu'
import { IS_TOUCH } from './touch'
import { useUi } from './ui'

// The game's windows (shop, bag, a computer, the pause menu) and the keys that open and close them.
// One handler for every window, so one key press does one thing:
// - P opens the pause (closing whatever window is open) and closes it again. Not on the start menu,
//   the results or the perk choice, and not while typing.
// - Échap closes the window on top. With nothing open and the mouse free, it opens the pause.
//   With the mouse captured, the browser takes Échap to free it; the game sees the mouse go and
//   opens the pause (Player.tsx), and that same press must not close it again.
// Closing a window goes back to the game with the mouse captured; when the browser refuses (it
// does for about a second after an Échap), "Clique pour reprendre" shows until the next click.

export const useResume = create<{ needClick: boolean }>(() => ({ needClick: false }))

/** Capture the mouse again for the game, or ask for a click when the browser says no */
export function captureMouse() {
  if (IS_TOUCH) return
  const canvas = document.querySelector('canvas')
  if (!canvas || document.pointerLockElement === canvas) return
  // no pointer lock in this browser (iPhone and iPad Safari): nothing to capture, no click to ask for
  if (typeof canvas.requestPointerLock !== 'function') return
  const refused = () => {
    if (!document.pointerLockElement && !anyWindow() && !useMenu.getState().open) useResume.setState({ needClick: true })
  }
  try {
    const r = canvas.requestPointerLock() as unknown as Promise<void> | undefined
    r?.catch?.(refused)
  } catch {
    refused()
  }
  // Browsers that don't answer with a promise: look a moment later
  setTimeout(refused, 400)
}
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement) useResume.setState({ needClick: false })
})

const anyWindow = () => !!useUi.getState().panel || useComputer.getState().active

/** Close the window on top (computer, then shop, bag or pause) and go back to the game */
export function closeWindow() {
  const ui = useUi.getState()
  if (useComputer.getState().active) useComputer.getState().close()
  else if (ui.panel?.kind === 'shop' || ui.panel?.kind === 'inventory' || ui.panel?.kind === 'pause') ui.close()
  else return
  if (!anyWindow()) captureMouse()
}

/** Open the pause, closing whatever window was open */
export function openPause() {
  if (useComputer.getState().active) useComputer.getState().close()
  useUi.getState().open({ kind: 'pause' })
}

// When the pause opened (the Échap that freed the mouse and opened it must not close it again)
let pausedAt = 0
useUi.subscribe((s, prev) => {
  if (s.panel?.kind === 'pause' && prev.panel?.kind !== 'pause') pausedAt = performance.now()
})

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')

function onKey(e: KeyboardEvent) {
  if (e.repeat || useMenu.getState().open) return
  const kind = useUi.getState().panel?.kind
  // the results and the perk choice need an answer
  if (kind === 'results' || kind === 'perks') return
  let handled = false
  if (e.code === 'KeyP' && !typing(e.target)) {
    if (kind === 'pause') closeWindow()
    else openPause()
    handled = true
  } else if (e.code === 'Escape') {
    if (kind === 'pause' && performance.now() - pausedAt < 300) handled = true
    else if (anyWindow()) {
      closeWindow()
      handled = true
    } else if (!document.pointerLockElement) {
      openPause()
      handled = true
    }
  }
  if (handled) {
    e.preventDefault()
    e.stopImmediatePropagation()
  }
}

/** Installed once by the game (App.tsx); capture phase, ahead of the terminal and every other key handler */
export function installWindowKeys() {
  window.addEventListener('keydown', onKey, true)
  return () => window.removeEventListener('keydown', onKey, true)
}
