import { useCallback, useEffect, useState } from 'react'
import { MODE_LIST, MODES, modeOf, type ModeId } from '../../../shared/modes'
import type { Refusal, RoomInfo, Visibility } from '../../../shared/protocol'
import { checkRoom, listRooms, pickTeam, setVisibility, shuffleTeams, startGame, TEAMS, useNet } from '../../game/net'
import { useProfile } from '../../game/profile'
import { inviteToRoom, qrCode, roomLink } from '../../game/share'
import { Icon, Portrait } from './icons'

// The multiplayer screens of the start menu: the open rooms (the lobby), creating a room, joining
// one by its code, and the waiting room of modes that start together. Everything about the mode
// (labels, filters, cards, player limits) comes from shared/modes.ts.

export const REFUSAL_TEXT: Record<Refusal, string> = {
  missing: 'Aucune partie avec ce code.',
  full: 'Cette partie est complète.',
  started: 'Cette partie a déjà commencé.',
  outdated: 'Nouvelle version disponible, recharge la page.',
  badmode: 'Ce mode de jeu n’existe pas (ou plus).',
  taken: 'Impossible de créer la partie, réessaie.',
}
export const UNREACHABLE = 'Serveur injoignable.'

const POLL_MS = 3000
const modeLabel = (id: string) => modeOf(id)?.label ?? id
const players = (min: number, max: number) => (min <= 1 ? `1 à ${max} joueurs` : `${min} à ${max} joueurs`)

function roomStateText(r: RoomInfo) {
  if (r.state === 'waiting') return 'En attente'
  if (modeOf(r.mode)?.waves && r.wave > 0) return `Vague ${r.wave}`
  return 'En cours'
}

/** Parties ouvertes: the public rooms, refreshed every 3 s while shown */
export function RoomList({ onJoin, onCreate, onCode, busy }: { onJoin: (code: string) => void; onCreate: () => void; onCode: () => void; busy: boolean }) {
  const [rooms, setRooms] = useState<RoomInfo[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [filter, setFilter] = useState<string>('all')
  const [loading, setLoading] = useState(false)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      setRooms(await listRooms())
      setFailed(false)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    void refresh()
    const id = setInterval(() => void refresh(), POLL_MS)
    return () => clearInterval(id)
  }, [refresh])

  const shown = (rooms ?? []).filter((r) => filter === 'all' || r.mode === filter)
  return (
    <div className="sm-panel">
      <div className="sm-panel-head">
        <h2>Parties ouvertes</h2>
        <button className="sm-icon-btn" aria-label="Rafraîchir" onClick={() => void refresh()} disabled={loading}>
          <Icon name="refresh" size={18} />
        </button>
      </div>
      <div className="sm-chips" role="tablist">
        {[{ id: 'all', label: 'Tous' }, ...MODE_LIST].map((m) => (
          <button key={m.id} role="tab" aria-selected={filter === m.id} className={`sm-chip${filter === m.id ? ' on' : ''}`} onClick={() => setFilter(m.id)}>
            {m.label}
          </button>
        ))}
      </div>

      <div className="sm-rooms">
        {failed ? (
          <div className="sm-empty">
            {UNREACHABLE}
            <button className="sm-btn small" onClick={() => void refresh()}>
              Réessayer
            </button>
          </div>
        ) : rooms === null ? (
          <div className="sm-empty">Chargement…</div>
        ) : shown.length === 0 ? (
          <div className="sm-empty">Aucune partie ouverte : crée la tienne.</div>
        ) : (
          shown.map((r) => (
            <div key={r.code} className={`sm-room${r.joinable ? '' : ' closed'}`}>
              <div className="sm-room-main">
                <div className="sm-room-name">{r.name}</div>
                <div className="sm-room-meta">
                  <span className="sm-tag">{modeLabel(r.mode)}</span>
                  {r.hostName && <span>hôte : {r.hostName}</span>}
                  <span>{roomStateText(r)}</span>
                </div>
              </div>
              <div className="sm-room-count">
                {r.players}/{r.max}
              </div>
              <button className="sm-btn small gold" disabled={!r.joinable || busy} onClick={() => onJoin(r.code)}>
                {r.joinable ? 'Rejoindre' : r.why === 'full' ? 'Complète' : 'Déjà commencée'}
              </button>
            </div>
          ))
        )}
      </div>

      <div className="sm-row">
        <button className="sm-btn gold" disabled={busy} onClick={onCreate}>
          Créer une partie
        </button>
        <button className="sm-btn" disabled={busy} onClick={onCode}>
          Rejoindre avec un code
        </button>
      </div>
    </div>
  )
}

/** Créer une partie: the mode (one card per mode), public or private, a name */
export function CreateRoom({ name, onCreate, busy }: { name: string; onCreate: (opts: { mode: ModeId; vis: Visibility; roomName: string }) => void; busy: boolean }) {
  const [mode, setMode] = useState<ModeId>(MODE_LIST[0].id as ModeId)
  const [vis, setVis] = useState<Visibility>('public')
  const [roomName, setRoomName] = useState('')
  return (
    <div className="sm-panel">
      <div className="sm-panel-head">
        <h2>Créer une partie</h2>
      </div>
      <div className="sm-modes">
        {MODE_LIST.map((m) => (
          <button key={m.id} className={`sm-mode${mode === m.id ? ' on' : ''}`} onClick={() => setMode(m.id as ModeId)}>
            <b>{m.label}</b>
            <span>{m.blurb}</span>
            <small>{players(m.minPlayers, m.maxPlayers)}</small>
          </button>
        ))}
      </div>
      <div className="sm-seg" role="radiogroup" aria-label="Visibilité">
        {(['public', 'private'] as const).map((v) => (
          <button key={v} role="radio" aria-checked={vis === v} className={vis === v ? 'on' : ''} onClick={() => setVis(v)}>
            {v === 'public' ? 'Publique' : 'Privée'}
          </button>
        ))}
      </div>
      <div className="sm-hint">{vis === 'public' ? 'Tout le monde la voit dans la liste.' : 'Seuls ceux qui ont le code peuvent entrer.'}</div>
      <input className="sm-input" value={roomName} maxLength={24} placeholder={`Partie de ${name}`} autoComplete="off" spellCheck={false} onChange={(e) => setRoomName(e.target.value)} />
      <button className="sm-btn gold wide" disabled={busy} onClick={() => onCreate({ mode, vis, roomName: roomName.trim() })}>
        Créer
      </button>
    </div>
  )
}

/** Rejoindre avec un code: checked first, so the error shows right here */
export function JoinByCode({ initial, onJoin, busy }: { initial: string; onJoin: (code: string) => void; busy: boolean }) {
  const [code, setCode] = useState(initial)
  const [error, setError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const go = async () => {
    if (code.length !== 4 || checking) return
    setChecking(true)
    setError(null)
    try {
      const c = await checkRoom(code)
      if (!c.exists) setError(REFUSAL_TEXT.missing)
      else if (c.full) setError(REFUSAL_TEXT.full)
      else if (c.started) setError(REFUSAL_TEXT.started)
      else onJoin(code)
    } catch {
      setError(UNREACHABLE)
    } finally {
      setChecking(false)
    }
  }
  return (
    <div className="sm-panel">
      <div className="sm-panel-head">
        <h2>Rejoindre avec un code</h2>
      </div>
      <div className="sm-row">
        <input
          className="sm-input code"
          value={code}
          maxLength={4}
          placeholder="CODE"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          onChange={(e) => {
            setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))
            setError(null)
          }}
          onKeyDown={(e) => e.key === 'Enter' && void go()}
        />
        <button className="sm-btn gold" disabled={busy || checking || code.length !== 4} onClick={() => void go()}>
          {checking ? 'Vérification…' : 'Rejoindre'}
        </button>
      </div>
      {error && <div className="sm-error">{error}</div>}
    </div>
  )
}

/** The waiting room of modes that start together: who is in, and the host's Lancer */
export function WaitingRoom({ myName, onLeave }: { myName: string; onLeave: () => void }) {
  const { room, mode, players: others, host, id, vis, roomName, teams } = useNet()
  const look = useProfile((s) => s.look)
  const rules = MODES[mode]
  const count = Object.keys(others).length + 1
  const amHost = host === id
  const enough = count >= rules.minPlayers
  const [copied, setCopied] = useState(false)
  const invite = () =>
    room &&
    inviteToRoom(room).then((how) => {
      if (how !== 'copied') return
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  return (
    <div className="sm-panel">
      <div className="sm-panel-head">
        <h2>{roomName || 'Salle d’attente'}</h2>
        <span className="sm-tag">{rules.label}</span>
      </div>
      <div className="sm-hint">
        Code : <b className="sm-code">{room}</b> · {vis === 'private' ? 'privée' : 'publique'} · {count}/{rules.maxPlayers}
      </div>
      {room && (
        // Friends next to you scan it with their phone; the others get the link
        <div className="sm-invite">
          <img className="sm-qr" src={qrCode(roomLink(room))} alt={`QR code pour rejoindre la partie ${room}`} />
          <div>
            <div className="sm-hint">Scanne pour rejoindre, ou envoie le lien.</div>
            <button className="sm-btn small" onClick={invite}>
              {copied ? 'Lien copié' : 'Inviter'}
            </button>
          </div>
        </div>
      )}
      {rules.teams ? (
        // Modes with teams: one column per team; click a team to join it (if it has room)
        <div className="sm-teams">
          {TEAMS.slice(0, rules.teams).map((t, ti) => {
            const members = [...(id ? [{ pid: id, name: myName, look, me: true }] : []), ...Object.entries(others).map(([pid, p]) => ({ pid, name: p.name, look: p.look, me: false }))].filter((m) => (teams[m.pid] ?? 0) === ti)
            const mine = id !== null && (teams[id] ?? 0) === ti
            const cap = Math.ceil(rules.maxPlayers / rules.teams)
            return (
              <div key={ti} className="sm-team" style={{ borderColor: t.color }}>
                <div className="sm-team-head" style={{ color: t.color }}>
                  {t.name} · {members.length}/{cap}
                </div>
                {members.map((m) => (
                  <div key={m.pid} className={`sm-player${m.me ? ' me' : ''}`}>
                    <Portrait look={m.look} size={26} />
                    {m.name} {m.me ? <span>(toi{amHost ? ' · hôte' : ''})</span> : m.pid === host && <span>(hôte)</span>}
                  </div>
                ))}
                {!mine && (
                  <button className="sm-btn small" disabled={members.length >= cap} onClick={() => pickTeam(ti)}>
                    Rejoindre les {t.name}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        <div className="sm-players">
          <div className="sm-player me">
            <Portrait look={look} size={30} />
            {myName} <span>(toi{amHost ? ' · hôte' : ''})</span>
          </div>
          {Object.entries(others).map(([pid, p]) => (
            <div key={pid} className="sm-player">
              <Portrait look={p.look} size={30} />
              {p.name} {pid === host && <span>(hôte)</span>}
            </div>
          ))}
        </div>
      )}
      {amHost ? (
        <>
          <button className="sm-btn gold wide" disabled={!enough} onClick={() => startGame()}>
            Lancer
          </button>
          {!enough && <div className="sm-hint">Il faut au moins {rules.minPlayers} joueurs pour lancer.</div>}
          {rules.teams > 0 && (
            <button className="sm-btn small" onClick={() => shuffleTeams()}>
              Mélanger les équipes
            </button>
          )}
          <button className="sm-btn small" onClick={() => setVisibility(vis === 'public' ? 'private' : 'public')}>
            Rendre {vis === 'public' ? 'privée' : 'publique'}
          </button>
        </>
      ) : (
        <div className="sm-hint">En attente de l’hôte…</div>
      )}
      <button className="sm-btn wide" onClick={onLeave}>
        Quitter la salle
      </button>
    </div>
  )
}
