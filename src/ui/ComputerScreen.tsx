import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useComputer } from '../game/computer'
import './computer.css'

// What the library laptop shows once the camera has zoomed in. Laid out at a fixed resolution and
// scaled to cover the laptop's screen exactly. Everything needs the campus network, which is down,
// except the terminal.
const RES = { w: 960, h: 600 }
const NETWORK_ERROR = "Campus Connect isn't working"

export function ComputerScreen() {
  const active = useComputer((s) => s.active)
  const rect = useComputer((s) => s.rect)
  const close = useComputer((s) => s.close)

  useEffect(() => {
    if (!active) return
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') close()
    }
    // Capture phase, so Esc still works while the terminal has the keyboard
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [active, close])

  if (!active || !rect) return null
  return (
    <>
      <div className="pc-screen" style={{ left: rect.left, top: rect.top, width: RES.w, height: RES.h, transform: `scale(${rect.width / RES.w}, ${rect.height / RES.h})` }}>
        <Os />
      </div>
      <button className="pc-leave" onClick={close}>
        Échap · Quitter l'ordinateur
      </button>
    </>
  )
}

function Os() {
  const power = useComputer((s) => s.power)
  const setPower = useComputer((s) => s.setPower)
  const [error, setError] = useState<string | null>(null)
  const [terminal, setTerminal] = useState(false)

  useEffect(() => {
    if (power !== 'booting') return
    const t = setTimeout(() => setPower('on'), 1800)
    return () => clearTimeout(t)
  }, [power, setPower])

  if (power === 'off')
    return (
      <div className="pc-off">
        <button className="pc-power" onClick={() => setPower('booting')} title="Allumer">
          ⏻
        </button>
        <div className="pc-off-hint">Cliquez pour allumer</div>
      </div>
    )
  if (power === 'booting')
    return (
      <div className="pc-boot">
        <div className="pc-logo">ENSA</div>
        <div className="pc-logo-sub">Agadir</div>
        <div className="pc-spinner" />
      </div>
    )

  const fail = () => setError(NETWORK_ERROR)
  const icons: { label: string; glyph: string; color: string; run: () => void }[] = [
    { label: 'Chrome', glyph: '◉', color: '#e8eef7', run: fail },
    { label: 'Fichiers', glyph: '▤', color: '#f2c14e', run: fail },
    { label: 'Messagerie', glyph: '✉', color: '#7cc4f5', run: fail },
    { label: 'ENT', glyph: '⌂', color: '#b98be8', run: fail },
    { label: 'Terminal', glyph: '>_', color: '#1f2328', run: () => setTerminal(true) },
    { label: 'Corbeille', glyph: '🗑', color: '#cfd6dd', run: fail },
  ]
  return (
    <div className="pc-desktop">
      <div className="pc-wallpaper">
        <span>ENSA Agadir</span>
        <small>Bibliothèque · poste 03</small>
      </div>
      <div className="pc-icons">
        {icons.map((i) => (
          <button key={i.label} className="pc-icon" onClick={i.run}>
            <span className="pc-icon-glyph" style={{ background: i.color, color: i.label === 'Terminal' ? '#7ee787' : '#333' }}>
              {i.glyph}
            </span>
            {i.label}
          </button>
        ))}
      </div>
      {terminal && <Terminal onExit={() => setTerminal(false)} />}
      {error && (
        <div className="pc-dialog-back">
          <div className="pc-dialog">
            <div className="pc-title">Erreur réseau</div>
            <div className="pc-dialog-body">
              <span className="pc-warn">⚠</span>
              {error}
            </div>
            <button className="pc-ok" onClick={() => setError(null)} autoFocus>
              OK
            </button>
          </div>
        </div>
      )}
      <Taskbar onClick={fail} />
    </div>
  )
}

function Taskbar({ onClick }: { onClick: () => void }) {
  const [now, setNow] = useState(new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10000)
    return () => clearInterval(t)
  }, [])
  return (
    <div className="pc-taskbar">
      <button className="pc-start" onClick={onClick}>
        ENSA
      </button>
      <div className="pc-tray">
        <button className="pc-net" onClick={onClick} title="Campus Connect : déconnecté">
          ⚠ Campus Connect
        </button>
        <span>{now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</span>
      </div>
    </div>
  )
}

// ---- Terminal: a tiny shell over a pretend home folder ----
type Dir = { [name: string]: Dir | string }
const HOME: Dir = {
  Documents: {
    'rapport_pfa.txt': 'Rapport de PFA — version 0.3\n(Dernière modification : la veille du rendu, comme toujours.)',
    'cours_analyse.txt': "Chapitre 4 : Intégrales généralisées.\nÀ réviser avant le rattrapage.",
  },
  Downloads: {},
  'notes.txt':
    "- Rendre le TP de réseaux (impossible, Campus Connect est encore en panne)\n- Personne n'a vu le directeur depuis la rentrée\n- Les profs sont bizarres en ce moment... leurs yeux brillent ?",
  'emploi_du_temps.txt': 'Lun  08:30  Analyse          Amphi N\nMar  10:15  Réseaux          H9\nMer  14:00  Programmation    H10\nJeu  08:30  Physique         Amphi E\nVen  10:15  Anglais          F2',
}
const USER = 'etudiant'
const HOST = 'biblio-pc03'

function resolve(cwd: string[], arg: string): string[] | null {
  const parts = arg.startsWith('/') || arg.startsWith('~') ? arg.replace(/^~\/?/, '').replace(/^\/home\/etudiant\/?/, '').split('/') : [...cwd, ...arg.split('/')]
  const out: string[] = []
  for (const p of parts) {
    if (!p || p === '.') continue
    if (p === '..') out.pop()
    else out.push(p)
  }
  let node: Dir | string = HOME
  for (const p of out) {
    if (typeof node === 'string' || !(p in node)) return null
    node = node[p]
  }
  return out
}
const nodeAt = (path: string[]): Dir | string => path.reduce<Dir | string>((n, p) => (n as Dir)[p], HOME)
const pathText = (path: string[]) => '~' + path.map((p) => '/' + p).join('')

function Terminal({ onExit }: { onExit: () => void }) {
  const [lines, setLines] = useState<string[]>(["Bienvenue sur le poste de la bibliothèque. Tapez 'help' pour la liste des commandes."])
  const [cwd, setCwd] = useState<string[]>([])
  const [input, setInput] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [hIndex, setHIndex] = useState(-1)
  const inputRef = useRef<HTMLInputElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bodyRef.current?.scrollTo(0, bodyRef.current.scrollHeight)
  }, [lines])
  useEffect(() => inputRef.current?.focus(), [])

  const prompt = `${USER}@${HOST}:${pathText(cwd)}$`

  const run = (raw: string): string[] | 'clear' | 'exit' => {
    const [cmd, ...args] = raw.trim().split(/\s+/)
    const arg = args.join(' ')
    switch (cmd) {
      case '':
        return []
      case 'help':
        return ['Commandes : help, ls, cd, pwd, cat, echo, whoami, hostname, date, uname, history, clear, exit', '(ping, curl, ssh, apt... ont besoin du réseau)']
      case 'ls': {
        const path = arg ? resolve(cwd, arg) : cwd
        if (!path) return [`ls: impossible d'accéder à '${arg}': Aucun fichier ou dossier de ce type`]
        const n = nodeAt(path)
        if (typeof n === 'string') return [arg]
        const names = Object.keys(n).map((k) => (typeof n[k] === 'string' ? k : k + '/'))
        return [names.join('  ') || '']
      }
      case 'cd': {
        const path = arg ? resolve(cwd, arg) : []
        if (!path) return [`cd: ${arg}: Aucun fichier ou dossier de ce type`]
        if (typeof nodeAt(path) === 'string') return [`cd: ${arg}: N'est pas un dossier`]
        setCwd(path)
        return []
      }
      case 'pwd':
        return ['/home/etudiant' + cwd.map((p) => '/' + p).join('')]
      case 'cat': {
        if (!arg) return ['cat: opérande manquant']
        const path = resolve(cwd, arg)
        if (!path) return [`cat: ${arg}: Aucun fichier ou dossier de ce type`]
        const n = nodeAt(path)
        return typeof n === 'string' ? n.split('\n') : [`cat: ${arg}: est un dossier`]
      }
      case 'echo':
        return [arg]
      case 'whoami':
        return [USER]
      case 'hostname':
        return [HOST]
      case 'date':
        return [new Date().toLocaleString('fr-FR')]
      case 'uname':
        return [args.includes('-a') ? `ENSA-OS ${HOST} 6.1.0-ensa x86_64 GNU/Linux` : 'ENSA-OS']
      case 'history':
        return history.map((h, i) => `${String(i + 1).padStart(4)}  ${h}`)
      case 'clear':
        return 'clear'
      case 'exit':
        return 'exit'
      case 'sudo':
        return [`[sudo] mot de passe de ${USER} :`, `${USER} n'apparaît pas dans le fichier sudoers. Cet incident sera signalé au directeur.`]
      case 'ping':
      case 'curl':
      case 'wget':
      case 'ssh':
      case 'apt':
      case 'git':
      case 'nslookup':
        return [`${cmd}: ${NETWORK_ERROR}`]
      default:
        return [`${cmd}: commande introuvable`]
    }
  }

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation()
    if (e.key === 'Enter') {
      const out = run(input)
      if (input.trim()) setHistory((h) => [...h, input])
      setHIndex(-1)
      if (out === 'exit') return onExit()
      if (out === 'clear') setLines([])
      else setLines((l) => [...l, `${prompt} ${input}`, ...out])
      setInput('')
    } else if (e.key === 'ArrowUp' && history.length) {
      const i = hIndex < 0 ? history.length - 1 : Math.max(0, hIndex - 1)
      setHIndex(i)
      setInput(history[i])
      e.preventDefault()
    } else if (e.key === 'ArrowDown' && hIndex >= 0) {
      const i = hIndex + 1
      setHIndex(i < history.length ? i : -1)
      setInput(i < history.length ? history[i] : '')
      e.preventDefault()
    }
  }

  return (
    <div className="pc-window pc-terminal" onClick={() => inputRef.current?.focus()}>
      <div className="pc-title">
        Terminal — {USER}@{HOST}
        <button className="pc-close" onClick={onExit}>
          ✕
        </button>
      </div>
      <div className="pc-term-body" ref={bodyRef}>
        {lines.map((l, i) => (
          <div key={i}>{l || ' '}</div>
        ))}
        <div className="pc-term-input">
          <span>{prompt}&nbsp;</span>
          <input ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={onKeyDown} spellCheck={false} autoComplete="off" />
        </div>
      </div>
    </div>
  )
}
