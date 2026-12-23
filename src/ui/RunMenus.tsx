import { useEffect, useState } from 'react'
import { MODES } from '../../shared/modes'
import { useCombat } from '../game/combat'
import { savedName, saveBestWave, useMenu } from '../game/menu'
import { disconnect, online, useNet, useRules } from '../game/net'
import { endRun, useRun, type Results } from '../game/run'
import { scoreFile, shareScore, type ScoreCard } from '../game/share'
import { SettingsFields } from './SettingsFields'
import { useUi } from '../game/ui'
import { waveReached } from '../game/Waves'
import { captureMouse } from '../game/windows'
import { CloseButton } from './CloseButton'
import { FullscreenChoice } from './Fullscreen'
import { IS_TOUCH } from '../game/touch'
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
          <FullscreenChoice />
          <button className="menu-btn wide" onClick={() => quitToMenu(true)}>
            {multi ? 'Quitter la partie' : 'Menu principal'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function duration(s: number) {
  const m = Math.floor(s / 60)
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`
}

/** What the run that just ended came to */
export function RunResults() {
  const open = useUi((s) => s.panel?.kind === 'results')
  const r = useRun((s) => s.results)
  const mode = useNet((s) => (s.status === 'online' ? MODES[s.mode].label : 'Solo'))
  if (!open || !r) return null
  const title = r.won ? 'Examen réussi !' : r.of ? `Recalé à l’épreuve ${Math.max(1, r.wave)} / ${r.of}` : r.team ? "Toute l'équipe est K.O." : 'K.O. !'
  const best = r.of
    ? r.timeRecord
      ? `Nouveau record : ${duration(r.seconds)} !`
      : r.bestTime
        ? `Meilleur temps : ${duration(r.bestTime)}`
        : 'Pas encore de temps : bats les 6 profs'
    : r.record
      ? `Nouveau record : vague ${r.best} !`
      : `Meilleure vague : ${r.best}`
  const card: ScoreCard = {
    mode,
    title,
    value: r.won ? duration(r.seconds) : String(r.wave),
    label: r.won ? 'Temps' : r.of ? 'Épreuve atteinte' : 'Vague atteinte',
    record: best,
    name: savedName() || 'Étudiant',
    kos: r.kos,
  }
  return (
    <div className="panel-backdrop" data-touch-ui>
      <div className="menu-card glass run-card">
        <div className="menu-kicker">{r.of ? 'EXAMEN FINAL' : 'FIN DE LA PARTIE'}</div>
        <h1 className="menu-title">{title}</h1>
        <div className="run-stats">
          {r.won ? <Stat label="Temps" value={duration(r.seconds)} big /> : <Stat label={card.label} value={String(r.wave)} big />}
          <Stat label="Ennemis mis K.O." value={String(r.kos)} />
          <Stat label="DH gagnés" value={`${r.dh} DH`} />
          {!r.won && <Stat label="Durée" value={duration(r.seconds)} />}
        </div>
        <div className={`run-best${r.timeRecord || (!r.of && r.record) ? ' record' : ''}`}>{best}</div>
        <div className="menu-sub">Ton argent et ton sac sont gardés. La prochaine partie repart de la vague 1.</div>
        <div className="run-actions">
          <button className="menu-btn primary wide" onClick={resume}>
            {r.team ? 'Continuer' : 'Rejouer'}
          </button>
          <ShareScore results={r} card={card} />
          <button className="menu-btn wide" onClick={() => quitToMenu(false)}>
            {r.team ? 'Quitter la partie' : 'Menu principal'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Partager mon score: the picture is drawn as soon as the results show, so the share sheet opens at once */
function ShareScore({ results, card }: { results: Results; card: ScoreCard }) {
  const [file, setFile] = useState<File | null>(null)
  const [done, setDone] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    setFile(null)
    setDone(null)
    scoreFile(card)
      .then((f) => live && setFile(f))
      .catch(() => {})
    return () => {
      live = false
    }
    // one picture per run
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results])
  const share = () => {
    if (!file) return
    shareScore(file, card).then((how) => how === 'saved' && setDone('Image enregistrée'))
  }
  return (
    <button className="menu-btn wide" disabled={!file} onClick={share}>
      {done ?? (file ? 'Partager mon score' : 'Préparation de l’image…')}
    </button>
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
      <div className="down-text">{out ? 'Éliminé : tu regardes tes camarades jusqu’à la fin de la partie' : !coop ? 'Fin de la partie…' : by ? `${by} te relève…` : IS_TOUCH ? 'Un camarade peut te relever (bouton E maintenu à côté de toi)' : 'Un camarade peut te relever (E maintenu à côté de toi)'}</div>
      {coop && (
        <div className="down-track">
          <div style={{ width: `${revive.progress * 100}%` }} />
        </div>
      )}
    </div>
  )
}
