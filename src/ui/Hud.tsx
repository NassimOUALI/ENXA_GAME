import { useEffect, useState } from 'react'
import { useCombat } from '../game/combat'
import { IS_TOUCH } from '../game/touch'
import { useComputer } from '../game/computer'
import { STATUS_LABELS, useItems } from '../game/items'
import { ENERGY, STRESS, usePlayer } from '../game/stats'
import { useUi } from '../game/ui'

export function Hud() {
  const atComputer = useComputer((c) => c.active)
  const hp = useCombat((s) => s.hp)
  const maxHp = useCombat((s) => s.maxHp)
  const hurtAt = useCombat((s) => s.hurtAt)
  const energy = usePlayer((s) => s.energy)
  const stress = usePlayer((s) => s.stress)
  const dh = usePlayer((s) => s.dh)
  const panel = useUi((s) => s.panel)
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
      {/* Health, energy, stress, money */}
      <div style={{ position: 'fixed', left: 16, top: 16, width: 240, pointerEvents: 'none', fontSize: 12, textShadow: '0 1px 2px #000' }}>
        <Bar label={`Santé ${Math.round(hp)} / ${maxHp}`} ratio={hp / maxHp} color={hp > maxHp * 0.3 ? '#4fc16a' : '#e0413a'} height={12} />
        <Bar label={`Énergie ${Math.round(energy)}`} ratio={energy / ENERGY.max} color="#f2c14e" />
        <Bar label={`Stress ${Math.round(stress)}`} ratio={stress / STRESS.max} color={stress > 70 ? '#e0413a' : '#b07ae8'} />
        <div style={{ marginTop: 6, fontSize: 18, fontWeight: 800, color: '#f2c14e' }}>{dh} DH</div>
        <Effects />
      </div>
      <Toasts />
      {IS_TOUCH && !panel && !atComputer && (
        <button
          data-touch-ui
          onClick={() => useUi.getState().toggleInventory()}
          style={{ position: 'fixed', right: 16, top: 16, padding: '10px 14px', borderRadius: 10, border: 0, background: 'rgba(0,0,0,0.55)', color: '#fff', font: '700 15px system-ui' }}
        >
          Sac
        </button>
      )}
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
      {!atComputer && !IS_TOUCH && !panel && <div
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
        <br />
        E use · Tab bag
      </div>}
    </>
  )
}

function Bar({ label, ratio, color, height = 8 }: { label: string; ratio: number; color: string; height?: number }) {
  return (
    <div style={{ marginBottom: 5 }}>
      <div style={{ marginBottom: 2 }}>{label}</div>
      <div style={{ height, background: 'rgba(0,0,0,0.55)', borderRadius: height / 2, overflow: 'hidden' }}>
        <div style={{ width: `${Math.max(0, Math.min(1, ratio)) * 100}%`, height: '100%', background: color, transition: 'width 0.2s' }} />
      </div>
    </div>
  )
}

/** Active buffs and statuses with the seconds left */
function Effects() {
  const buffs = usePlayer((s) => s.buffs)
  const statuses = usePlayer((s) => s.statuses)
  const overTime = usePlayer((s) => s.overTime)
  const byId = useItems((s) => s.byId)
  const [, tick] = useState(0)
  const any = buffs.length + statuses.length + overTime.length > 0
  useEffect(() => {
    if (!any) return
    const id = setInterval(() => tick((n) => n + 1), 500)
    return () => clearInterval(id)
  }, [any])
  if (!any) return null
  const t = performance.now() / 1000
  const rows = new Map<string, number>()
  for (const e of [...buffs, ...overTime]) rows.set(byId[e.item]?.name ?? e.item, Math.max(rows.get(byId[e.item]?.name ?? e.item) ?? 0, e.until))
  for (const s of statuses) rows.set(STATUS_LABELS[s.name] ?? s.name, s.until)
  return (
    <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
      {[...rows].map(([name, until]) => (
        <span key={name} style={{ padding: '2px 7px', borderRadius: 5, background: 'rgba(0,0,0,0.55)', color: '#a5e3a5' }}>
          {name} · {Math.max(0, Math.ceil(until - t))} s
        </span>
      ))}
    </div>
  )
}

/** Short messages: "+12 DH", "Msemen acheté"... */
function Toasts() {
  const toasts = usePlayer((s) => s.toasts)
  return (
    <div style={{ position: 'fixed', top: 70, left: '50%', transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, pointerEvents: 'none', zIndex: 9 }}>
      {toasts.map((t) => (
        <div key={t.id} style={{ padding: '6px 14px', borderRadius: 8, background: 'rgba(0,0,0,0.7)', color: t.color, font: '700 15px system-ui' }}>
          {t.text}
        </div>
      ))}
    </div>
  )
}
