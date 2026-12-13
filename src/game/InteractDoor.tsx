import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { playerPosition } from './Player'

// A door the player opens and closes with E when standing next to it. Reusable anywhere:
// give it the centre of the doorway at floor level and the direction it faces.
type Props = {
  position: [number, number, number] // centre of the doorway, at floor level
  yaw: number // rotation about y; the leaf swings toward local +z
  width?: number
  height?: number
  color?: string
  frameColor?: string
  reach?: number // how close the player must be (m)
  glass?: boolean // frosted glass leaf
  double?: boolean // two leaves meeting in the middle
  sunburst?: boolean // wooden leaves with rays fanning out from the meeting edge (espace amphi)
  onOpen?: () => void // called when the player opens it (e.g. leave the map)
}

const _local = new THREE.Vector3()

export function InteractDoor({ position, yaw, width = 1.1, height = 2.25, color = '#6e1f22', frameColor = '#5a1a1c', reach = 2.2, glass = false, double = false, sunburst = false, onOpen }: Props) {
  const onOpenRef = useRef(onOpen)
  onOpenRef.current = onOpen
  const [open, setOpen] = useState(false)
  const [near, setNear] = useState(false)
  const nearRef = useRef(false)
  const hinge = useRef<THREE.Group>(null)
  const hinge2 = useRef<THREE.Group>(null)
  const root = useRef<THREE.Group>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyE' || e.repeat || !nearRef.current) return
      setOpen((o) => {
        if (!o) onOpenRef.current?.()
        return !o
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useFrame((_, dt) => {
    if (!root.current || !hinge.current) return
    _local.copy(playerPosition)
    root.current.worldToLocal(_local)
    const isNear = Math.abs(_local.x) < width / 2 + 0.6 && Math.abs(_local.z) < reach && _local.y > -1 && _local.y < 3
    if (isNear !== nearRef.current) {
      nearRef.current = isNear
      setNear(isNear)
    }
    const target = open ? -Math.PI * 0.55 : 0
    hinge.current.rotation.y = THREE.MathUtils.damp(hinge.current.rotation.y, target, 8, dt)
    if (hinge2.current) hinge2.current.rotation.y = -hinge.current.rotation.y
  })

  const t = 0.06 // frame size
  return (
    <group ref={root} position={position} rotation-y={yaw}>
      {/* Frame */}
      <mesh position={[-width / 2 - t / 2, height / 2, 0]}>
        <boxGeometry args={[t, height + t, 0.2]} />
        <meshStandardMaterial color={frameColor} roughness={0.6} />
      </mesh>
      <mesh position={[width / 2 + t / 2, height / 2, 0]}>
        <boxGeometry args={[t, height + t, 0.2]} />
        <meshStandardMaterial color={frameColor} roughness={0.6} />
      </mesh>
      <mesh position={[0, height + t / 2, 0]}>
        <boxGeometry args={[width + t * 2, t, 0.2]} />
        <meshStandardMaterial color={frameColor} roughness={0.6} />
      </mesh>
      {/* Leaf on a hinge at the left jamb (and a mirrored one at the right jamb for a double door) */}
      <group ref={hinge} position={[-width / 2, 0, 0]}>
        <Leaf w={double ? width / 2 : width} height={height} glass={glass} color={color} dir={1} sunburst={sunburst} />
      </group>
      {double && (
        <group ref={hinge2} position={[width / 2, 0, 0]}>
          <Leaf w={width / 2} height={height} glass={glass} color={color} dir={-1} sunburst={sunburst} />
        </group>
      )}
      {!open && (
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider args={[width / 2, height / 2, 0.06]} position={[0, height / 2, 0]} friction={0} />
        </RigidBody>
      )}
      {near && (
        <Html position={[0, height + 0.35, 0]} center zIndexRange={[10, 0]}>
          <div style={{ padding: '4px 10px', borderRadius: 6, background: 'rgba(0,0,0,0.65)', color: '#fff', font: '600 14px system-ui', whiteSpace: 'nowrap' }}>
            <b style={{ padding: '0 6px', marginRight: 6, borderRadius: 4, background: '#fff', color: '#000' }}>E</b>
            {open ? 'Fermer' : 'Ouvrir'}
          </div>
        </Html>
      )}
    </group>
  )
}

/** One door leaf hanging from its hinge at x = 0, extending toward dir (+1 right, -1 left) */
function Leaf({ w, height, glass, color, dir, sunburst }: { w: number; height: number; glass: boolean; color: string; dir: number; sunburst: boolean }) {
  return (
    <>
      <mesh position={[(dir * w) / 2, height / 2, 0]}>
        <boxGeometry args={[w - 0.02, height - 0.02, 0.05]} />
        {glass ? (
          <meshStandardMaterial color="#e4eef2" roughness={0.35} emissive="#eef6fa" emissiveIntensity={0.55} />
        ) : sunburst ? (
          <meshStandardMaterial map={sunburstTexture(color, dir)} roughness={0.55} />
        ) : (
          <meshStandardMaterial color={color} roughness={0.55} />
        )}
      </mesh>
      {[1, -1].map((side) => (
        <mesh key={side} position={[dir * (w - 0.12), 1.02, side * 0.05]}>
          <boxGeometry args={[0.12, 0.025, 0.03]} />
          <meshStandardMaterial color="#c9ccd0" metalness={0.8} roughness={0.3} />
        </mesh>
      ))}
    </>
  )
}

/** Maroon wood with grooves fanning out from the leaf's free edge, like the espace amphi doors (cached) */
const sunbursts = new Map<string, THREE.Texture>()
function sunburstTexture(color: string, dir: number) {
  const key = `${color}${dir}`
  const cached = sunbursts.get(key)
  if (cached) return cached
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 256
  const g = c.getContext('2d')!
  g.fillStyle = color
  g.fillRect(0, 0, 128, 256)
  g.strokeStyle = 'rgba(0,0,0,0.35)'
  g.lineWidth = 3
  // panel border
  g.strokeRect(10, 12, 108, 232)
  // rays from the free edge (where two leaves meet), a little above the middle
  const ox = dir > 0 ? 118 : 10
  const oy = 128
  for (let i = 0; i <= 6; i++) {
    const a = -Math.PI / 2 + (i / 6) * (Math.PI / 2) * (dir > 0 ? -1 : 1)
    g.beginPath()
    g.moveTo(ox, oy)
    g.lineTo(ox + Math.cos(a) * 240, oy + Math.sin(a) * 240)
    g.stroke()
  }
  g.beginPath()
  g.arc(ox, oy, 22, dir > 0 ? Math.PI : -Math.PI / 2, dir > 0 ? Math.PI * 1.5 : 0)
  g.stroke()
  // lower panel
  g.strokeRect(22, 150, 84, 82)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  sunbursts.set(key, t)
  return t
}
