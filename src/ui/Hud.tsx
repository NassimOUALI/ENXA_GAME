import { useEffect, useState } from 'react'
import { useCombat } from '../game/combat'
import { useComputer } from '../game/computer'
import { STATUS_LABELS, useItems } from '../game/items'
import { energyMax, STRESS, usePlayer } from '../game/stats'
import { usePerks } from '../game/perks'
import { IS_TOUCH } from '../game/touch'
import { useUi } from '../game/ui'
import { startWave, useWaves } from '../game/Waves'
import { teamOf, TEAMS, useNet, useRules } from '../game/net'
import { nameOf, teamScore, usePvp } from '../game/pvp'
import { liveBosses, type BossInfo } from '../game/projectiles'
import { Tips } from './Tips'
import { QuickSlots } from './QuickSlots'
import { DownBanner, duration } from './RunMenus'
import { useRun } from '../game/run'
import { achievementOf, useAchievements } from '../game/achievements'
import { useMenu } from '../game/menu'
import './panels.css'

export function Hud() {
  const atComputer = useComputer((c) => c.active)
  const hp = useCombat((s) => s.hp)
  const maxHp = useCombat((s) => s.maxHp)
  const hurtAt = useCombat((s) => s.hurtAt)
  const energy = usePlayer((s) => s.energy)
  // redraw when a perk changes the maximum
  usePerks((s) => s.taken.length)
  usePlayer((s) => s.equipped)
  const stress = usePlayer((s) => s.stress)
  const dh = usePlayer((s) => s.dh)
  const panel = useUi((s) => s.panel)
  const { waves, pvpHits, hideSeek } = useRules()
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
      {/* Crosshair: punches always go where it points */}
      {!panel && !atComputer && (
        <div className="crosshair" aria-hidden>
          <i />
          <i />
          <i />
          <i />
        </div>
      )}
      {/* Health, energy, stress, money (not at a computer: its × goes there, and the computer shows the DH) */}
      <div
        className="glass"
        style={{ position: 'fixed', left: 16, top: 16, width: 230, padding: '12px 14px 10px', borderRadius: 20, pointerEvents: 'none', display: atComputer ? 'none' : undefined }}
      >
        <Bar label="Santé" value={`${Math.round(hp)}`} ratio={hp / maxHp} color={hp > maxHp * 0.3 ? 'var(--green)' : 'var(--red)'} />
        <Bar label="Énergie" value={`${Math.round(energy)}`} ratio={energy / energyMax()} color="var(--yellow)" />
        <Bar label="Stress" value={`${Math.round(stress)}`} ratio={stress / STRESS.max} color={stress > 70 ? 'var(--red)' : 'var(--purple)'} />
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 4 }}>
          <span style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', color: 'var(--yellow)', fontVariantNumeric: 'tabular-nums' }}>{dh}</span>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--label-2)' }}>DH</span>
        </div>
        <Effects />
      </div>
      <Toasts />
      {/* not over the perk choice (which says the wave is over itself) */}
      {panel?.kind !== 'perks' && <BigAlert />}
      <AchievementBanner />
      {!panel && <DownBanner />}
      {!panel && !atComputer && <QuickSlots />}
      {!panel && !atComputer && <Tips />}
      {!panel && !atComputer && !hideSeek && (waves ? <WaveBadge /> : <PvpScore />)}
      {waves && !panel && !atComputer && <BossBars />}
      {pvpHits && <KillFeed />}
      {IS_TOUCH && !panel && !atComputer && (
        <button
          data-touch-ui
          className="glass"
          onClick={() => useUi.getState().toggleInventory()}
          style={{ position: 'fixed', right: 16, top: 16, padding: '10px 18px', borderRadius: 999, font: '600 15px var(--font)' }}
        >
          Sac
        </button>
      )}
      {IS_TOUCH && !panel && !atComputer && (
        <button data-touch-ui className="glass pause-btn" aria-label="Pause" onClick={() => useUi.getState().open({ kind: 'pause' })}>
          II
        </button>
      )}
      <div
        style={{
          position: 'fixed',
          inset: 0,
          pointerEvents: 'none',
          boxShadow: 'inset 0 0 120px rgba(255,69,58,0.6)',
          opacity: flash ? 1 : 0,
          transition: 'opacity 0.25s',
        }}
      />
      {!atComputer && !IS_TOUCH && !panel && (
        <div
          className="glass"
          style={{ position: 'fixed', left: 16, bottom: 16, padding: '10px 14px', borderRadius: 16, fontSize: 12, lineHeight: 1.7, color: 'var(--label-2)', pointerEvents: 'none' }}
        >
          <Keys k="Clic" t="caméra" /> <Keys k="P" t="pause" /> <Keys k="C" t="roulade" />
          <br />
          <Keys k="ZQSD / WASD" t="marcher" /> <Keys k="Maj" t="courir" /> <Keys k="Espace" t="sauter" /> <Keys k="Clic gauche" t="frapper" />
          <br />
          <Keys k="E" t="utiliser" /> <Keys k="Tab" t="sac" /> <Keys k="1–4" t="manger" /> <Keys k="Molette" t="zoom" />
        </div>
      )}
    </>
  )
}

function Keys({ k, t }: { k: string; t: string }) {
  return (
    <span style={{ marginRight: 8, whiteSpace: 'nowrap' }}>
      <span style={{ padding: '1px 6px', marginRight: 4, borderRadius: 6, background: 'var(--fill)', color: 'var(--label)', fontWeight: 600 }}>{k}</span>
      {t}
    </span>
  )
}

function Bar({ label, value, ratio, color }: { label: string; value: string; ratio: number; color: string }) {
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, fontSize: 12, fontWeight: 600, color: 'var(--label-2)' }}>
        <span>{label}</span>
        <span style={{ color: 'var(--label)', fontVariantNumeric: 'tabular-nums' }}>{value}</span>
      </div>
      <div style={{ height: 6, background: 'var(--fill)', borderRadius: 3, overflow: 'hidden' }}>
        <div style={{ width: `${Math.max(0, Math.min(1, ratio)) * 100}%`, height: '100%', borderRadius: 3, background: color, transition: 'width 0.25s ease-out' }} />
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
  // name -> until, and whether it's bad news (Burnout, aggro)
  const rows = new Map<string, number>()
  const bad = new Set<string>()
  for (const e of [...buffs, ...overTime]) {
    const name = byId[e.item]?.name ?? e.item
    rows.set(name, Math.max(rows.get(name) ?? 0, e.until))
  }
  for (const s of statuses) {
    const name = STATUS_LABELS[s.name] ?? s.name
    rows.set(name, s.until)
    if (s.name === 'burnout' || s.name === 'aggro_up') bad.add(name)
  }
  return (
    <div style={{ marginTop: 8, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
      {[...rows].map(([name, until]) => (
        <span key={name} style={{ padding: '3px 9px', borderRadius: 999, background: 'var(--fill)', color: bad.has(name) ? 'var(--red)' : 'var(--green)', fontSize: 11, fontWeight: 600 }}>
          {name} · {Math.max(0, Math.ceil(until - t))} s
        </span>
      ))}
    </div>
  )
}

/** Short messages ("+12 DH", "Msemen acheté"...) as glass capsules at the top of the screen */
/** The teachers' health, across the top of the screen while they're on the field */
function BossBars() {
  const [list, setList] = useState<BossInfo[]>([])
  useEffect(() => {
    const id = setInterval(() => setList(liveBosses()), 100)
    return () => clearInterval(id)
  }, [])
  if (!list.length) return null
  return (
    <div className="boss-bars">
      {list.map((b, i) => (
        <div key={i} className="boss-bar">
          <div className="boss-name">
            <span>{b.name}</span>
            <span className="boss-hp">
              {Math.ceil(b.hp)} / {b.max}
            </span>
          </div>
          <div className="boss-track">
            <div className="boss-fill" style={{ width: `${(100 * b.hp) / b.max}%`, background: b.color }} />
          </div>
        </div>
      ))}
    </div>
  )
}

/** Wave number and enemies left, or the button that starts the next wave, top right */
function WaveBadge() {
  const { wave, phase, left } = useWaves()
  const canStart = useNet((s) => s.status !== 'online' || s.id === s.host)
  const last = useRules().lastWave
  return (
    <div className="glass wave-badge">
      <div className="wave-title">{last ? `Épreuve ${Math.min(wave, last)} / ${last}` : `Vague ${wave}`}</div>
      {last > 0 && <ExamClock />}
      {phase === 'fighting' ? (
        <div className="wave-sub">{`${left} ennemi${left > 1 ? 's' : ''} restant${left > 1 ? 's' : ''}`}</div>
      ) : canStart ? (
        <button className="wave-start" onClick={startWave}>
          Lancer <kbd>Entrée</kbd>
        </button>
      ) : (
        <div className="wave-sub">en attente de l'hôte</div>
      )}
    </div>
  )
}

/** Examen final: the time since the run started (the score), ticking */
function ExamClock() {
  const startedAt = useRun((s) => s.startedAt)
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 500)
    return () => clearInterval(id)
  }, [])
  return <div className="wave-sub">⏱ {duration(performance.now() / 1000 - startedAt)}</div>
}

/** PvP: everyone's K.O.s, best first (top right, where the wave badge is in co-op) */
function PvpScore() {
  const kills = usePvp((s) => s.kills)
  const deaths = usePvp((s) => s.deaths)
  const players = useNet((s) => s.players)
  const me = useNet((s) => s.id)
  const { label, teams, scoreToWin } = useRules()
  useNet((s) => s.teams) // re-draw when the teams change
  const ids = [...(me ? [me] : []), ...Object.keys(players)]
  const rows = ids.map((id) => ({ id, k: kills[id] ?? 0, d: deaths[id] ?? 0, team: teamOf(id) })).sort((a, b) => a.team - b.team || b.k - a.k || a.d - b.d)
  return (
    <div className="glass wave-badge pvp-score">
      <div className="wave-title">{label}</div>
      <div className="wave-sub">{teams ? `première équipe à ${scoreToWin} K.O.` : `premier à ${scoreToWin} K.O.`}</div>
      {teams > 0 && (
        <div className="pvp-row">
          {TEAMS.slice(0, teams).map((t, i) => (
            <span key={i} style={{ color: t.color, fontWeight: 700 }}>
              {t.name} {teamScore(kills, i)}
            </span>
          ))}
        </div>
      )}
      {rows.map((r) => (
        <div key={r.id} className={`pvp-row${r.id === me ? ' me' : ''}`}>
          <span className="pvp-name" style={r.team >= 0 ? { color: TEAMS[r.team].color } : undefined}>
            {nameOf(r.id)}
          </span>
          <span className="pvp-kd">
            {r.k} <span className="pvp-dim">/ {r.d}</span>
          </span>
        </div>
      ))}
    </div>
  )
}

/** PvP: the last K.O.s, under the score */
function KillFeed() {
  const feed = usePvp((s) => s.feed)
  const [, tick] = useState(0)
  useEffect(() => {
    if (!feed.length) return
    const id = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [feed.length])
  const t = performance.now() / 1000
  const recent = feed.filter((f) => t - f.at < 6)
  if (!recent.length) return null
  return (
    <div className="kill-feed">
      {recent.map((f) => (
        <div key={f.key} className="glass kill-row">
          {f.killer ? (
            <>
              <b>{nameOf(f.killer)}</b> 💥 {nameOf(f.victim)}
            </>
          ) : (
            <>{nameOf(f.victim)} est tombé</>
          )}
        </div>
      ))}
    </div>
  )
}

/** The big centred message (useUi.showAlert) */
function BigAlert() {
  const alert = useUi((s) => s.alert)
  if (!alert) return null
  return (
    <div className="big-alert glass" key={alert.id} role="alert">
      {alert.icon && <div className="big-alert-icon">{alert.icon}</div>}
      <div className="big-alert-title">{alert.title}</div>
      {alert.text && <div className="big-alert-text">{alert.text}</div>}
    </div>
  )
}

/** s a Succès banner stays */
const ACH_BANNER_S = 4

/** A Succès just unlocked: one at a time, held back during the perk choice, the results and the start menu */
function AchievementBanner() {
  const id = useAchievements((s) => s.queue[0])
  const busy = useUi((s) => s.panel?.kind === 'perks' || s.panel?.kind === 'results')
  const inMenu = useMenu((s) => s.open)
  const held = busy || inMenu
  useEffect(() => {
    if (!id || held) return
    const t = setTimeout(() => useAchievements.setState((s) => ({ queue: s.queue.slice(1) })), ACH_BANNER_S * 1000)
    return () => clearTimeout(t)
  }, [id, held])
  const a = id ? achievementOf(id) : undefined
  if (!a || held) return null
  return (
    <div className="ach-banner glass" key={id} role="status">
      <span className="ach-banner-icon">{a.icon}</span>
      <div>
        <div className="ach-banner-head">Succès débloqué · +{a.xp} XP</div>
        <div className="ach-banner-name">{a.name}</div>
      </div>
    </div>
  )
}

function Toasts() {
  const toasts = usePlayer((s) => s.toasts)
  return (
    <div style={{ position: 'fixed', top: 16, left: '50%', transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, pointerEvents: 'none', zIndex: 9 }}>
      {toasts.map((t) => (
        <div
          key={t.id}
          className="glass"
          style={{ padding: '9px 18px', borderRadius: 999, color: t.color, font: '600 14px var(--font)', boxShadow: '0 8px 24px rgba(0,0,0,0.3)', animation: 'pop-in 0.25s cubic-bezier(0.2,0.9,0.3,1.2)' }}
        >
          {t.text}
        </div>
      ))}
    </div>
  )
}
