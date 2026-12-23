import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { useMenu } from '../game/menu'
import { rules } from '../game/net'
import { inMenu } from '../game/pause'
import { usePlayer } from '../game/stats'
import { useWaves } from '../game/Waves'
import { IS_TOUCH } from '../game/touch'

// First-run tips: three short cards, one at a time, each shown once ever (saved in the browser).
//  - wave:  as soon as you're in the game, how to start a wave
//  - dh:    the first time you earn DH, what it's for
//  - shops: once the first wave is cleared, where the two shops are (with the on-screen markers)

type TipId = 'wave' | 'dh' | 'shops'
const TIPS: Record<TipId, { icon: string; title: string; text: string }> = {
  wave: {
    icon: '⚔️',
    title: 'Lance la vague',
    text: IS_TOUCH ? 'Touche « Lancer » en haut à droite quand tu es prêt. Rien ne vient avant.' : 'Appuie sur Entrée, ou sur « Lancer » en haut à droite, quand tu es prêt. Rien ne vient avant.',
  },
  dh: { icon: '🪙', title: 'Les DH', text: "Chaque ennemi K.O. et chaque vague finie te rapportent des DH. Ils servent à manger, te soigner et t'armer." },
  shops: { icon: '🛒', title: 'Où dépenser', text: 'Cafétéria 🍞 : de quoi manger et boire. Imprimerie 🖨️ : armes et protections. Les repères à l’écran te guident.' },
}
const SHOW_FOR = 12_000 // ms, unless closed before

const useTips = create<{ seen: TipId[]; see: (id: TipId) => void }>()(
  persist((set, get) => ({ seen: [], see: (id) => !get().seen.includes(id) && set({ seen: [...get().seen, id] }) }), { name: 'ensa-tips' }),
)

/** The tip to show now, if any: its moment has come and it hasn't been seen */
function due(seen: TipId[], dh0: number): TipId | null {
  const w = useWaves.getState()
  if (!seen.includes('wave')) return 'wave'
  if (!seen.includes('dh') && usePlayer.getState().dh > dh0) return 'dh'
  if (!seen.includes('shops') && (w.wave > 1 || seen.includes('dh')) && w.phase !== 'fighting') return 'shops'
  return null
}

export function Tips() {
  const seen = useTips((s) => s.seen)
  const menuOpen = useMenu((s) => s.open)
  const [shown, setShown] = useState<TipId | null>(null)
  // DH when the game started: the 'dh' tip waits for the first DH earned
  const [dh0] = useState(() => usePlayer.getState().dh)

  // Look for a due tip a few times a second (cheap, and keeps this out of the game loop)
  useEffect(() => {
    if (menuOpen || shown) return
    const id = setInterval(() => {
      if (inMenu() || !rules().waves) return
      const next = due(useTips.getState().seen, dh0)
      // no shops in this mode: DH and the shops can wait for a game that has them
      if (next && (rules().shops || next === 'wave')) setShown(next)
    }, 400)
    return () => clearInterval(id)
  }, [menuOpen, shown, dh0, seen])

  // Shown: counts as seen at once, goes away by itself
  useEffect(() => {
    if (!shown) return
    useTips.getState().see(shown)
    const id = setTimeout(() => setShown(null), SHOW_FOR)
    return () => clearTimeout(id)
  }, [shown])

  if (!shown || menuOpen) return null
  const tip = TIPS[shown]
  return (
    <div className="tip-card" role="status">
      <span className="tip-icon">{tip.icon}</span>
      <div>
        <b>{tip.title}</b>
        <p>{tip.text}</p>
      </div>
      <button onClick={() => setShown(null)}>OK</button>
    </div>
  )
}

if (import.meta.env.DEV) (window as unknown as { __tips: unknown }).__tips = useTips
