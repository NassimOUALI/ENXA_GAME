import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'

// Prayer room in a 40 ft shipping container, behind the F-K link between the link's stairs and K.
// It stands north-south; two doors on its west side face F: one at the road end, one at the link end.
const BOX = { x1: 347, x2: 356, y1: 112, y2: 156 } // map pixels
const HEIGHT = 2.6
const DOORS_PY = [118, 150] // along the west side
const DOOR = { w: 0.95, h: 2.05 }

function ribTexture() {
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 8
  const g = c.getContext('2d')!
  // One rib: light face, dark groove (the container's corrugated steel)
  const grad = g.createLinearGradient(0, 0, 64, 0)
  grad.addColorStop(0, '#5f9468')
  grad.addColorStop(0.45, '#6fa678')
  grad.addColorStop(0.55, '#3f6e48')
  grad.addColorStop(1, '#5f9468')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 8)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = THREE.RepeatWrapping
  return t
}

function plateTexture() {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 64
  const g = c.getContext('2d')!
  g.fillStyle = '#f4f1e8'
  g.fillRect(0, 0, 256, 64)
  g.strokeStyle = '#2d6a3e'
  g.lineWidth = 6
  g.strokeRect(3, 3, 250, 58)
  g.fillStyle = '#1f4d2c'
  g.font = 'bold 30px Arial, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('Salle de prière', 128, 34)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export function PrayerContainer() {
  const { mats, plate, size, centre } = useMemo(() => {
    const [x1, z1] = mapPixelToWorld(BOX.x1, BOX.y1)
    const [x2, z2] = mapPixelToWorld(BOX.x2, BOX.y2)
    const size: [number, number] = [x2 - x1, z2 - z1] // x = width (E-W), z = length (N-S)
    const ribsLong = ribTexture()
    ribsLong.repeat.set(size[1] / 0.3, 1)
    const ribsShort = ribTexture()
    ribsShort.repeat.set(size[0] / 0.3, 1)
    const side = new THREE.MeshStandardMaterial({ map: ribsLong, roughness: 0.55, metalness: 0.35 })
    const end = new THREE.MeshStandardMaterial({ map: ribsShort, roughness: 0.55, metalness: 0.35 })
    const roof = new THREE.MeshStandardMaterial({ color: '#4f8258', roughness: 0.6, metalness: 0.3 })
    // Box faces: +x, -x, +y, -y, +z, -z
    return {
      mats: [side, side, roof, roof, end, end],
      plate: plateTexture(),
      size,
      centre: [(x1 + x2) / 2, (z1 + z2) / 2] as [number, number],
    }
  }, [])
  const y = CURB_HEIGHT
  const doors = DOORS_PY.map((py) => mapPixelToWorld(BOX.x1, py)[1])
  const westX = centre[0] - size[0] / 2
  return (
    <group>
      {/* Body on four corner castings */}
      <mesh position={[centre[0], y + 0.12 + HEIGHT / 2, centre[1]]} material={mats} castShadow receiveShadow>
        <boxGeometry args={[size[0], HEIGHT, size[1]]} />
      </mesh>
      {[-1, 1].map((sx) =>
        [-1, 1].map((sz) => (
          <mesh key={`${sx}${sz}`} position={[centre[0] + sx * (size[0] / 2 - 0.1), y + 0.06, centre[1] + sz * (size[1] / 2 - 0.1)]}>
            <boxGeometry args={[0.22, 0.12, 0.22]} />
            <meshStandardMaterial color="#2c2f2c" />
          </mesh>
        )),
      )}
      {/* Two doors on the west side (facing F), each with a step and a plate */}
      {doors.map((z, i) => (
        <group key={i} position={[westX, y, z]} rotation-y={-Math.PI / 2}>
          <mesh position={[0, 0.12 + DOOR.h / 2 + 0.05, 0.015]}>
            <boxGeometry args={[DOOR.w + 0.12, DOOR.h + 0.1, 0.03]} />
            <meshStandardMaterial color="#e9e7e1" roughness={0.5} />
          </mesh>
          <mesh position={[0, 0.12 + DOOR.h / 2 + 0.05, 0.035]}>
            <boxGeometry args={[DOOR.w, DOOR.h, 0.03]} />
            <meshStandardMaterial color="#c9c6bd" roughness={0.45} metalness={0.3} />
          </mesh>
          <mesh position={[DOOR.w / 2 - 0.12, 1.15, 0.065]}>
            <boxGeometry args={[0.03, 0.14, 0.04]} />
            <meshStandardMaterial color="#555" metalness={0.8} roughness={0.3} />
          </mesh>
          <mesh position={[DOOR.w / 2 + 0.42, 1.75, 0.02]}>
            <planeGeometry args={[0.55, 0.14]} />
            <meshStandardMaterial map={plate} roughness={0.6} />
          </mesh>
          {/* Concrete step */}
          <mesh position={[0, 0.07, 0.3]} receiveShadow>
            <boxGeometry args={[1.3, 0.14, 0.55]} />
            <meshStandardMaterial color="#b9b4aa" roughness={0.9} />
          </mesh>
        </group>
      ))}
      {/* Shoe rack by the link-end door */}
      <group position={[westX - 0.35, y, doors[1] + 1.1]}>
        {[0.12, 0.38].map((h) => (
          <mesh key={h} position={[0, h, 0]}>
            <boxGeometry args={[0.35, 0.03, 0.9]} />
            <meshStandardMaterial color="#6b4a2e" roughness={0.7} />
          </mesh>
        ))}
        {[-0.4, 0.4].map((dz) => (
          <mesh key={dz} position={[0, 0.25, dz]}>
            <boxGeometry args={[0.33, 0.5, 0.03]} />
            <meshStandardMaterial color="#6b4a2e" roughness={0.7} />
          </mesh>
        ))}
        {[-0.25, 0, 0.25].map((dz, i) => (
          <mesh key={dz} position={[0, 0.17 + (i % 2) * 0.26, dz]}>
            <boxGeometry args={[0.26, 0.08, 0.1]} />
            <meshStandardMaterial color={['#222', '#7a5230', '#e8e8e8'][i]} roughness={0.8} />
          </mesh>
        ))}
      </group>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[size[0] / 2, HEIGHT / 2 + 0.06, size[1] / 2]} position={[centre[0], y + HEIGHT / 2 + 0.06, centre[1]]} />
      </RigidBody>
    </group>
  )
}
