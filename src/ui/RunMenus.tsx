import { useCombat } from '../game/combat'
import { saveBestWave, useMenu } from '../game/menu'
import { disconnect, online, useNet, useRules } from '../game/net'
import { endRun, useRun } from '../game/run'
import { SettingsFields } from './SettingsFields'
import { useUi } from '../game/ui'
import { waveReached } from '../game/Waves'
import { captureMouse } from '../game/windows'
import { CloseButton } from './CloseButton'
import './panels.css'

// The pause menu (P), the results of a run, and the "K.O." banner while down.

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

/** Back to the game, catching the mouse again (or asking for a click when the browser says no) */
export function resume() {
  useUi.getState().close()
  captureMouse()
}

export function PauseMenu() {
  const open = useUi((s) => s.panel?.kind === 'pause')
  const multi = useNet((s) => s.status !== 'off')

  if (!open) return null
  return (
    <div className="panel-backdrop" data-touch-ui>
      <div className="menu-card glass run-card with-close">
        <CloseButton label="Reprendre" onClose={resume} />
        <div className="menu-kicker">ENXA GAME</div>
        <h1 className="menu-title">{multi ? 'Menu' : 'Pause'}</h1>
        {multi && <div className="menu-sub">La partie continue pour les autres. Personne ne peut te toucher ici.</div>}

        <SettingsFields />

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
  const { revive: coop, lives } = useRules()
  const players = useNet((s) => s.players)
  if (!down) return null
  // one life (Survie): out until the run ends, the others play on
  const out = lives > 0 && Object.keys(players).length > 0
  const by = revive.by ? (players[revive.by]?.name ?? 'Un camarade') : null
  return (
    <div className="down-banner glass">
      <div className="down-title">K.O.</div>
      <div className="down-text">{out ? 'Éliminé : tu regardes tes camarades jusqu’à la fin de la partie' : !coop ? 'Fin de la partie…' : by ? `${by} te relève…` : 'Un camarade peut te relever (E maintenu à côté de toi)'}</div>
      {coop && (
        <div className="down-track">
          <div style={{ width: `${revive.progress * 100}%` }} />
        </div>
      )}
    </div>
  )
}
