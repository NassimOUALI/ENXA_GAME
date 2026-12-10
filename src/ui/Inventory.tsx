import { useEffect, useState } from 'react'
import { describeEffect, FILIERE_LABELS, RARITY_LABELS, useItems, type Slot } from '../game/items'
import { bagCapacity, bagUsed, usePlayer } from '../game/stats'
import { useUi } from '../game/ui'
import { Backdrop } from './Shop'
import './panels.css'
import { WeaponPreview } from './WeaponPreview'

const SLOT_LABELS: Record<Slot, string> = {
  weapon: 'Arme',
  offhand: 'Main gauche',
  head: 'Tête',
  body: 'Dos / corps',
  gadget: 'Gadget',
  accessory_1: 'Accessoire 1',
  accessory_2: 'Accessoire 2',
}

/** The bag (Tab): what you carry on the left, the chosen item's details and Use / Equip on the right. */
export function Inventory() {
  const open = useUi((s) => s.panel?.kind === 'inventory')
  const close = useUi((s) => s.close)
  const data = useItems((s) => s.data)
  const byId = useItems((s) => s.byId)
  const dh = usePlayer((s) => s.dh)
  const bag = usePlayer((s) => s.bag)
  const equipped = usePlayer((s) => s.equipped)
  const [selected, setSelected] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setMsg(null)
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, close])

  if (!open) return null
  const ids = Object.keys(bag).filter((id) => byId[id])
  const id = selected && bag[selected] ? selected : ids[0]
  const item = id ? byId[id] : undefined

  const act = () => {
    if (!item) return
    setMsg(usePlayer.getState().use(item.id))
  }

  return (
    <Backdrop onClose={close}>
      <div className="panel" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div className="panel-title">Sac</div>
          <span className="panel-sub">
            {bagUsed(bag)} / {bagCapacity(equipped)} places
          </span>
          <div className="panel-dh">{dh} DH</div>
        </div>
        <div className="panel-body">
          <div className="panel-list">
            {ids.length === 0 && <div className="panel-empty">Ton sac est vide. La cafétéria est derrière K.</div>}
            {ids.map((i) => (
              <button
                key={i}
                className={`panel-row${i === id ? ' selected' : ''}`}
                onClick={() => {
                  setSelected(i)
                  setMsg(null)
                }}
              >
                <span className="dot" style={{ background: data?.rarities[byId[i].rarity]?.color }} />
                {byId[i].name}
                <span className="count">× {bag[i]}</span>
              </button>
            ))}
          </div>
          {item ? (
            <div className="panel-detail">
              <h3>{item.name}</h3>
              <div className="rarity" style={{ color: data?.rarities[item.rarity]?.color }}>
                {RARITY_LABELS[item.rarity] ?? item.rarity} · {FILIERE_LABELS[item.branch] ?? item.branch}
                {item.slot ? ` · ${SLOT_LABELS[item.slot]}` : ''}
              </div>
              {item.slot === 'weapon' && <WeaponPreview id={item.id} />}
              <p>{item.description}</p>
              <ul className="effects">
                {item.effects.map((e, k) => (
                  <li key={k}>{describeEffect(e)}</li>
                ))}
              </ul>
              <div className="panel-actions">
                <button className="panel-btn" onClick={act}>
                  {item.slot ? 'Équiper' : 'Utiliser'}
                </button>
              </div>
              {msg && <div className="panel-msg">{msg}</div>}
            </div>
          ) : (
            <div className="panel-detail" />
          )}
        </div>
        <div className="slots">
          {(data?.equipment_slots ?? []).map((slot) => {
            const eq = equipped[slot]
            return (
              <div key={slot} className={`slot${eq ? ' filled' : ''}`}>
                {SLOT_LABELS[slot] ?? slot}
                <b>{eq ? byId[eq]?.name : '—'}</b>
                {eq && (
                  <button onClick={() => setMsg(usePlayer.getState().unequip(slot))}>
                    Retirer
                  </button>
                )}
              </div>
            )
          })}
        </div>
        <div className="panel-foot">
          <span>Tab · Fermer le sac</span>
          <button className="panel-close" onClick={close}>
            Échap · Fermer
          </button>
        </div>
      </div>
    </Backdrop>
  )
}
