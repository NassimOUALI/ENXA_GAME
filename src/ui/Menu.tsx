import { useEffect, useState } from 'react'
import { bestWave, cleanName, LINK_ROOM, NAME_MAX, saveName, savedName, useMenu } from '../game/menu'
import { connect, disconnect, makeRoomCode, MAX_PLAYERS, useNet, type RoomMode } from '../game/net'
import './panels.css'

/** The start menu: your name, then solo or multiplayer (create a co-op or PvP room, or join one with its code). */
export function Menu() {
  const open = useMenu((s) => s.open)
  const status = useNet((s) => s.status)
  const [name, setName] = useState(savedName)
  const [view, setView] = useState<'home' | 'coop'>(LINK_ROOM ? 'coop' : 'home')
  const [code, setCode] = useState(LINK_ROOM ?? '')
  const [error, setError] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(false)

  // Joined: into the game. Room full or no answer: back to the form with a message.
  useEffect(() => {
    if (!waiting) return
    if (status === 'online') {
      setWaiting(false)
      useMenu.setState({ open: false, mode: 'coop' })
    } else if (status === 'full') {
      setWaiting(false)
      setError(`Cette partie est complète (${MAX_PLAYERS}/${MAX_PLAYERS}).`)
      disconnect()
    }
  }, [status, waiting])
  useEffect(() => {
    if (!waiting) return
    const t = setTimeout(() => {
      setWaiting(false)
      setError('Serveur multijoueur injoignable. Réessaie dans un moment.')
      disconnect()
    }, 8000)
    return () => clearTimeout(t)
  }, [waiting])

  if (!open) return null
  const clean = cleanName(name)

  const solo = () => {
    saveName(clean)
    useMenu.setState({ open: false, mode: 'solo' })
  }
  const join = (room: string, mode: RoomMode = 'coop') => {
    if (!clean) return setError('Choisis un pseudo pour jouer à plusieurs.')
    saveName(clean)
    setError(null)
    setWaiting(true)
    const url = new URL(location.href)
    url.searchParams.set('room', room)
    history.replaceState(null, '', url)
    connect(room, clean, mode)
  }

  return (
    <div className="menu">
      <div className="menu-card glass">
        <h1 className="menu-title">ENXA GAME</h1>
        <div className="menu-kicker">THE FIGHT FOR AGADIR</div>
        {bestWave() > 0 && <div className="menu-best">Meilleure vague : {bestWave()}</div>}

        <label className="menu-label" htmlFor="menu-name">
          Pseudo
        </label>
        <input
          id="menu-name"
          className="menu-input"
          value={name}
          maxLength={NAME_MAX}
          placeholder="Ton nom d'étudiant"
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setName(e.target.value)
            setError(null)
          }}
        />

        {view === 'home' ? (
          <div className="menu-actions">
            <button className="menu-btn primary" onClick={solo}>
              Jouer seul
            </button>
            <button className="menu-btn" onClick={() => setView('coop')}>
              Multijoueur
            </button>
          </div>
        ) : (
          <>
            <div className="menu-section">
              <div className="menu-sub">2 à {MAX_PLAYERS} joueurs</div>
              <button className="menu-btn primary wide" disabled={waiting} onClick={() => join(makeRoomCode(), 'coop')}>
                Créer une partie coop
              </button>
              <button className="menu-btn wide" style={{ marginTop: 8 }} disabled={waiting} onClick={() => join(makeRoomCode(), 'pvp')}>
                Créer une partie PvP
              </button>
            </div>
            <div className="menu-or">ou</div>
            <div className="menu-join">
              <input
                className="menu-input code"
                value={code}
                maxLength={4}
                placeholder="CODE"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => {
                  setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))
                  setError(null)
                }}
                onKeyDown={(e) => e.key === 'Enter' && code.length === 4 && join(code)}
              />
              <button className="menu-btn" disabled={waiting || code.length !== 4} onClick={() => join(code)}>
                Rejoindre
              </button>
            </div>
            <button className="menu-back" disabled={waiting} onClick={() => setView('home')}>
              ‹ Retour
            </button>
          </>
        )}

        {waiting && <div className="menu-status">Connexion…</div>}
        {error && <div className="menu-error">{error}</div>}
      </div>
    </div>
  )
}

/** In-game: the room code, who is here, and a button to copy the invite link. */
export function RoomBadge() {
  const room = useNet((s) => s.room)
  const status = useNet((s) => s.status)
  const players = useNet((s) => s.players)
  const host = useNet((s) => s.host)
  const id = useNet((s) => s.id)
  const mode = useNet((s) => s.mode)
  const [copied, setCopied] = useState(false)
  if (!room || status === 'off') return null
  const others = Object.entries(players)
  const copy = () => {
    const url = new URL(location.href)
    url.search = `?room=${room}`
    navigator.clipboard?.writeText(url.toString()).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  return (
    <div className="room-badge glass">
      <div className="room-head">
        <span className="room-code">
          {mode === 'pvp' ? 'PvP' : 'Coop'} · {room}
        </span>
        <span className="room-count">{status === 'online' ? `${others.length + 1}/${MAX_PLAYERS}` : 'reconnexion…'}</span>
        <button className="room-copy" onClick={copy}>
          {copied ? 'Lien copié' : 'Inviter'}
        </button>
      </div>
      <div className="room-player">
        {savedName() || 'Toi'} <span className="room-you">(toi{host === id ? ' · hôte' : ''})</span>
      </div>
      {others.map(([pid, p]) => (
        <div key={pid} className="room-player">
          {p.name}
          {pid === host && <span className="room-you"> · hôte</span>}
        </div>
      ))}
    </div>
  )
}
