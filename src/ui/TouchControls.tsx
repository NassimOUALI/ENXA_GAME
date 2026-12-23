import { useEffect, useRef, useState } from 'react'
import { useComputer } from '../game/computer'
import { IS_TOUCH, touchInput } from '../game/touch'
import { useTravel } from '../game/travel'

const STICK = 60 // px, joystick radius

/**
 * Phone controls. Left half of the screen: a joystick appears where the thumb lands (push it all
 * the way to run). Right half: drag to turn the camera. Buttons bottom right: jump, punch, roll and E
 * (open doors, use the computer), in the right thumb's reach whichever way the phone is held, and
 * clear of the home bar and the rounded corners (safe area).
 */
export function TouchControls() {
  const atComputer = useComputer((c) => c.active)
  const loading = useTravel((s) => s.phase !== 'idle')
  const [stick, setStick] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null)
  const ids = useRef<{ move: number | null; look: number | null; lastX: number; lastY: number; ox: number; oy: number }>({ move: null, look: null, lastX: 0, lastY: 0, ox: 0, oy: 0 })

  useEffect(() => {
    if (!IS_TOUCH) return
    const t = ids.current
    const start = (e: TouchEvent) => {
      for (const p of Array.from(e.changedTouches)) {
        // Buttons and the computer screen handle their own taps
        if ((p.target as HTMLElement).closest?.('[data-touch-ui], .pc-screen')) continue
        if (p.clientX < innerWidth / 2 && t.move === null) {
          t.move = p.identifier
          t.ox = p.clientX
          t.oy = p.clientY
          setStick({ x: t.ox, y: t.oy, dx: 0, dy: 0 })
        } else if (p.clientX >= innerWidth / 2 && t.look === null) {
          t.look = p.identifier
          t.lastX = p.clientX
          t.lastY = p.clientY
        }
      }
    }
    const move = (e: TouchEvent) => {
      for (const p of Array.from(e.changedTouches)) {
        if (p.identifier === t.move) {
          // Write the input here, not inside a state updater: React may run that after the finger lifts
          let dx = p.clientX - t.ox
          let dy = p.clientY - t.oy
          const l = Math.hypot(dx, dy)
          if (l > STICK) {
            dx = (dx / l) * STICK
            dy = (dy / l) * STICK
          }
          touchInput.moveX = dx / STICK
          touchInput.moveY = -dy / STICK
          setStick({ x: t.ox, y: t.oy, dx, dy })
        } else if (p.identifier === t.look) {
          touchInput.lookX += p.clientX - t.lastX
          touchInput.lookY += p.clientY - t.lastY
          t.lastX = p.clientX
          t.lastY = p.clientY
        }
      }
      if (t.move !== null || t.look !== null) e.preventDefault()
    }
    const end = (e: TouchEvent) => {
      for (const p of Array.from(e.changedTouches)) {
        if (p.identifier === t.move) {
          t.move = null
          touchInput.moveX = 0
          touchInput.moveY = 0
          setStick(null)
        } else if (p.identifier === t.look) t.look = null
      }
    }
    // Turning the phone: the browser may not say the fingers lifted, so let go of the joystick and
    // the camera drag, or the next touch would find them taken and the student would keep walking
    const reset = () => {
      t.move = null
      t.look = null
      touchInput.moveX = 0
      touchInput.moveY = 0
      touchInput.jump = false
      setStick(null)
    }
    const orientation = typeof screen !== 'undefined' ? screen.orientation : undefined
    if (orientation) orientation.addEventListener('change', reset)
    else addEventListener('orientationchange', reset)
    addEventListener('touchstart', start, { passive: true })
    addEventListener('touchmove', move, { passive: false })
    addEventListener('touchend', end)
    addEventListener('touchcancel', end)
    return () => {
      if (orientation) orientation.removeEventListener('change', reset)
      else removeEventListener('orientationchange', reset)
      removeEventListener('touchstart', start)
      removeEventListener('touchmove', move)
      removeEventListener('touchend', end)
      removeEventListener('touchcancel', end)
    }
  }, [])

  if (!IS_TOUCH || atComputer || loading) return null

  const button = (label: string, size: number, right: number, bottom: number, onDown: () => void, onUp?: () => void) => (
    <div
      data-touch-ui
      onTouchStart={(e) => {
        e.stopPropagation()
        onDown()
      }}
      onTouchEnd={() => onUp?.()}
      onTouchCancel={() => onUp?.()}
      style={{
        position: 'fixed',
        right: `calc(${right}px + var(--sar))`,
        bottom: `calc(${bottom}px + var(--sab))`,
        width: size,
        height: size,
        borderRadius: '50%',
        display: 'grid',
        placeItems: 'center',
        background: 'rgba(20,22,26,0.45)',
        border: '2px solid rgba(255,255,255,0.55)',
        color: '#fff',
        font: '700 15px "Segoe UI", Arial, sans-serif',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        touchAction: 'none',
        zIndex: 5,
      }}
    >
      {label}
    </div>
  )

  return (
    <>
      {stick && (
        // drawn whole even for a thumb right at the edge (the input still counts from where it landed)
        <div style={{ position: 'fixed', left: Math.max(4, stick.x - STICK), top: Math.min(innerHeight - 2 * STICK - 4, Math.max(4, stick.y - STICK)), width: STICK * 2, height: STICK * 2, borderRadius: '50%', background: 'rgba(255,255,255,0.12)', border: '2px solid rgba(255,255,255,0.4)', pointerEvents: 'none', zIndex: 5 }}>
          <div style={{ position: 'absolute', left: STICK + stick.dx - 26, top: STICK + stick.dy - 26, width: 52, height: 52, borderRadius: '50%', background: 'rgba(255,255,255,0.55)' }} />
        </div>
      )}
      {button('Saut', 78, 24, 34, () => (touchInput.jump = true), () => (touchInput.jump = false))}
      {button('Frapper', 64, 116, 24, () => (touchInput.punch = true))}
      {button('Roulade', 56, 120, 104, () => (touchInput.roll = true))}
      {/* held down like the key: a tap uses things, holding it revives a teammate */}
      {button(
        'E',
        56,
        36,
        128,
        () => dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', key: 'e' })),
        () => dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE', key: 'e' })),
      )}
    </>
  )
}
