import { useFrame } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { targets } from './combat'
import { rules } from './net'
import { inMenu } from './pause'
import { playerPosition } from './Player'
import { useWaves } from './Waves'

// The last few enemies of a wave are easy to lose behind a building: arrows at the edge of the
// screen point to the ones out of view, and a small arrow over the head marks the ones in view but
// farther than NEAR (maybe behind a wall), each with how far they are. The tracker (in the 3D scene)
// works out where they are on screen; the arrows (over the page) draw them.

/** Arrows show once this few enemies are left in the wave */
const SHOW_AT = 3
/** Screen margin the arrows keep to, in normalised screen units (1 = half the screen) */
const EDGE_X = 0.9
const EDGE_Y = 0.82
/** m: closer enemies in view need no marker */
const NEAR = 10

type Marker = { x: number; y: number; angle: number; dist: number }
/** The enemies to mark, in screen pixels, refreshed every frame */
const markers: Marker[] = []

const _p = new THREE.Vector3()
const _fwd = new THREE.Vector3()

/** In the Canvas: where the enemies to mark are on screen */
export function EnemyTracker() {
  useFrame(({ camera, size }) => {
    markers.length = 0
    const w = useWaves.getState()
    if (w.phase !== 'fighting' || w.left > SHOW_AT || !rules().waves || inMenu()) return
    camera.getWorldDirection(_fwd)
    for (const t of targets) {
      const dist = Math.round(t.position.distanceTo(playerPosition))
      _p.copy(t.position).sub(camera.position)
      const behind = _p.dot(_fwd) < 0
      // aim over the head
      _p.copy(t.position).setY(t.position.y + 1.4).project(camera)
      let { x, y } = _p
      // behind the camera the projection is mirrored
      if (behind) {
        x = -x
        y = -y
      }
      if (!behind && Math.abs(x) < EDGE_X && Math.abs(y) < EDGE_Y) {
        // in view: a small arrow pointing down at them, unless they're close by
        if (dist > NEAR) markers.push({ x: ((x + 1) / 2) * size.width, y: ((1 - y) / 2) * size.height, angle: Math.PI / 2, dist })
        if (markers.length >= SHOW_AT) break
        continue
      }
      // push onto the edge of the screen, keeping the direction
      const k = 1 / Math.max(Math.abs(x) / EDGE_X, Math.abs(y) / EDGE_Y, 1e-6)
      x *= k
      y *= k
      markers.push({
        x: ((x + 1) / 2) * size.width,
        y: ((1 - y) / 2) * size.height,
        angle: Math.atan2(-y, x),
        dist,
      })
      if (markers.length >= SHOW_AT) break
    }
    // Enemies in the same direction share an edge spot: spread them so each distance can be read
    for (let i = 1; i < markers.length; i++)
      for (let j = 0; j < i; j++) {
        const a = markers[i]
        const b = markers[j]
        if (Math.abs(a.x - b.x) < 40 && Math.abs(a.y - b.y) < 40) a.y = b.y + (b.y > size.height / 2 ? -40 : 40)
      }
  })
  return null
}

/** Over the page: an arrow for each enemy the tracker found */
export function EnemyArrows() {
  const els = useRef<(HTMLDivElement | null)[]>([])
  useEffect(() => {
    let raf = 0
    const draw = () => {
      // the world (and the tracker with it) stops while a menu is open: hide what it last saw
      const hidden = inMenu()
      for (let i = 0; i < SHOW_AT; i++) {
        const el = els.current[i]
        if (!el) continue
        const m = hidden ? undefined : markers[i]
        el.style.display = m ? 'flex' : 'none'
        if (!m) continue
        el.style.transform = `translate(${m.x}px, ${m.y}px) translate(-50%, -50%)`
        ;(el.firstChild as HTMLElement).style.transform = `rotate(${m.angle}rad)`
        ;(el.lastChild as HTMLElement).textContent = `${m.dist} m`
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <>
      {Array.from({ length: SHOW_AT }, (_, i) => (
        <div key={i} ref={(el) => void (els.current[i] = el)} className="enemy-arrow" style={{ display: 'none' }}>
          <span className="enemy-arrow-head" />
          <span className="enemy-arrow-dist" />
        </div>
      ))}
    </>
  )
}
