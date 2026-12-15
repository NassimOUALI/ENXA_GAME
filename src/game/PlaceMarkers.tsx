import { useFrame } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { CAFETERIA_SHOP } from './Cafeteria'
import { IMPRIMERIE_SHOP } from './Imprimerie'
import { useMenu } from './menu'
import { rules } from './net'
import { inMenu } from './pause'
import { playerPosition } from './Player'
import { useTravel } from './travel'

// Where to spend DH: a marker for each shop on the campus, over the spot when it's in view, at the
// edge of the screen when it isn't, with how far it is. Hidden inside buildings, in menus, and
// once the student is standing at the counter. Same split as EnemyArrows: the tracker (in the 3D
// scene) works out where they are on screen, the markers (over the page) draw them.

const PLACES = [
  { icon: '🍞', name: 'Cafétéria', at: new THREE.Vector3(...CAFETERIA_SHOP) },
  { icon: '🖨️', name: 'Imprimerie', at: new THREE.Vector3(...IMPRIMERIE_SHOP) },
]
const EDGE_X = 0.92
const EDGE_Y = 0.78
/** m: close enough to see the counter, no marker */
const HIDE_UNDER = 7

type Marker = { x: number; y: number; dist: number; edge: boolean } | null
const markers: Marker[] = PLACES.map(() => null)

const _p = new THREE.Vector3()
const _fwd = new THREE.Vector3()

/** In the Canvas: where the shops are on screen */
export function PlaceTracker() {
  useFrame(({ camera, size }) => {
    const off = useTravel.getState().map !== 'campus' || inMenu() || useMenu.getState().open
    camera.getWorldDirection(_fwd)
    PLACES.forEach((pl, i) => {
      const dist = Math.round(pl.at.distanceTo(playerPosition))
      if (off || dist < HIDE_UNDER) {
        markers[i] = null
        return
      }
      const behind = _p.copy(pl.at).sub(camera.position).dot(_fwd) < 0
      _p.copy(pl.at).setY(pl.at.y + 3).project(camera)
      let { x, y } = _p
      if (behind) {
        x = -x
        y = -y
      }
      const edge = behind || Math.abs(x) > EDGE_X || Math.abs(y) > EDGE_Y
      if (edge) {
        const k = 1 / Math.max(Math.abs(x) / EDGE_X, Math.abs(y) / EDGE_Y, 1e-6)
        x *= k
        y *= k
      }
      markers[i] = { x: ((x + 1) / 2) * size.width, y: ((1 - y) / 2) * size.height, dist, edge }
    })
    // Both at the same edge spot: one above the other
    const [a, b] = markers
    if (a && b && Math.abs(a.x - b.x) < 120 && Math.abs(a.y - b.y) < 34) b.y = a.y + (a.y > size.height / 2 ? -34 : 34)
  })
  return null
}

/** Over the page: a pill per shop */
export function PlaceMarkers() {
  const els = useRef<(HTMLDivElement | null)[]>([])
  useEffect(() => {
    let raf = 0
    const draw = () => {
      // the tracker stops with the world while a menu is open: hide what it last saw
      const hidden = inMenu() || useMenu.getState().open || !rules().shops
      PLACES.forEach((_, i) => {
        const el = els.current[i]
        const m = hidden ? null : markers[i]
        if (!el) return
        el.style.display = m ? 'flex' : 'none'
        if (!m) return
        el.style.transform = `translate(${m.x}px, ${m.y}px) translate(-50%, -50%)`
        el.classList.toggle('edge', m.edge)
        ;(el.lastChild as HTMLElement).textContent = `${m.dist} m`
      })
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <>
      {PLACES.map((pl, i) => (
        <div key={pl.name} ref={(el) => void (els.current[i] = el)} className="place-marker" style={{ display: 'none' }}>
          <span>{pl.icon}</span>
          <b>{pl.name}</b>
          <span className="place-dist" />
        </div>
      ))}
    </>
  )
}
