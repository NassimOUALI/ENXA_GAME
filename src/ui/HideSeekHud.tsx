import { useEffect, useState } from 'react'
import { HIDE_SEEK } from '../../shared/hideSeek'
import { amSeeker, FLAIR_EVERY, hsAbility, useHs } from '../game/hideSeek'
import { send, useNet, useRules } from '../game/net'
import { nameOf } from '../game/pvp'
import { IS_TOUCH } from '../game/touch'

// Cache-cache on screen: who you are and the clock (top centre), the score (top right), the
// teacher's black screen while the students hide, the F ability, and the round's result.
// The clock and the score sit in the HUD's columns (Hud.tsx); the rest is here.

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export function HideSeekHud() {
  const on = useRules().hideSeek
  const phase = useHs((s) => s.phase)
  if (!on || !phase) return null
  return <HideSeekScreens />
}

/** Redraws a few times a second (the clocks) and gives the time now, in s */
function useTicking() {
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 250)
    return () => clearInterval(id)
  }, [])
  return performance.now() / 1000
}

/** Everyone in the room, me first, with their points (best first) */
function useRows() {
  const s = useHs()
  const me = useNet((n) => n.id)
  const players = useNet((n) => n.players)
  const ids = [...(me ? [me] : []), ...Object.keys(players)]
  return { ids, me, rows: ids.map((id) => ({ id, n: s.scores[id] ?? 0 })).sort((a, b) => b.n - a.n) }
}

/** Who you are and the round's clock (the HUD's centre column) */
export function HideSeekClock() {
  const s = useHs()
  const { ids, me } = useRows()
  const t = useTicking()
  if (s.phase !== 'hide' && s.phase !== 'seek') return null
  const seeker = amSeeker()
  const caughtMe = !!me && s.caught.includes(me)
  const hiding = ids.filter((id) => id !== s.seeker && !s.caught.includes(id)).length
  const role = seeker ? 'Tu es le prof' : caughtMe ? 'Attrapé : tu regardes' : 'Tu te caches'
  const what = s.phase === 'hide' ? (seeker ? 'Le prof compte' : 'Cache-toi') : `${hiding} caché${hiding > 1 ? 's' : ''}`
  return (
    <div className="glass hs-top">
      <div className="hs-role">{role}</div>
      <div className="hs-clock">{clock(Math.max(0, s.endsAt - t))}</div>
      <div className="hs-what">
        Manche {s.round}/{s.rounds} · {what}
      </div>
    </div>
  )
}

/** The points (the HUD's right column, where the wave badge is in the other modes) */
export function HideSeekScore() {
  const s = useHs()
  const { rows, me } = useRows()
  if (!s.phase) return null
  return (
    <div className="glass wave-badge pvp-score">
      <div className="wave-title">Cache-cache</div>
      <div className="wave-sub">{s.phase === 'over' ? 'partie terminée' : `prof : ${nameOf(s.seeker)}`}</div>
      {rows.map((r) => (
        <div key={r.id} className={`pvp-row${r.id === me ? ' me' : ''}`}>
          <span className="pvp-name">
            {s.phase === 'over' ? '' : r.id === s.seeker ? '👨‍🏫 ' : s.caught.includes(r.id) ? '🫣 ' : ''}
            {nameOf(r.id)}
          </span>
          <span className="pvp-kd">{r.n}</span>
        </div>
      ))}
    </div>
  )
}

function HideSeekScreens() {
  const s = useHs()
  const isHost = useNet((n) => n.id === n.host)
  const { rows, me } = useRows()
  const t = useTicking()
  const left = Math.max(0, s.endsAt - t)
  const seeker = amSeeker()
  const caughtMe = !!me && s.caught.includes(me)

  return (
    <>

      {/* The teacher can't see while the students hide */}
      {seeker && s.phase === 'hide' && (
        <div className="hs-blind">
          <div className="hs-blind-count">{Math.ceil(left)}</div>
          <div className="hs-blind-text">Le prof compte… les étudiants se cachent</div>
        </div>
      )}

      {(s.phase === 'hide' || s.phase === 'seek') && !caughtMe && <AbilityButton seeker={seeker} t={t} />}

      {s.phase === 'end' && (
        <div className="glass hs-panel">
          <div className="hs-panel-title">{s.reason === 'all' ? 'Tout le monde est attrapé' : s.reason === 'left' ? 'Le prof est parti' : 'Le temps est écoulé'}</div>
          <div className="hs-panel-text">
            {s.reason === 'all' ? `+${HIDE_SEEK.allCaughtBonus} pour ${nameOf(s.seeker)}` : s.reason === 'time' ? `+${HIDE_SEEK.survivePoints} pour chaque étudiant encore caché` : 'Manche annulée'}
          </div>
          <div className="hs-panel-text">Manche suivante dans {Math.ceil(left)} s</div>
        </div>
      )}

      {s.phase === 'over' && (
        <div className="glass hs-panel">
          <div className="hs-panel-title">Fin de la partie</div>
          {rows.map((r) => (
            <div key={r.id} className={`pvp-row${r.id === me ? ' me' : ''}`}>
              <span className="pvp-name">
                {r.n === rows[0].n ? '🏆 ' : ''}
                {nameOf(r.id)}
              </span>
              <span className="pvp-kd">{r.n} pts</span>
            </div>
          ))}
          {isHost ? (
            <button className="wave-start hs-again" onClick={() => send({ t: 'hs-again' })}>
              Rejouer
            </button>
          ) : (
            <div className="hs-panel-text">En attente de l’hôte</div>
          )}
        </div>
      )}
    </>
  )
}

/** F: the teacher's Flair (with its wait), or a student's piles of papers left */
function AbilityButton({ seeker, t }: { seeker: boolean; t: number }) {
  const s = useHs()
  const wait = Math.max(0, s.flairReadyAt - t)
  const ready = seeker ? s.phase === 'seek' && wait === 0 : s.papers > 0
  const label = seeker ? (s.phase === 'hide' ? 'Flair' : wait > 0 ? `Flair · ${Math.ceil(wait)} s` : 'Flair · prêt') : `Copies · ${s.papers}`
  // written under the label, not in a tooltip: a phone has no hover
  const tip = seeker ? `Voit les étudiants proches à travers les murs (toutes les ${FLAIR_EVERY} s)` : 'Pile de copies : le prof qui marche dessus ralentit'
  return (
    <button className={`glass hs-ability${ready ? ' ready' : ''}`} onClick={hsAbility}>
      {!IS_TOUCH && <kbd>F</kbd>} {label}
      <small>{tip}</small>
    </button>
  )
}
