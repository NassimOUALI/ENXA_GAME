import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { playerPosition } from './Player'
import { ride } from './riding'
import { useUi } from './ui'
import '../ui/panels.css'

// A spot the player uses with E (a counter, a locker...): shows "E · label" when close enough.
type Props = {
  position: [number, number, number]
  label: string
  onUse: () => void
  reach?: number // m
  height?: number // where the prompt floats, above position
  disabled?: boolean
}

const _p = new THREE.Vector3()

export function Interact({ position, label, onUse, reach = 1.8, height = 2, disabled = false }: Props) {
  const [near, setNear] = useState(false)
  const panel = useUi((s) => s.panel)
  const nearRef = useRef(false)
  const onUseRef = useRef(onUse)
  onUseRef.current = onUse

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyE' || e.repeat || !nearRef.current || useUi.getState().panel) return
      onUseRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useFrame(() => {
    _p.set(...position)
    const d = _p.distanceTo(playerPosition)
    const isNear = !disabled && !ride.v && d < reach + 0.9 && Math.abs(playerPosition.y - position[1] - 0.9) < 1.6
    if (isNear !== nearRef.current) {
      nearRef.current = isNear
      setNear(isNear)
    }
  })

  if (!near || panel) return null
  return (
    <Html position={[position[0], position[1] + height, position[2]]} center zIndexRange={[10, 0]}>
      <PromptBubble label={label} />
    </Html>
  )
}

/** The "E · label" bubble over something usable */
export function PromptBubble({ label }: { label: string }) {
  return (
    <div className="glass" style={{ display: 'flex', alignItems: 'center', padding: '6px 14px 6px 6px', borderRadius: 999, font: '600 14px var(--font)', whiteSpace: 'nowrap', boxShadow: '0 6px 20px rgba(0,0,0,0.3)' }}>
      <b style={{ display: 'grid', placeItems: 'center', width: 24, height: 24, marginRight: 8, borderRadius: '50%', background: 'var(--label)', color: '#000', fontSize: 13 }}>E</b>
      {label}
    </div>
  )
}
