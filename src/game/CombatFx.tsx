import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { popups } from './fx'
import '../ui/panels.css'

const LIFE = 0.85 // s a number stays on screen
const _p = new THREE.Vector3()

/** Draws the floating damage numbers as plain DOM elements over the canvas (no React updates). */
export function CombatFx() {
  const { camera, size } = useThree()
  const layer = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const div = document.createElement('div')
    div.className = 'dmg-layer'
    document.body.appendChild(div)
    layer.current = div
    return () => {
      div.remove()
      popups.length = 0
    }
  }, [])

  useFrame(() => {
    const root = layer.current
    if (!root) return
    const now = performance.now() / 1000
    for (let i = popups.length - 1; i >= 0; i--) {
      const p = popups[i]
      const age = now - p.at
      if (age > LIFE) {
        p.el?.remove()
        popups.splice(i, 1)
        continue
      }
      if (!p.el) {
        p.el = document.createElement('div')
        p.el.className = `dmg dmg-${p.kind}`
        p.el.textContent = p.text
        root.appendChild(p.el)
      }
      // Rises and drifts sideways, pops in big then settles, fades at the end
      _p.copy(p.pos)
      _p.y += 0.3 + age * 1.1
      _p.x += p.drift * age
      _p.project(camera)
      const behind = _p.z > 1
      const x = (_p.x * 0.5 + 0.5) * size.width
      const y = (-_p.y * 0.5 + 0.5) * size.height
      const pop = age < 0.08 ? 1.6 - age * 7.5 : 1
      p.el.style.opacity = behind ? '0' : String(Math.min(1, (LIFE - age) / 0.25))
      p.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${pop})`
    }
  })

  return null
}
