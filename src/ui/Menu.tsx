import { useEffect, useRef, useState, type ReactNode } from 'react'
import { version } from '../../package.json'
import { MODES } from '../../shared/modes'
import { CONTROLS_HELP } from '../game/controls'
import { bestTime, bestWave, cleanName, LINK_ROOM, NAME_MAX, saveName, savedName, useMenu } from '../game/menu'
import { createRoom, disconnect, joinRoom, checkRoom, seatIn, setVisibility, useNet, type CreateOptions } from '../game/net'
import { levelOf, setLook, useProfile } from '../game/profile'
import { ACHIEVEMENTS, useAchievements } from '../game/achievements'
import { canFullscreen, dismissIosTip, installed, inviteToRoom, qrCode, roomLink, showIosTip, toggleFullscreen } from '../game/share'
import { IS_TOUCH } from '../game/touch'
import { useFullscreen } from './Fullscreen'
import { lookColour, PLAYER_LOOKS } from '../game/character/characters'
import { Icon, Portrait, type IconName } from './menu/icons'
import { CreateRoom, JoinByCode, REFUSAL_TEXT, RoomList, UNREACHABLE, WaitingRoom } from './menu/Multiplayer'
import { SettingsFields } from './SettingsFields'
import { CloseButton } from './CloseButton'
import './panels.css'
import './menu/startMenu.css'

// The start menu (owner's mockup: tasks/menu-design/menu-mockup.png): the campus behind, the logo,
// a column of buttons on the left, the profile card top right, a footer. Arrows and Enter move
// through the buttons. Multiplayer: the open rooms, create, join by code, the waiting room.

type Screen = 'home' | 'name' | 'multi' | 'create' | 'code' | 'options' | 'controls' | 'customize' | 'achievements'
const BASE = import.meta.env.BASE_URL
/** QUITTER only makes sense where the page can close itself (an installed app) */
const CAN_QUIT = installed()
const CONNECT_TIMEOUT_MS = 8000

function setRoomInUrl(room: string | null) {
  const url = new URL(location.href)
  if (room) url.searchParams.set('room', room)
  else url.searchParams.delete('room')
  history.replaceState(null, '', url)
}
/** DH from the saved game (the menu doesn't load the game's code) */
function savedDh() {
  try {
    const dh = JSON.parse(localStorage.getItem('ensa-player') ?? '{}')?.state?.dh
    return typeof dh === 'number' ? Math.floor(dh) : 0
  } catch {
    return 0
  }
}

export function Menu() {
  const open = useMenu((s) => s.open)
  const status = useNet((s) => s.status)
  const refused = useNet((s) => s.refused)
  const roomState = useNet((s) => s.roomState)
  const room = useNet((s) => s.room)
  const [name, setName] = useState(savedName)
  const [screen, setScreen] = useState<Screen>(LINK_ROOM ? 'multi' : 'home')
  /** Where to go once a name is chosen (first time only) */
  const after = useRef<() => void>(() => setScreen('home'))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // A shared link (?room=ABCD), or a reload inside a room: check it, then go in
  const linkDone = useRef(false)
  useEffect(() => {
    if (linkDone.current || !LINK_ROOM) return
    linkDone.current = true
    const code = LINK_ROOM
    const go = () => {
      setScreen('multi')
      // Our seat from before a reload: straight back in (the server says if it's gone)
      if (seatIn(code)) return join(code)
      checkRoom(code)
        .then((c) => {
          if (!c.exists) fail(REFUSAL_TEXT.missing)
          else if (c.full) fail(REFUSAL_TEXT.full)
          else if (c.started) fail(REFUSAL_TEXT.started)
          else join(code)
        })
        .catch(() => fail(UNREACHABLE))
    }
    const fail = (text: string) => {
      setError(text)
      setRoomInUrl(null)
    }
    if (savedName()) go()
    else needName(go)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // In: into the game (or the waiting room). Refused or no answer: a message, back to the list.
  useEffect(() => {
    if (!busy) return
    if (status === 'online') {
      setBusy(false)
      setRoomInUrl(room)
    } else if (status === 'refused') {
      setBusy(false)
      setError(refused ? REFUSAL_TEXT[refused] : UNREACHABLE)
      setRoomInUrl(null)
      setScreen('multi')
    }
  }, [status, busy, refused, room])
  useEffect(() => {
    if (!busy) return
    const t = setTimeout(() => {
      setBusy(false)
      setError(`${UNREACHABLE} Réessaie dans un moment.`)
      disconnect()
    }, CONNECT_TIMEOUT_MS)
    return () => clearTimeout(t)
  }, [busy])
  // The game starts once we're in a room that is playing (co-op at once; others after Lancer)
  useEffect(() => {
    if (open && status === 'online' && roomState === 'playing') useMenu.setState({ open: false, mode: 'coop' })
  }, [open, status, roomState])

  const clean = cleanName(name)
  const needName = (then: () => void) => {
    after.current = then
    setScreen('name')
  }
  const withName = (then: () => void) => (savedName() ? then() : needName(then))

  const solo = () => withName(() => useMenu.setState({ open: false, mode: 'solo' }))
  const join = (code: string) => {
    setError(null)
    setBusy(true)
    joinRoom(code, cleanName(savedName()) || 'Étudiant')
  }
  const create = (opts: CreateOptions) => {
    setError(null)
    setBusy(true)
    createRoom(cleanName(savedName()) || 'Étudiant', opts)
  }
  const leaveRoom = () => {
    disconnect()
    setRoomInUrl(null)
    setScreen('multi')
  }
  const back = (to: Screen = 'home') => {
    setError(null)
    setScreen(to)
  }

  if (!open) return null
  const waiting = status === 'online' && roomState === 'waiting'
  let content: ReactNode = null
  if (waiting) content = <WaitingRoom myName={cleanName(savedName())} onLeave={leaveRoom} />
  else if (screen === 'home') content = <Home onPlay={solo} onMulti={() => withName(() => setScreen('multi'))} go={setScreen} />
  else if (screen === 'name')
    content = (
      <Sub title="Ton pseudo" onBack={() => back()}>
        <div className="sm-hint">C’est le nom que les autres joueurs verront. Tu peux le changer dans Personnaliser.</div>
        <NameInput name={name} setName={setName} onEnter={() => clean && (saveName(clean), after.current())} />
        <button
          className="sm-btn gold wide"
          disabled={!clean}
          onClick={() => {
            saveName(clean)
            after.current()
          }}
        >
          Continuer
        </button>
      </Sub>
    )
  else if (screen === 'multi')
    content = (
      <Sub title="Multijoueur" onBack={() => back()}>
        <RoomList busy={busy} onJoin={join} onCreate={() => back('create')} onCode={() => back('code')} />
      </Sub>
    )
  else if (screen === 'create')
    content = (
      <Sub title="Multijoueur" onBack={() => back('multi')}>
        <CreateRoom name={cleanName(savedName())} busy={busy} onCreate={create} />
      </Sub>
    )
  else if (screen === 'code')
    content = (
      <Sub title="Multijoueur" onBack={() => back('multi')}>
        <JoinByCode initial={LINK_ROOM ?? ''} busy={busy} onJoin={join} />
      </Sub>
    )
  else if (screen === 'options')
    content = (
      <Sub title="Options" onBack={() => back()}>
        <div className="sm-panel sm-settings">
          <SettingsFields />
        </div>
      </Sub>
    )
  else if (screen === 'controls')
    content = (
      <Sub title="Contrôles" onBack={() => back()}>
        <div className="sm-panel">
          {/* the keys on a PC (a PC with a touch screen too), the buttons on a phone or tablet */}
          <table className="sm-controls">
            <thead>
              <tr>
                <th />
                <th>{IS_TOUCH ? 'Téléphone' : 'Clavier / souris'}</th>
              </tr>
            </thead>
            <tbody>
              {CONTROLS_HELP.filter((c) => !IS_TOUCH || c.touch).map((c) => (
                <tr key={c.label}>
                  <td>{c.label}</td>
                  <td>
                    {IS_TOUCH
                      ? c.touch
                      : c.keys.map((k) => (
                          <kbd key={k}>{k}</kbd>
                        ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Sub>
    )
  else if (screen === 'achievements')
    content = (
      <Sub title="Succès" onBack={() => back()}>
        <Achievements />
      </Sub>
    )
  else if (screen === 'customize')
    content = (
      <Sub title="Personnaliser" onBack={() => back()}>
        <Customize name={name} setName={setName} />
      </Sub>
    )

  return (
    <div className={`sm${screen === 'home' && !waiting ? '' : ' sm-in-sub'}`}>
      {/* The campus behind. srcSet: a larger picture can be listed here later (…-2x.webp 2688w) and big
          screens will take it, while phones keep this one */}
      <img className="sm-bg" src={`${BASE}ui/menu-background.webp`} srcSet={`${BASE}ui/menu-background.webp 1344w`} sizes="100vw" alt="" draggable={false} />
      <div className="sm-shade" />
      <img className="sm-logo" src={`${BASE}ui/logo.svg`} alt="ENXA GAME — The fight for Agadir" />
      <ProfileCard onSettings={() => setScreen('options')} />
      {screen === 'home' && !waiting && <IosTip />}
      <div className={`sm-left${screen === 'home' && !waiting ? '' : ' wide'}`}>
        {content}
        {busy && <div className="sm-status">Connexion…</div>}
        {error && <div className="sm-error">{error}</div>}
      </div>
      <footer className="sm-footer">
        <span>v{version}</span>
        <span>nassimouali.github.io/ENXA_GAME</span>
        <span>1-4 Joueurs</span>
        <span>Wave Defense &amp; Fighting</span>
      </footer>
    </div>
  )
}

type Item = { id: string; icon: IconName; label: string; action: () => void; gold?: boolean; tag?: string; disabled?: boolean }

/** The column of buttons; arrows and Enter move and pick, the focused one is gold */
function Home({ onPlay, onMulti, go }: { onPlay: () => void; onMulti: () => void; go: (s: Screen) => void }) {
  const full = useFullscreen()
  const items: Item[] = [
    { id: 'play', icon: 'play', label: 'JOUER / PLAY', action: onPlay, gold: true },
    { id: 'multi', icon: 'users', label: 'MULTIJOUEUR / MULTIPLAYER', action: onMulti },
    { id: 'roster', icon: 'roster', label: 'ROSTER / PERSONNAGES', action: () => {}, tag: 'BIENTÔT', disabled: true },
    { id: 'achievements', icon: 'trophy', label: 'SUCCÈS / ACHIEVEMENTS', action: () => go('achievements') },
    { id: 'custom', icon: 'brush', label: 'PERSONNALISER / CUSTOMIZE', action: () => go('customize') },
    { id: 'controls', icon: 'pad', label: 'CONTROLES / CONTROLS', action: () => go('controls') },
    { id: 'options', icon: 'gear', label: 'OPTIONS', action: () => go('options') },
    // Android: hide the browser's bars (an iPhone gets the home screen tip instead, IosTip)
    ...(canFullscreen() ? [{ id: 'fullscreen', icon: 'expand' as const, label: full ? 'QUITTER LE PLEIN ÉCRAN' : 'PLEIN ÉCRAN / FULL SCREEN', action: toggleFullscreen }] : []),
    ...(CAN_QUIT ? [{ id: 'quit', icon: 'exit' as const, label: 'QUITTER / QUIT', action: () => window.close() }] : []),
  ]
  const usable = items.map((it, i) => (it.disabled ? -1 : i)).filter((i) => i >= 0)
  const [focus, setFocus] = useState(0)
  const focusRef = useRef(0)
  focusRef.current = focus
  const itemsRef = useRef(items)
  itemsRef.current = items
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
        e.preventDefault()
        const at = usable.indexOf(focusRef.current)
        setFocus(usable[(at + (e.code === 'ArrowDown' ? 1 : usable.length - 1)) % usable.length])
      } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault()
        itemsRef.current[focusRef.current]?.action()
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [usable.join()])
  return (
    <nav className="sm-buttons">
      {items.map((it, i) => (
        <button
          key={it.id}
          className={`sm-main${focus === i ? ' focused' : ''}`}
          disabled={it.disabled}
          onMouseEnter={() => !it.disabled && setFocus(i)}
          onFocus={() => !it.disabled && setFocus(i)}
          onClick={it.action}
        >
          <Icon name={it.icon} />
          <span>{it.label}</span>
          {it.tag && <em className="sm-new">{it.tag}</em>}
        </button>
      ))}
      {(() => {
        const records = [
          bestWave() > 0 && `Meilleure vague : ${bestWave()}`,
          bestWave('survie') > 0 && `Survie : ${bestWave('survie')}`,
          bestTime('examen') > 0 && `Examen : ${Math.floor(bestTime('examen') / 60)}:${String(Math.floor(bestTime('examen') % 60)).padStart(2, '0')}`,
        ].filter(Boolean)
        return records.length ? <div className="sm-best">{records.join(' · ')}</div> : null
      })()}
    </nav>
  )
}

/** A screen under the main buttons: the × and a title; × or Échap goes back */
function Sub({ title, onBack, children }: { title: string; onBack: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.code === 'Escape' && onBack()
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [onBack])
  return (
    <div className="sm-sub">
      <div className="sm-sub-head">
        <CloseButton label="Retour" onClose={onBack} />
        <h1>{title}</h1>
      </div>
      {children}
    </div>
  )
}

function NameInput({ name, setName, onEnter }: { name: string; setName: (n: string) => void; onEnter?: () => void }) {
  return (
    <input
      className="sm-input"
      value={name}
      maxLength={NAME_MAX}
      placeholder="Ton nom d'étudiant"
      autoComplete="off"
      spellCheck={false}
      autoFocus
      onChange={(e) => setName(e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
    />
  )
}

/** Name and look (shirt colour; the other looks wait for the roster's models) */
function Customize({ name, setName }: { name: string; setName: (n: string) => void }) {
  const look = useProfile((s) => s.look)
  const clean = cleanName(name)
  return (
    <div className="sm-panel">
      <label className="sm-label">Pseudo</label>
      <NameInput name={name} setName={(n) => (setName(n), cleanName(n) && saveName(cleanName(n)))} />
      {!clean && <div className="sm-error">Choisis un pseudo.</div>}
      <label className="sm-label">Couleur du t-shirt</label>
      <div className="sm-looks">
        {PLAYER_LOOKS.map((_, i) => (
          <button key={i} className={`sm-look${look === i ? ' on' : ''}`} aria-label={`T-shirt ${i + 1}`} onClick={() => setLook(i)}>
            <Portrait look={i} size={44} />
            <span style={{ background: lookColour(i) }} />
          </button>
        ))}
      </div>
    </div>
  )
}

/** The Succès: unlocked ones with their date, locked ones greyed out with how to get them (secret ones: ???) */
function Achievements() {
  const got = useAchievements((s) => s.got)
  const n = ACHIEVEMENTS.filter((a) => got[a.id]).length
  return (
    <div className="sm-panel">
      <div className="sm-panel-head">
        <h2>
          {n} / {ACHIEVEMENTS.length}
        </h2>
        <span className="sm-hint">Chaque succès donne de l’XP.</span>
      </div>
      <div className="sm-achs">
        {ACHIEVEMENTS.map((a) => {
          const at = got[a.id]
          const hidden = a.secret && !at
          return (
            <div key={a.id} className={`sm-ach${at ? ' on' : ''}`}>
              <span className="sm-ach-icon">{hidden ? '❔' : a.icon}</span>
              <div className="sm-ach-body">
                <div className="sm-ach-name">{hidden ? '???' : a.name}</div>
                <div className="sm-ach-text">{hidden ? 'Succès secret' : a.text}</div>
              </div>
              <div className="sm-ach-side">
                <span>+{a.xp} XP</span>
                {at ? <small>{new Date(at).toLocaleDateString('fr-FR')}</small> : <Icon name="lock" size={14} />}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** Top right: level, name, XP bar, DH, settings, portrait */
function ProfileCard({ onSettings }: { onSettings: () => void }) {
  const xp = useProfile((s) => s.xp)
  const look = useProfile((s) => s.look)
  const amHost = useNet((s) => s.status === 'online' && s.id === s.host)
  const { level, into, need } = levelOf(xp)
  const name = savedName() || 'Étudiant'
  return (
    <div className="sm-profile">
      <div className="sm-level" aria-label={`Niveau ${level}`}>
        {level}
      </div>
      <div className="sm-who">
        <div className="sm-name">
          {name.toUpperCase()} {amHost && <span>(Hôte)</span>}
        </div>
        {/* the XP in numbers too, not only in a tooltip (a phone has no hover) */}
        <div className="sm-xp-row">
          <div className="sm-xp">
            <i style={{ width: `${(into / need) * 100}%` }} />
          </div>
          <small>
            {into} / {need} XP
          </small>
        </div>
      </div>
      <div className="sm-dh">
        {savedDh()} <small>DH</small>
      </div>
      <button className="sm-icon-btn" aria-label="Options" onClick={onSettings}>
        <Icon name="gear" size={18} />
      </button>
      <div className="sm-portrait">
        <Portrait look={look} size={34} />
      </div>
    </div>
  )
}

/** In-game: the room code, the mode, who is here, invite, and (host) public or private */
export function RoomBadge() {
  const room = useNet((s) => s.room)
  const status = useNet((s) => s.status)
  const players = useNet((s) => s.players)
  const host = useNet((s) => s.host)
  const id = useNet((s) => s.id)
  const mode = useNet((s) => s.mode)
  const vis = useNet((s) => s.vis)
  const [copied, setCopied] = useState(false)
  const [qr, setQr] = useState(false)
  if (!room || status === 'off' || status === 'refused') return null
  const others = Object.entries(players)
  const rules = MODES[mode]
  const invite = () =>
    inviteToRoom(room).then((how) => {
      if (how !== 'copied') return
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  return (
    <div className="room-badge glass">
      <div className="room-head">
        <span className="room-code">
          {rules.label}
          {vis === 'private' ? ' (privée)' : ''} · {room}
        </span>
        <span className="room-count">{status === 'online' ? `${others.length + 1}/${rules.maxPlayers}` : 'reconnexion…'}</span>
      </div>
      {/* the buttons on one row of their own; data-touch-ui: a tap here doesn't also start the joystick */}
      <div className="room-actions">
        <button className="room-copy" data-touch-ui onClick={invite}>
          {copied ? 'Lien copié' : 'Inviter'}
        </button>
        <button className={`room-copy room-qr-btn${qr ? ' on' : ''}`} data-touch-ui aria-label="QR code de la partie" onClick={() => setQr(!qr)}>
          QR
        </button>
        {host === id && status === 'online' && (
          <button className="room-copy" data-touch-ui onClick={() => setVisibility(vis === 'public' ? 'private' : 'public')}>
            Rendre {vis === 'public' ? 'privée' : 'publique'}
          </button>
        )}
      </div>
      {qr && <img className="room-qr" src={qrCode(roomLink(room))} alt={`QR code pour rejoindre la partie ${room}`} />}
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

/** iPhone, Safari: how to put the game on the home screen (once; × hides it for good) */
function IosTip() {
  const [show, setShow] = useState(showIosTip)
  if (!show) return null
  return (
    <div className="sm-tip">
      <span>
        Installe le jeu : touche <b>Partager</b> → <b>Sur l’écran d’accueil</b>
      </span>
      <button
        className="sm-tip-close"
        aria-label="Fermer"
        onClick={() => {
          dismissIosTip()
          setShow(false)
        }}
      >
        ×
      </button>
    </div>
  )
}
