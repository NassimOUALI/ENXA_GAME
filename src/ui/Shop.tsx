import { Fragment, useEffect, useMemo, useState } from 'react'
import { openBranchShops, useProgress } from '../game/progress'
import { describeEffect, FILIERE_LABELS, FILIERE_ORDER, RARITY_LABELS, UNLOCK_LABELS, useItems, type Item } from '../game/items'
import { usePlayer } from '../game/stats'
import { useUi } from '../game/ui'
import './panels.css'
import { WeaponPreview } from './WeaponPreview'

// What each shopkeeper says when you open their shop (shops not listed say nothing)
const GREETINGS: Record<string, string> = {
  shop_cafeteria: '« Mange, mon enfant. Tu vas en avoir besoin. »',
  shop_imprimerie: '« Ici on imprime tout. Même de quoi te défendre. »',
}

/** A shop from items.json: its items on the left, the chosen one's details and Buy on the right. */
export function Shop() {
  const panel = useUi((s) => s.panel)
  const close = useUi((s) => s.close)
  const data = useItems((s) => s.data)
  const dh = usePlayer((s) => s.dh)
  const bag = usePlayer((s) => s.bag)
  const equipped = usePlayer((s) => s.equipped)
  const flags = useProgress((s) => s.flags)
  const isOpen = (flag?: string | null) => !flag || flags.includes(flag)
  const shopId = panel?.kind === 'shop' ? panel.shop : null
  // The Imprimerie also serves the filière shops whose teacher has been beaten, as tabs
  const branchShops = openBranchShops(flags)
  const tabs = shopId === 'shop_imprimerie' || branchShops.includes(shopId ?? '') ? ['shop_imprimerie', ...branchShops] : []
  const shop = data?.shops.find((s) => s.id === shopId)
  // Grouped by filière, cheapest first in each
  const items = useMemo(
    () =>
      data && shopId
        ? data.items
            .filter((i) => i.shop === shopId)
            .sort((a, b) => FILIERE_ORDER.indexOf(a.branch) - FILIERE_ORDER.indexOf(b.branch) || a.price - b.price)
        : [],
    [data, shopId],
  )
  const grouped = new Set(items.map((i) => i.branch)).size > 1
  const [selected, setSelected] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const item: Item | undefined = items.find((i) => i.id === selected) ?? items[0]

  useEffect(() => {
    setSelected(null)
    setMsg(null)
  }, [shopId])
  useEffect(() => {
    if (!shopId) return
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [shopId, close])

  if (!shopId) return null
  if (!data || !shop) return <Backdrop onClose={close}>Chargement…</Backdrop>
  const locked = !isOpen(shop.unlock)
  const itemLocked = !!item?.unlock && !isOpen(item.unlock)
  const owned = item ? (bag[item.id] ?? 0) + (Object.values(equipped).includes(item.id) ? 1 : 0) : 0

  const buy = () => {
    if (!item) return
    setMsg(usePlayer.getState().buy(item))
  }

  return (
    <Backdrop onClose={close}>
      <div className="panel" onClick={(e) => e.stopPropagation()}>
        <div className="panel-head">
          <div className="panel-title">{shop.name}</div>
          <div className="panel-dh">{dh} DH</div>
        </div>
        {tabs.length > 1 && (
          <div className="shop-tabs">
            {tabs.map((id) => (
              <button key={id} className={id === shopId ? 'on' : ''} onClick={() => useUi.getState().open({ kind: 'shop', shop: id })}>
                {data.shops.find((x) => x.id === id)?.name ?? id}
              </button>
            ))}
          </div>
        )}
        <div className="panel-quote">
          <b style={{ color: 'var(--label)', fontWeight: 600 }}>{shop.keeper}</b> {GREETINGS[shop.id] ?? ''}
        </div>
        {locked ? (
          <div className="panel-quote">Fermé pour l'instant.</div>
        ) : (
          <div className="panel-body">
            <div className="panel-list">
              {items.map((i, k) => (
                <Fragment key={i.id}>
                {grouped && i.branch !== items[k - 1]?.branch && <div className="panel-group">{FILIERE_LABELS[i.branch] ?? i.branch}</div>}
                <button
                  className={`panel-row${i.id === item?.id ? ' selected' : ''}`}
                  onClick={() => {
                    setSelected(i.id)
                    setMsg(null)
                  }}
                >
                  <span className="dot" style={{ background: data.rarities[i.rarity]?.color }} />
                  {i.name}
                  <span className={`price${i.unlock && !isOpen(i.unlock) ? ' locked' : ''}`}>
                    {i.unlock && !isOpen(i.unlock) ? 'Verrouillé' : `${i.price} DH`}
                  </span>
                </button>
                </Fragment>
              ))}
            </div>
            {item && (
              <div className="panel-detail">
                <h3>{item.name}</h3>
                <div className="rarity" style={{ color: data.rarities[item.rarity]?.color }}>
                  {RARITY_LABELS[item.rarity] ?? item.rarity} · {FILIERE_LABELS[item.branch] ?? item.branch}
                </div>
                {item.slot === 'weapon' && <WeaponPreview id={item.id} />}
                <p>{item.description}</p>
                <ul className="effects">
                  {typeof item.stats?.attack === 'number' && <li>+{item.stats.attack} Attaque</li>}
                  {item.effects.map((e, k) => (
                    <li key={k}>{describeEffect(e)}</li>
                  ))}
                </ul>
                <div className="panel-actions">
                  <button className="panel-btn" disabled={itemLocked || dh < item.price} onClick={buy}>
                    Acheter · {item.price} DH
                  </button>
                  <span className="panel-owned">Possédé : {owned}</span>
                </div>
                {itemLocked && <div className="panel-owned">🔒 {UNLOCK_LABELS[item.unlock!] ?? 'Pas encore disponible'}</div>}
                {msg && <div className="panel-msg">{msg}</div>}
              </div>
            )}
          </div>
        )}
        <div className="panel-foot">
          <span />
          <button className="panel-close" onClick={close}>
            Échap · Fermer
          </button>
        </div>
      </div>
    </Backdrop>
  )
}

export function Backdrop({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div className="panel-backdrop" data-touch-ui onClick={onClose}>
      {children}
    </div>
  )
}
