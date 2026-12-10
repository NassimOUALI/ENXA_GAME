import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'

// The one hand-placed car on the path to the main gate: a dusty Volkswagen Polo-style hatchback
// with a black roof spoiler and "ghslouni" written with a finger in the dust of the rear window.
// Local frame: front at +x, up +y, metres.

const PLACE = { pixel: [512, 892] as [number, number], rotation: Math.PI / 2 } // facing the gate
const PAINT = '#8f9396' // grey
const WIDTH = 1.70

const BODY: [number, number][] = [[-1.99, 0.28], [1.95, 0.28], [1.99, 0.45], [1.95, 0.7], [1.05, 0.88], [-1.92, 0.94], [-1.99, 0.62]]
const CABIN: [number, number][] = [[1.0, 0.88], [0.15, 1.4], [-1.55, 1.42], [-1.92, 0.94]]
const WHEELS: [number, number][] = [[1.17, 0.31], [-1.3, 0.31]] // [x, radius]: Polo overhangs, 2.47 m wheelbase

function extrude(points: [number, number][], depth: number) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 2,
  })
  g.translate(0, 0, -depth / 2)
  return g
}

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return [c, c.getContext('2d')!] as const
}

/** Grey paint under a dull film of dust: blotches and speckles of pale sand. */
function dustyPaint() {
  const [c, g] = canvas(512, 512)
  g.fillStyle = PAINT
  g.fillRect(0, 0, 512, 512)
  let seed = 7
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(200,190,168,${0.03 + r() * 0.06})`
    g.beginPath()
    g.arc(r() * 512, r() * 512, 4 + r() * 40, 0, Math.PI * 2)
    g.fill()
  }
  for (let i = 0; i < 6000; i++) {
    g.fillStyle = `rgba(210,200,180,${0.1 + r() * 0.2})`
    g.fillRect(r() * 512, r() * 512, 1.5, 1.5)
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(0.6, 0.6)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** The dust on the rear window, with the word wiped out of it by a finger. */
function rearDust() {
  const [c, g] = canvas(1024, 512)
  let seed = 11
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  g.fillStyle = 'rgba(176,168,150,0.82)'
  g.fillRect(0, 0, 1024, 512)
  for (let i = 0; i < 700; i++) {
    g.fillStyle = `rgba(${160 + r() * 40},${152 + r() * 38},${135 + r() * 35},${0.08 + r() * 0.15})`
    g.beginPath()
    g.arc(r() * 1024, r() * 512, 6 + r() * 50, 0, Math.PI * 2)
    g.fill()
  }
  // Finger strokes: erase the dust along the letters, a little uneven like a fingertip
  g.globalCompositeOperation = 'destination-out'
  g.font = "italic 600 92px 'Segoe Print', 'Comic Sans MS', cursive"
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.lineJoin = 'round'
  g.lineCap = 'round'
  for (let i = 0; i < 3; i++) {
    g.strokeStyle = `rgba(0,0,0,${0.55 + i * 0.15})`
    g.lineWidth = 9 - i * 2
    g.save()
    g.translate(560 + (r() - 0.5) * 4, 300 + (r() - 0.5) * 4)
    g.rotate(-0.06)
    g.strokeText('ghslouni', 0, 0)
    g.restore()
  }
  g.globalCompositeOperation = 'source-over'
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

export function Polo() {
  const [x, z] = mapPixelToWorld(...PLACE.pixel)
  const parts = useMemo(() => {
    const body = extrude(BODY, WIDTH - 0.08)
    const glass = extrude(CABIN, WIDTH * 0.86 - 0.08)
    // Rear window: the cabin edge from the bottom of the hatch up to the roof
    const [bx, by] = CABIN[3]
    const [tx, ty] = CABIN[2]
    const slant = Math.hypot(tx - bx, ty - by)
    const tilt = -Math.atan2(tx - bx, ty - by) // lean of the glass: top tipped forward over the cabin
    const n: [number, number] = [-(ty - by) / slant, (tx - bx) / slant] // outward normal (back and up)
    const rear = {
      position: [(bx + tx) / 2 + n[0] * 0.065, (by + ty) / 2 + n[1] * 0.065, 0] as [number, number, number],
      tilt,
      size: [WIDTH * 0.8, slant * 0.92] as [number, number],
    }
    return { body, glass, rear, paint: dustyPaint(), dust: rearDust() }
  }, [])

  const halfTrack = WIDTH / 2 - 0.13
  return (
    <group position={[x, CURB_HEIGHT, z]} rotation-y={PLACE.rotation}>
      <mesh geometry={parts.body} castShadow receiveShadow>
        <meshStandardMaterial map={parts.paint} roughness={0.8} metalness={0.05} />
      </mesh>
      {/* Roof panel */}
      <mesh position={[-0.7, 1.42, 0]} castShadow>
        <boxGeometry args={[1.75, 0.06, WIDTH * 0.88]} />
        <meshStandardMaterial map={parts.paint} roughness={0.8} metalness={0.05} />
      </mesh>
      <mesh geometry={parts.glass} castShadow>
        <meshStandardMaterial color="#3b3f3e" roughness={0.55} metalness={0.3} />
      </mesh>

      {/* Black roof spoiler over the rear window */}
      <group position={[-1.62, 1.44, 0]} rotation-z={-0.18}>
        <mesh castShadow>
          <boxGeometry args={[0.3, 0.05, WIDTH * 0.84]} />
          <meshStandardMaterial color="#111" roughness={0.45} metalness={0.2} />
        </mesh>
        {[-1, 1].map((s) => (
          <mesh key={s} position={[0.02, -0.03, s * WIDTH * 0.41]}>
            <boxGeometry args={[0.32, 0.09, 0.04]} />
            <meshStandardMaterial color="#111" roughness={0.45} />
          </mesh>
        ))}
      </group>

      {/* Dust on the rear window with the finger-written word */}
      <group position={parts.rear.position} rotation-z={parts.rear.tilt}>
        <mesh rotation-y={-Math.PI / 2}>
          <planeGeometry args={parts.rear.size} />
          <meshStandardMaterial map={parts.dust} transparent roughness={1} depthWrite={false} />
        </mesh>
      </group>

      {/* Lights */}
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[1.97, 0.66, s * 0.6]}>
            <boxGeometry args={[0.06, 0.1, 0.32]} />
            <meshStandardMaterial color="#e9e6dc" roughness={0.3} />
          </mesh>
          <mesh position={[-1.99, 0.78, s * 0.66]}>
            <boxGeometry args={[0.05, 0.14, 0.26]} />
            <meshStandardMaterial color="#8a1414" emissive="#5a0808" roughness={0.4} />
          </mesh>
        </group>
      ))}
      {/* Dark grille and plate */}
      <mesh position={[1.995, 0.5, 0]}>
        <boxGeometry args={[0.04, 0.16, 0.7]} />
        <meshStandardMaterial color="#1a1a1a" roughness={0.7} />
      </mesh>

      {/* Wheels with silver hubs */}
      {WHEELS.flatMap(([wx, wr]) =>
        [-1, 1].map((s) => (
          <group key={`${wx}${s}`} position={[wx, wr, s * halfTrack]} rotation-x={Math.PI / 2}>
            <mesh castShadow>
              <cylinderGeometry args={[wr, wr, 0.21, 18]} />
              <meshStandardMaterial color="#161616" roughness={0.9} />
            </mesh>
            <mesh position={[0, s * 0.106, 0]}>
              <cylinderGeometry args={[wr * 0.6, wr * 0.6, 0.01, 14]} />
              <meshStandardMaterial color="#9a9890" roughness={0.6} metalness={0.5} />
            </mesh>
          </group>
        )),
      )}

      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[2.0, 0.72, WIDTH / 2]} position={[0, 0.72, 0]} />
      </RigidBody>
    </group>
  )
}
