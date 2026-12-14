import { useEffect } from 'react'
import { useCombat } from '../game/combat'
import { saveBestWave, useMenu } from '../game/menu'
import { disconnect, online, useNet } from '../game/net'
import { endRun, useRun } from '../game/run'
import { SENSITIVITY, useSettings } from '../game/settings'
import { IS_TOUCH } from '../game/touch'
import { useUi } from '../game/ui'
import { waveReached } from '../game/Waves'
import './panels.css'

// The pause menu (Échap), the results of a run, and the "K.O." banner while down.

/** Ends the run without results and goes back to the start menu (leaving the room in multiplayer) */
function quitToMenu(record: boolean) {
  if (record) saveBestWave(waveReached())
  if (online() || useNet.getState().status !== 'off') {
    disconnect()
    const url = new URL(location.href)
    url.searchParams.delete('room')
    history.replaceState(null, '', url)
  }
  endRun(useRun.getState().id + 1, 0, { show: false })
  useUi.getState().close()
  useMenu.setState({ open: true, mode: null })
}

/** Back to the game, catching the mouse again (the click on the button allows it) */
export function resume() {
  useUi.getState().close()
  if (IS_TOUCH) return
  const canvas = document.querySelector('canvas')
  try {
    const r = canvas?.requestPointerLock() as unknown as Promise<void> | undefined
    r?.catch?.(() => {})
  } catch {
    // the browser may refuse right after Échap: a click on the game catches it then
  }
}

let pausedAt = 0
// When the pause menu opened (straight away, not after React draws it)
useUi.subscribe((s, prev) => {
  if (s.panel?.kind === 'pause' && prev.panel?.kind !== 'pause') pausedAt = performance.now()
})

export function PauseMenu() {
  const open = useUi((s) => s.panel?.kind === 'pause')
  const { sensitivity, volume, invertY } = useSettings()
  const multi = useNet((s) => s.status !== 'off')

  // Échap opens the pause menu when the mouse is already free (phone, or after a panel), and closes it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Escape' || e.repeat) return
      const ui = useUi.getState()
      if (ui.panel?.kind === 'pause') {
        // the same Échap that let the mouse go (and opened this) must not close it again
        if (performance.now() - pausedAt > 300) resume()
      } else if (!ui.panel && !useMenu.getState().open && !document.pointerLockElement) ui.open({ kind: 'pause' })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  if (!open) return null
  return (
    <div className="panel-backdrop" data-touch-ui>
      <div className="menu-card glass run-card">
        <div className="menu-kicker">ENSA AGADIR</div>
        <h1 className="menu-title">{multi ? 'Menu' : 'Pause'}</h1>
        {multi && <div className="menu-sub">La partie continue pour les autres. Personne ne peut te toucher ici.</div>}

        <label className="run-setting">
          <span>Sensibilité de la souris</span>
          <b>{sensitivity.toFixed(1)}×</b>
          <input type="range" min={SENSITIVITY.min} max={SENSITIVITY.max} step={0.1} value={sensitivity} onChange={(e) => useSettings.setState({ sensitivity: Number(e.target.value) })} />
        </label>
        <label className="run-setting">
          <span>Volume</span>
          <b>{Math.round(volume * 100)} %</b>
          <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => useSettings.setState({ volume: Number(e.target.value) })} />
        </label>
        <label className="run-check">
          <input type="checkbox" checked={invertY} onChange={(e) => useSettings.setState({ invertY: e.target.checked })} />
          Inverser la caméra (haut / bas)
        </label>

        <div className="run-actions">
          <button className="menu-btn primary wide" onClick={resume}>
            Reprendre
          </button>
          <button className="menu-btn wide" onClick={() => quitToMenu(true)}>
            {multi ? 'Quitter la partie' : 'Menu principal'}
          </button>
        </div>
      </div>
    </div>
  )
}

function duration(s: number) {
  const m = Math.floor(s / 60)
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`
}

/** What the run that just ended came to */
export function RunResults() {
  const open = useUi((s) => s.panel?.kind === 'results')
  const r = useRun((s) => s.results)
  if (!open || !r) return null
  return (
    <div className="panel-backdrop" data-touch-ui>
      <div className="menu-card glass run-card">
        <div className="menu-kicker">FIN DE LA PARTIE</div>
        <h1 className="menu-title">{r.team ? "Toute l'équipe est K.O." : 'K.O. !'}</h1>
        <div className="run-stats">
          <Stat label="Vague atteinte" value={String(r.wave)} big />
          <Stat label="Ennemis mis K.O." value={String(r.kos)} />
          <Stat label="DH gagnés" value={`${r.dh} DH`} />
          <Stat label="Durée" value={duration(r.seconds)} />
        </div>
        <div className={`run-best${r.record ? ' record' : ''}`}>{r.record ? `Nouveau record : vague ${r.best} !` : `Meilleure vague : ${r.best}`}</div>
        <div className="menu-sub">Ton argent et ton sac sont gardés. La prochaine partie repart de la vague 1.</div>
        <div className="run-actions">
          <button className="menu-btn primary wide" onClick={resume}>
            {r.team ? 'Continuer' : 'Rejouer'}
          </button>
          <button className="menu-btn wide" onClick={() => quitToMenu(false)}>
            {r.team ? 'Quitter la partie' : 'Menu principal'}
          </button>
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <div className={`run-stat${big ? ' big' : ''}`}>
      <span>{label}</span>
      <b>{value}</b>
    </div>
  )
}

/** While down: the K.O. banner, and in co-op how to get back up */
export function DownBanner() {
  const down = useCombat((s) => s.down)
  const revive = useRun((s) => s.revive)
  const coop = useNet((s) => s.status === 'online' && s.mode === 'coop')
  const players = useNet((s) => s.players)
  if (!down) return null
  const by = revive.by ? (players[revive.by]?.name ?? 'Un camarade') : null
  return (
    <div className="down-banner glass">
      <div className="down-title">K.O.</div>
      <div className="down-text">{!coop ? 'Fin de la partie…' : by ? `${by} te relève…` : 'Un camarade peut te relever (E maintenu à côté de toi)'}</div>
      {coop && (
        <div className="down-track">
          <div style={{ width: `${revive.progress * 100}%` }} />
        </div>
      )}
    </div>
  )
}
