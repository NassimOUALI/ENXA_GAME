import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'
import { InteractDoor } from './InteractDoor'

// Prayer room in a 40 ft shipping container, behind the F-K link between the link's stairs and K.
// It stands north-south; two grey doors on its west side face F and open with E: one at the road
// end, one at the link end, with a window opposite each on the east side. Inside, a partition splits
// it in two: the road half, with clear windows, and the girls' half at the link end, whose windows are frosted.
const BOX = { x1: 347, x2: 356, y1: 112, y2: 156 } // map pixels
const HEIGHT = 2.6 // outside, from the corner castings up
const BASE = 0.12 // corner castings: the floor sits this high
const T = 0.06 // wall thickness
const DOORS_PY = [118, 150] // along the west side
const DOOR = { w: 0.95, h: 2.05 }
const WINDOW = { w: 1.1, h: 0.75, y: 1.55 } // in each end wall, y = centre above the floor

function ribTexture(repeat: number) {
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
  t.repeat.set(repeat, 1)
  return t
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** Prayer carpet: rows of arched prayer spaces facing east (the qibla from Agadir) */
function carpetTexture() {
  const t = canvasTexture(256, 128, (g) => {
    g.fillStyle = '#245a43'
    g.fillRect(0, 0, 256, 128)
    for (let row = 0; row < 2; row++) {
      const y0 = row * 64
      g.fillStyle = '#2f7254'
      g.fillRect(4, y0 + 4, 248, 56)
      g.strokeStyle = '#d8b65a'
      g.lineWidth = 3
      // Arch pointing east (+u), like the mihrab on a prayer rug
      g.beginPath()
      g.moveTo(10, y0 + 10)
      g.lineTo(200, y0 + 10)
      g.quadraticCurveTo(246, y0 + 32, 200, y0 + 54)
      g.lineTo(10, y0 + 54)
      g.closePath()
      g.stroke()
      g.fillStyle = '#8c2f39'
      g.fillRect(20, y0 + 26, 160, 12)
    }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

type Wall = { c: [number, number, number]; s: [number, number, number]; outer: 'x+' | 'x-' | 'z+' | 'z-' | null }

export function PrayerContainer() {
  const g = useMemo(() => {
    const [x1, z1] = mapPixelToWorld(BOX.x1, BOX.y1)
    const [x2, z2] = mapPixelToWorld(BOX.x2, BOX.y2)
    const W = x2 - x1 // east-west
    const L = z2 - z1 // north-south
    const cx = (x1 + x2) / 2
    const cz = (z1 + z2) / 2
    const y0 = CURB_HEIGHT + BASE // floor
    const H = HEIGHT - 0.06 // walls, floor to roof
    const doors = DOORS_PY.map((py) => mapPixelToWorld(BOX.x1, py)[1])

    // Walls: thin boxes; the outer face gets the ribbed steel, the inner the white lining
    const walls: Wall[] = []
    const box = (xa: number, xb: number, ya: number, yb: number, za: number, zb: number, outer: Wall['outer']) =>
      walls.push({ c: [(xa + xb) / 2, (ya + yb) / 2, (za + zb) / 2], s: [xb - xa, yb - ya, zb - za], outer })
    // West side, with the two doorways
    let z = z1
    for (const dz of doors) {
      box(x1, x1 + T, y0, y0 + H, z, dz - DOOR.w / 2 - 0.05, 'x-')
      box(x1, x1 + T, y0 + DOOR.h + 0.05, y0 + H, dz - DOOR.w / 2 - 0.05, dz + DOOR.w / 2 + 0.05, 'x-')
      z = dz + DOOR.w / 2 + 0.05
    }
    box(x1, x1 + T, y0, y0 + H, z, z2, 'x-')
    // East side, with a window opposite each door
    const wy0 = y0 + WINDOW.y - WINDOW.h / 2
    const wy1 = y0 + WINDOW.y + WINDOW.h / 2
    z = z1
    for (const dz of doors) {
      box(x2 - T, x2, y0, y0 + H, z, dz - WINDOW.w / 2, 'x+')
      box(x2 - T, x2, y0, wy0, dz - WINDOW.w / 2, dz + WINDOW.w / 2, 'x+')
      box(x2 - T, x2, wy1, y0 + H, dz - WINDOW.w / 2, dz + WINDOW.w / 2, 'x+')
      z = dz + WINDOW.w / 2
    }
    box(x2 - T, x2, y0, y0 + H, z, z2, 'x+')
    // Ends, with a window opening each
    for (const [za, zb, outer] of [[z1, z1 + T, 'z-'], [z2 - T, z2, 'z+']] as const) {
      box(x1, cx - WINDOW.w / 2, y0, y0 + H, za, zb, outer)
      box(cx + WINDOW.w / 2, x2, y0, y0 + H, za, zb, outer)
      box(cx - WINDOW.w / 2, cx + WINDOW.w / 2, y0, wy0, za, zb, outer)
      box(cx - WINDOW.w / 2, cx + WINDOW.w / 2, wy1, y0 + H, za, zb, outer)
    }
    // Partition between the two halves (white both sides)
    box(x1 + T, x2 - T, y0, y0 + H, cz - 0.04, cz + 0.04, null)

    // Materials: a box's faces are +x, -x, +y, -y, +z, -z
    const lining = new THREE.MeshStandardMaterial({ color: '#efece4', roughness: 0.85 })
    const ribsSide = new THREE.MeshStandardMaterial({ map: ribTexture(L / 0.3), roughness: 0.55, metalness: 0.35 })
    const ribsEnd = new THREE.MeshStandardMaterial({ map: ribTexture(W / 0.3), roughness: 0.55, metalness: 0.35 })
    const steel = new THREE.MeshStandardMaterial({ color: '#4f8258', roughness: 0.6, metalness: 0.3 })
    const faceIndex = { 'x+': 0, 'x-': 1, 'z+': 4, 'z-': 5 }
    const matsFor = (outer: Wall['outer']) => {
      const m: THREE.Material[] = [lining, lining, steel, steel, lining, lining]
      if (outer) m[faceIndex[outer]] = outer[0] === 'x' ? ribsSide : ribsEnd
      return m
    }
    const carpet = carpetTexture()
    carpet.repeat.set(1, (L - 2 * T) / 1.3)
    return { x1, x2, z1, z2, W, L, cx, cz, y0, H, doors, walls, matsFor, steel, carpet, lining }
  }, [])

  const plate = useMemo(
    () =>
      canvasTexture(256, 64, (c) => {
        c.fillStyle = '#f4f1e8'
        c.fillRect(0, 0, 256, 64)
        c.strokeStyle = '#2d6a3e'
        c.lineWidth = 6
        c.strokeRect(3, 3, 250, 58)
        c.fillStyle = '#1f4d2c'
        c.font = 'bold 30px Arial, sans-serif'
        c.textAlign = 'center'
        c.textBaseline = 'middle'
        c.fillText('Salle de prière', 128, 34)
      }),
    [],
  )

  const { x1, z1, z2, W, L, cx, cz, y0, H, doors } = g
  return (
    <group>
      {g.walls.map((w, i) => (
        <mesh key={i} position={w.c} material={g.matsFor(w.outer)} castShadow receiveShadow>
          <boxGeometry args={w.s} />
        </mesh>
      ))}
      {/* Roof, floor deck, corner castings */}
      <mesh position={[cx, y0 + H + 0.03, cz]} material={g.steel} castShadow>
        <boxGeometry args={[W, 0.06, L]} />
      </mesh>
      <mesh position={[cx, y0 - BASE / 2, cz]}>
        <boxGeometry args={[W, BASE, L]} />
        <meshStandardMaterial color="#2c2f2c" />
      </mesh>
      <mesh position={[cx, y0 + 0.005, cz]} rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[W - 2 * T, L - 2 * T]} />
        <meshStandardMaterial map={g.carpet} roughness={0.95} />
      </mesh>
      {/* Ceiling light panels, one per half, and a soft lamp in each */}
      {[-1, 1].map((s) => (
        <group key={s} position={[cx, y0 + H - 0.01, cz + (s * L) / 4]}>
          <mesh rotation-x={Math.PI / 2}>
            <planeGeometry args={[0.6, 1.2]} />
            <meshBasicMaterial color="#fffdf2" />
          </mesh>
          <pointLight position-y={-0.4} intensity={4} distance={6} decay={1.5} color="#fff6e6" />
        </group>
      ))}
      {/* Windows: in each end wall and opposite each door; clear in the road half, frosted in the girls' half */}
      {([-1, 1] as const).flatMap((s) => {
        const glass =
          s < 0 ? (
            <meshStandardMaterial color="#9fb8c4" roughness={0.05} metalness={0.2} transparent opacity={0.35} />
          ) : (
            <meshStandardMaterial color="#e6ecef" roughness={0.9} emissive="#dfe7ea" emissiveIntensity={0.25} />
          )
        return [
          <mesh key={`end${s}`} position={[cx, y0 + WINDOW.y, s < 0 ? z1 + T / 2 : z2 - T / 2]}>
            <boxGeometry args={[WINDOW.w, WINDOW.h, 0.02]} />
            {glass}
          </mesh>,
          <mesh key={`side${s}`} position={[g.x2 - T / 2, y0 + WINDOW.y, doors[s < 0 ? 0 : 1]]}>
            <boxGeometry args={[0.02, WINDOW.h, WINDOW.w]} />
            {glass}
          </mesh>,
        ]
      })}
      {/* Low shelf with books against the east wall in each half */}
      {[-1, 1].map((s) => (
        <group key={s} position={[g.x2 - T - 0.2, y0, cz + s * (L / 2 - 1.2)]}>
          <mesh position-y={0.4}>
            <boxGeometry args={[0.35, 0.8, 1.0]} />
            <meshStandardMaterial color="#7a5432" roughness={0.7} />
          </mesh>
          {[-0.36, -0.22, -0.08, 0.06, 0.2, 0.34].map((dz, i) => (
            <mesh key={dz} position={[0, 0.92, dz]}>
              <boxGeometry args={[0.22, 0.24, 0.07]} />
              <meshStandardMaterial color={['#1f5b3a', '#7d1f2a', '#1f5b3a', '#2a3b6b', '#7d1f2a', '#1f5b3a'][i]} roughness={0.7} />
            </mesh>
          ))}
        </group>
      ))}
      {/* Doors (E to open), each with a plate and a step */}
      {doors.map((dz, i) => (
        <group key={i}>
          <InteractDoor position={[x1 + T / 2, y0, dz]} yaw={Math.PI / 2} width={DOOR.w} height={DOOR.h} color="#c9c6bd" frameColor="#e9e7e1" reach={1.8} />
          <mesh position={[x1 - 0.01, y0 + 1.75, dz + DOOR.w / 2 + 0.45]} rotation-y={-Math.PI / 2}>
            <planeGeometry args={[0.55, 0.14]} />
            <meshStandardMaterial map={plate} roughness={0.6} />
          </mesh>
          <mesh position={[x1 - 0.3, CURB_HEIGHT + 0.07, dz]} receiveShadow>
            <boxGeometry args={[0.55, 0.14, 1.3]} />
            <meshStandardMaterial color="#b9b4aa" roughness={0.9} />
          </mesh>
        </group>
      ))}
      {/* Shoe rack by the link-end door */}
      <group position={[x1 - 0.35, CURB_HEIGHT, doors[1] + 1.1]}>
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
        {g.walls.map((w, i) => (
          <CuboidCollider key={i} args={[w.s[0] / 2, w.s[1] / 2, w.s[2] / 2]} position={w.c} />
        ))}
        <CuboidCollider args={[W / 2, BASE / 2, L / 2]} position={[cx, y0 - BASE / 2, cz]} />
        <CuboidCollider args={[W / 2, 0.03, L / 2]} position={[cx, y0 + H + 0.03, cz]} />
        {[-1, 1].map((s) => (
          <CuboidCollider key={s} args={[0.18, 0.5, 0.5]} position={[g.x2 - T - 0.2, y0 + 0.5, cz + s * (L / 2 - 1.2)]} />
        ))}
      </RigidBody>
    </group>
  )
}
