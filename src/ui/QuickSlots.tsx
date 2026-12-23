import { useEffect, useState } from 'react'
import { useItems, type Item } from '../game/items'
import { inMenu } from '../game/pause'
import { usePlayer } from '../game/stats'
import { IS_TOUCH } from '../game/touch'

// Keys 1-4: eat or drink from the bag without opening it. The slots fill by themselves with the
// food and drinks the student carries (in shop order); tap a tile on a phone.

const KEYS = ['Digit1', 'Digit2', 'Digit3', 'Digit4']

/** Food and drinks in the bag, in shop order, at most 4 */
export function quickItems(bag: Record<string, number>, items: Item[]) {
  return items.filter((i) => !i.slot && i.category === 'consumable' && (bag[i.id] ?? 0) > 0).slice(0, 4)
}

function useSlot(i: number) {
  const p = usePlayer.getState()
  const item = quickItems(p.bag, useItems.getState().data?.items ?? [])[i]
  if (!item) return
  const err = p.use(item.id)
  if (err) p.toast(err, 'var(--red)')
}

export function QuickSlots() {
  const bag = usePlayer((s) => s.bag)
  const cooldowns = usePlayer((s) => s.cooldowns)
  const items = useItems((s) => s.data?.items) ?? []
  const slots = quickItems(bag, items)
  // redraw while something is cooling down
  const [, tick] = useState(0)
  const cooling = slots.some((s) => (cooldowns[s.id] ?? 0) > performance.now() / 1000)
  useEffect(() => {
    if (!cooling) return
    const id = setInterval(() => tick((n) => n + 1), 250)
    return () => clearInterval(id)
  }, [cooling])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const i = KEYS.indexOf(e.code)
      if (i < 0 || e.repeat || inMenu() || (e.target as HTMLElement)?.tagName === 'INPUT') return
      useSlot(i)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!slots.length) return null
  const now = performance.now() / 1000
  return (
    <div className="quick-slots" data-touch-ui>
      {slots.map((item, i) => {
        const wait = Math.ceil((cooldowns[item.id] ?? 0) - now)
        return (
          <button key={item.id} className={`glass quick-slot${wait > 0 ? ' cooling' : ''}`} onClick={() => useSlot(i)}>
            {/* the key on a PC; a phone taps the tile */}
            {!IS_TOUCH && <span className="quick-key">{i + 1}</span>}
            <span className="quick-name">{item.name}</span>
            <span className="quick-count">{wait > 0 ? `${wait} s` : `×${bag[item.id]}`}</span>
          </button>
        )
      })}
    </div>
  )
}
