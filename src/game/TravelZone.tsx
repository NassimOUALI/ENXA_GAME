import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { playerPosition } from './Player'
import { useTravel, type Destination } from './travel'

// ---------------------------------------------------------------------------------------------
// Travel zone: a visible marker on the ground; walking into it travels to another map.
// Place one by choosing where it stands and where it leads:
//   <TravelZone position={[x, y, z]} to={{ map: 'library', title: 'Médiathèque', position: [...], yaw }} />
// ENSA look: red glowing ring and light column, a floating white-and-red diamond, the destination name.
// ---------------------------------------------------------------------------------------------
const RADIUS = 1.1
const RED = '#e0262f'
const _labelPos = new THREE.Vector3()

function gradientTexture(stops: [number, string][], vertical: boolean) {
  const c = document.createElement('canvas')
  c.width = vertical ? 4 : 128
  c.height = vertical ? 128 : 4
  const ctx = c.getContext('2d')!
  const g = vertical ? ctx.createLinearGradient(0, 128, 0, 0) : ctx.createLinearGradient(0, 0, 128, 0)
  for (const [at, color] of stops) g.addColorStop(at, color)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, c.width, c.height)
  return new THREE.CanvasTexture(c)
}

function labelTexture(text: string) {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 128
  const ctx = c.getContext('2d')!
  ctx.fillStyle = 'rgba(20,22,26,0.82)'
  ctx.beginPath()
  ctx.roundRect(16, 24, 480, 80, 14)
  ctx.fill()
  ctx.fillStyle = RED
  ctx.fillRect(16, 24, 10, 80)
  ctx.fillStyle = '#ffffff'
  ctx.font = 'bold 44px "Segoe UI", Arial, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text.toUpperCase(), 262, 66)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export function TravelZone({ position, to, radius = RADIUS }: { position: [number, number, number]; to: Destination; radius?: number }) {
  const emblem = useRef<THREE.Group>(null)
  const label = useRef<THREE.Sprite>(null)
  const ring = useRef<THREE.Mesh>(null)
  // Only fire after the player has been outside the zone once (never on arrival, never twice)
  const armed = useRef(false)

  const assets = useMemo(() => {
    const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }
    return {
      beam: new THREE.MeshBasicMaterial({
        color: RED,
        alphaMap: gradientTexture([[0, '#ffffff'], [0.35, '#777777'], [1, '#000000']], true),
        opacity: 0.85,
        ...additive,
      }),
      disc: new THREE.MeshBasicMaterial({ color: RED, opacity: 0.35, ...additive }),
      ring: new THREE.MeshBasicMaterial({ color: '#ff5a5f', opacity: 0.95, ...additive }),
      white: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.6 }),
      red: new THREE.MeshStandardMaterial({ color: RED, emissive: RED, emissiveIntensity: 0.6 }),
      label: new THREE.SpriteMaterial({ map: labelTexture(to.title), depthWrite: false }),
    }
  }, [to.title])

  useFrame(({ clock, camera }) => {
    const t = clock.elapsedTime
    if (emblem.current) {
      emblem.current.rotation.y = t * 1.6
      emblem.current.position.y = 1.6 + Math.sin(t * 2.2) * 0.12
    }
    if (ring.current) ring.current.scale.setScalar(1 + Math.sin(t * 3) * 0.04)
    // Hide the name tag when the camera is right on top of it (e.g. just after arriving next to a marker)
    if (label.current) label.current.visible = camera.position.distanceTo(_labelPos.set(position[0], position[1] + 2.45, position[2])) > 4

    const dx = playerPosition.x - position[0]
    const dz = playerPosition.z - position[2]
    const inside = dx * dx + dz * dz < radius * radius && Math.abs(playerPosition.y - position[1]) < 2
    if (!inside) armed.current = true
    else if (armed.current && useTravel.getState().phase === 'idle') {
      armed.current = false
      useTravel.getState().travel(to)
    }
  })

  return (
    <group position={position}>
      {/* Ground: soft disc + pulsing ring */}
      <mesh rotation-x={-Math.PI / 2} position-y={0.03} material={assets.disc}>
        <circleGeometry args={[radius, 40]} />
      </mesh>
      <mesh ref={ring} rotation-x={-Math.PI / 2} position-y={0.04} material={assets.ring}>
        <ringGeometry args={[radius - 0.12, radius, 48]} />
      </mesh>
      {/* Light column fading upward */}
      <mesh position-y={1.1} material={assets.beam}>
        <cylinderGeometry args={[radius, radius, 2.2, 40, 1, true]} />
      </mesh>
      {/* Floating diamond: white top, red bottom */}
      <group ref={emblem}>
        <mesh position-y={0.17} material={assets.white}>
          <coneGeometry args={[0.22, 0.34, 4]} />
        </mesh>
        <mesh position-y={-0.17} rotation-x={Math.PI} material={assets.red}>
          <coneGeometry args={[0.22, 0.34, 4]} />
        </mesh>
      </group>
      <sprite ref={label} position-y={2.45} scale={[2.2, 0.55, 1]} material={assets.label} />
    </group>
  )
}
