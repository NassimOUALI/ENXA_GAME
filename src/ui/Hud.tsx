import { useEffect, useState } from 'react'
import { useCombat } from '../game/combat'
import { IS_TOUCH } from '../game/touch'
import { useComputer } from '../game/computer'

export function Hud() {
  const atComputer = useComputer((c) => c.active)
  const hp = useCombat((s) => s.hp)
  const maxHp = useCombat((s) => s.maxHp)
  const hurtAt = useCombat((s) => s.hurtAt)
  // Red flash for a moment after each hit
  const [flash, setFlash] = useState(false)
  useEffect(() => {
    if (!Number.isFinite(hurtAt)) return
    setFlash(true)
    const id = setTimeout(() => setFlash(false), 180)
    return () => clearTimeout(id)
  }, [hurtAt])

  return (
    <>
      {/* Health */}
      <div style={{ position: 'fixed', left: 16, top: 16, width: 240, pointerEvents: 'none', fontSize: 12 }}>
        <div style={{ marginBottom: 4, textShadow: '0 1px 2px #000' }}>
          Santé {hp} / {maxHp}
        </div>
        <div style={{ height: 12, background: 'rgba(0,0,0,0.55)', borderRadius: 6, overflow: 'hidden' }}>
          <div style={{ width: `${(100 * hp) / maxHp}%`, height: '100%', background: hp > maxHp * 0.3 ? '#4fc16a' : '#e0413a', transition: 'width 0.2s' }} />
        </div>
      </div>
      <div
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          boxShadow: 'inset 0 0 120px rgba(220,30,30,0.65)',
          opacity: flash ? 1 : 0,
          transition: 'opacity 0.25s',
        }}
      />
      {!atComputer && !IS_TOUCH && <div
        style={{
          position: 'fixed',
          left: 16,
          bottom: 16,
          padding: '8px 12px',
          background: 'rgba(0,0,0,0.5)',
          borderRadius: 6,
          fontSize: 13,
          lineHeight: 1.5,
          pointerEvents: 'none',
        }}
      >
        Click to control the camera · Esc to release
        <br />
        ZQSD / WASD move · Shift sprint · Space jump · Left click punch · Wheel zoom
      </div>}
    </>
  )
}
