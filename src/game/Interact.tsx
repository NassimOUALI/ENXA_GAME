import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { playerPosition } from './Player'
import { useUi } from './ui'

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
    const isNear = !disabled && d < reach + 0.9 && Math.abs(playerPosition.y - position[1] - 0.9) < 1.6
    if (isNear !== nearRef.current) {
      nearRef.current = isNear
      setNear(isNear)
    }
  })

  if (!near || panel) return null
  return (
    <Html position={[position[0], position[1] + height, position[2]]} center zIndexRange={[10, 0]}>
      <div style={{ padding: '4px 10px', borderRadius: 6, background: 'rgba(0,0,0,0.65)', color: '#fff', font: '600 14px system-ui', whiteSpace: 'nowrap' }}>
        <b style={{ padding: '0 6px', marginRight: 6, borderRadius: 4, background: '#fff', color: '#000' }}>E</b>
        {label}
      </div>
    </Html>
  )
}
