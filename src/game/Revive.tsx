import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import { revived } from './achievements'
import { useCombat } from './combat'
import { PromptBubble } from './Interact'
import { online, remotes, rules, useNet } from './net'
import { inMenu } from './pause'
import { playerPosition } from './Player'
import { reviving, standUp, useRun } from './run'
import { useTravel } from './travel'
import { useWaves } from './Waves'
import { usePlayer } from './stats'

// Co-op: a knocked-out student lies on the ground until a teammate holds E next to them for a few
// seconds. The one reviving says so with their position ('rv' in their 's' message); the downed
// student's own game counts the time and gets up, so the server needs nothing new.
// Clearing a wave also gets everyone who is down back up.

/** s of holding E to get someone up */
export const REVIVE_TIME = 3
/** m: how close the reviver must stay */
const REVIVE_REACH = 2.2
/** Health share a revived student gets back */
const REVIVE_HP = 0.5

export function Revive() {
  // E held down (keyboard, or the E button on a phone)
  const held = useRef(false)
  const progress = useRef(0)
  const bar = useRef<HTMLDivElement>(null)
  /** The downed teammate we're next to, and where they lie */
  const [near, setNear] = useState<{ id: string; at: [number, number, number] } | null>(null)
  const nearId = useRef<string | null>(null)
  const helped = useRef(0)
  // Real time between frames: the 3 s must be 3 s even on a slow machine (frame time is capped)
  const lastAt = useRef(performance.now())

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'KeyE' && !inMenu()) held.current = true
    }
    const up = (e: KeyboardEvent) => {
      if (e.code === 'KeyE') held.current = false
    }
    const blur = () => (held.current = false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    // A cleared wave gets everyone back up
    const offWaves = useWaves.subscribe((s, prev) => {
      if (s.wave > prev.wave && useCombat.getState().down && rules().lives === 0) {
        standUp(REVIVE_HP)
        usePlayer.getState().toast('Vague terminée · tu te relèves', 'var(--green)')
      }
    })
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
      offWaves()
      reviving.target = null
    }
  }, [])

  useFrame(() => {
    const t = performance.now()
    // up to half a second a frame (longer: the tab was in the background)
    const dt = Math.min((t - lastAt.current) / 1000, 0.5)
    lastAt.current = t
    const coop = online() && rules().revive
    const map = useTravel.getState().map
    const meDown = useCombat.getState().down

    // ---- Reviving someone: the nearest downed teammate within reach ----
    let target: string | null = null
    let at: [number, number, number] | null = null
    if (coop && !meDown) {
      let best = REVIVE_REACH
      for (const [id, r] of remotes) {
        if (r.map !== map || r.hp > 0) continue
        const d = Math.hypot(r.target.x - playerPosition.x, r.target.z - playerPosition.z)
        if (d < best && Math.abs(r.target.y - playerPosition.y) < 1.5) {
          best = d
          target = id
          at = [r.target.x, r.target.y, r.target.z]
        }
      }
    }
    if (target !== nearId.current) {
      nearId.current = target
      setNear(target && at ? { id: target, at } : null)
      progress.current = 0
    }
    const active = !!target && held.current && !inMenu()
    reviving.target = active ? target : null
    const before = progress.current
    progress.current = active ? Math.min(1, progress.current + dt / REVIVE_TIME) : 0
    // full: their game gets them up at the same moment (counted for the Succès)
    if (progress.current >= 1 && before < 1) revived()
    if (bar.current) bar.current.style.width = `${progress.current * 100}%`

    // ---- Being revived: a teammate next to us says they're on it ----
    if (!meDown) {
      helped.current = 0
      return
    }
    let by: string | null = null
    if (coop) {
      const myId = useNet.getState().id
      for (const [id, r] of remotes)
        if (r.reviving === myId && r.map === map && r.hp > 0 && Math.hypot(r.target.x - playerPosition.x, r.target.z - playerPosition.z) < REVIVE_REACH + 0.8) by = id
    }
    helped.current = by ? helped.current + dt : 0
    const p = Math.min(1, helped.current / REVIVE_TIME)
    const shown = useRun.getState().revive
    if (Math.abs(shown.progress - p) > 0.02 || shown.by !== by) useRun.setState({ revive: { progress: p, by } })
    if (p >= 1 && by) {
      const name = useNet.getState().players[by]?.name ?? 'un camarade'
      standUp(REVIVE_HP)
      usePlayer.getState().toast(`${name} t'a relevé`, 'var(--green)')
    }
  })

  if (!near) return null
  const name = useNet.getState().players[near.id]?.name ?? 'Étudiant'
  return (
    <Html position={[near.at[0], near.at[1] + 0.6, near.at[2]]} center zIndexRange={[10, 0]}>
      <div style={{ display: 'grid', gap: 6, justifyItems: 'center' }}>
        <PromptBubble label={`Maintenir · relever ${name}`} />
        <div style={{ width: 140, height: 6, borderRadius: 3, background: 'rgba(0,0,0,0.4)', overflow: 'hidden' }}>
          <div ref={bar} style={{ width: 0, height: '100%', background: 'var(--green)' }} />
        </div>
      </div>
    </Html>
  )
}
