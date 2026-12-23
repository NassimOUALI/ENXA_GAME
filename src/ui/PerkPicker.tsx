import { useEffect } from 'react'
import { useCombat } from '../game/combat'
import { rules } from '../game/net'
import { rollPerks, takePerk, usePerks, type Perk } from '../game/perks'
import { energyMax, usePlayer } from '../game/stats'
import { useUi } from '../game/ui'
import { useWaves } from '../game/Waves'
import { resume } from './RunMenus'
import { IS_TOUCH } from '../game/touch'
import './panels.css'

// After each wave: pick one of three perks for the rest of the run. The next wave can't start
// until one is picked. In co-op each student picks their own (every game sees the wave go up).

const KEYS = ['Digit1', 'Digit2', 'Digit3']

function pick(p: Perk) {
  takePerk(p)
  if (p.id === 'heal') {
    const c = useCombat.getState()
    if (!c.down) useCombat.setState({ hp: c.maxHp })
    usePlayer.setState({ energy: energyMax() })
  }
  usePlayer.getState().toast(`${p.icon} ${p.title} · ${p.text}`, 'var(--green)')
  resume()
}

export function PerkPicker() {
  const open = useUi((s) => s.panel?.kind === 'perks')
  const offer = usePerks((s) => s.offer)

  useEffect(() => {
    // A wave cleared (it went up after a fight): three perks on offer
    const offWaves = useWaves.subscribe((s, prev) => {
      if (s.wave !== prev.wave + 1 || prev.phase !== 'fighting' || !rules().perks) return
      usePerks.setState({ offer: rollPerks() })
      if (!useUi.getState().panel) useUi.getState().open({ kind: 'perks' })
    })
    // In the shop or the bag when the wave ended: the choice comes once it's closed
    const offUi = useUi.subscribe((s, prev) => {
      if (prev.panel && !s.panel && usePerks.getState().offer) useUi.getState().open({ kind: 'perks' })
    })
    // 1, 2, 3 pick
    const onKey = (e: KeyboardEvent) => {
      const i = KEYS.indexOf(e.code)
      const choice = usePerks.getState().offer?.[i]
      if (i < 0 || e.repeat || useUi.getState().panel?.kind !== 'perks' || !choice) return
      e.preventDefault()
      pick(choice)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      offWaves()
      offUi()
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  if (!open || !offer) return null
  return (
    <div className="panel-backdrop" data-touch-ui>
      <div className="perk-pick">
        <div className="menu-kicker">VAGUE TERMINÉE</div>
        <h1 className="perk-title">Choisis un bonus</h1>
        <div className="menu-sub">Il dure jusqu'à la fin de la partie.</div>
        <div className="perk-cards">
          {offer.map((p, i) => (
            <button key={p.id} className="perk-card glass" onClick={() => pick(p)}>
              <span className="perk-icon">{p.icon}</span>
              <b>{p.title}</b>
              <span>{p.text}</span>
              {!IS_TOUCH && <kbd>{i + 1}</kbd>}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
