import { useFrame } from '@react-three/fiber'
import { RigidBody } from '@react-three/rapier'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'
import { tileTexture, uvsInMeters } from './textures'

// ---------------------------------------------------------------------------------------------
// Main entrance gate, from the reference photo. Local axes: x = along the wall (east +),
// z = towards the street (front face at z = +2), y = up. Placed at the gap in the south wall.
// ---------------------------------------------------------------------------------------------
export const WALL_LINE_PX = 830 // south boundary wall on ENSA_MAP.png
export const GATE_CENTER_PX = 497

const STEP = 0.12 // height of one step
const BASE = STEP * 3 // gate floor = top of the 3 steps
export const GATE_HALF_WIDTH = 10
const HALF_WIDTH = GATE_HALF_WIDTH
const TOP = 7 // underside of the top beam
const BEAM_TOP = 9.2

const COLORS = { red: '#b3141c', dark: '#34373c' }

type Box = { from: [number, number, number]; to: [number, number, number]; material: 'stone' | 'red' | 'dark' }

// [x, y, z] min/max corners
const GATE_BOXES: Box[] = [
  { from: [-10, BASE, -2], to: [-9.4, TOP, 2], material: 'stone' }, // thin stone edge, far left
  { from: [-9.4, BASE, -2], to: [-3, TOP, 1.9], material: 'red' }, // big red cladding block
  { from: [-3, BASE, -2], to: [-2.6, TOP, 1.7], material: 'dark' }, // passage side, left
  { from: [2.6, BASE, -2], to: [3, TOP, 1.7], material: 'dark' }, // passage side, right
  { from: [-3, TOP - 0.4, -2], to: [3, TOP, 2], material: 'dark' }, // passage ceiling
  { from: [3, BASE, -2], to: [6, TOP, -1.4], material: 'dark' }, // recess behind the fins
  { from: [3.1, BASE, -1.4], to: [3.8, TOP, 1.9], material: 'red' }, // three red fins
  { from: [4.15, BASE, -1.4], to: [4.85, TOP, 1.9], material: 'red' },
  { from: [5.2, BASE, -1.4], to: [5.9, TOP, 1.9], material: 'red' },
  { from: [6, BASE, -2], to: [10, TOP, 1.9], material: 'stone' }, // stone block, right
  { from: [-10, TOP, -2.2], to: [10, BEAM_TOP, 2.2], material: 'stone' }, // top beam with the name
]

function boxGeometry(b: Box) {
  const size = [b.to[0] - b.from[0], b.to[1] - b.from[1], b.to[2] - b.from[2]] as const
  const g = uvsInMeters(new THREE.BoxGeometry(...size))
  g.translate((b.from[0] + b.to[0]) / 2, (b.from[1] + b.to[1]) / 2, (b.from[2] + b.to[2]) / 2)
  return g
}

/** Curved front steps: 3 stacked slabs, each a rectangle + half-ellipse sweeping towards the street. */
function stepGeometry(i: number) {
  const grow = (2 - i) * 0.45
  const rx = 11 + grow
  const rz = 4 + grow
  const shape = new THREE.Shape()
  // Shape Y = -local Z, so after rotating -90° on X the slab lies flat with its top at y = height.
  shape.moveTo(rx, -2)
  for (let a = 0; a <= Math.PI; a += Math.PI / 48) shape.lineTo(rx * Math.cos(a), -(2 + rz * Math.sin(a)))
  shape.lineTo(-rx, 2)
  shape.lineTo(rx, 2)
  const g = new THREE.ExtrudeGeometry(shape, { depth: STEP * (i + 1), bevelEnabled: false })
  g.rotateX(-Math.PI / 2)
  return g
}

function useMaterials() {
  return useMemo(() => {
    const stone = new THREE.MeshStandardMaterial({
      // Travertine slabs 1.2 x 0.6 m
      map: tileTexture({ meters: [2.4, 2.4], tiles: 2, rows: 4, base: '#d8c9aa', grout: '#c3b190', variation: 0.07 }),
      roughness: 0.8,
    })
    const red = new THREE.MeshStandardMaterial({
      // Red cladding panels ~2.1 x 1.65 m
      map: tileTexture({ meters: [4.2, 3.3], tiles: 2, rows: 2, base: COLORS.red, grout: '#6e0b10', variation: 0.03 }),
      roughness: 0.55,
    })
    const dark = new THREE.MeshStandardMaterial({ color: COLORS.dark, roughness: 0.7 })
    return { stone, red, dark }
  }, [])
}

export function Entrance() {
  const [gx, wallZ] = mapPixelToWorld(GATE_CENTER_PX, WALL_LINE_PX)
  const materials = useMaterials()
  const geometries = useMemo(
    () => ({
      gate: GATE_BOXES.map((b) => ({ geometry: boxGeometry(b), material: b.material })),
      steps: [0, 1, 2].map(stepGeometry),
      // Same 3 steps going back down on the courtyard side
      backSteps: [0, 1, 2].map((i) =>
        boxGeometry({ from: [-HALF_WIDTH, 0, -2 - (3 - i) * 0.4], to: [HALF_WIDTH, STEP * (i + 1), -2], material: 'stone' }),
      ),
    }),
    [],
  )

  return (
    <group position={[gx, CURB_HEIGHT, wallZ - 2]}>
      <RigidBody type="fixed" colliders="cuboid">
        {geometries.gate.map((p, i) => (
          <mesh key={i} geometry={p.geometry} material={materials[p.material]} castShadow receiveShadow />
        ))}
        {geometries.backSteps.map((g, i) => (
          <mesh key={i} geometry={g} material={materials.stone} receiveShadow />
        ))}
      </RigidBody>
      <RigidBody type="fixed" colliders="hull">
        {geometries.steps.map((g, i) => (
          <mesh key={i} geometry={g} material={materials.stone} receiveShadow castShadow />
        ))}
      </RigidBody>

      <Lettering />
      <Flag position={[-1.5, BEAM_TOP, 0]} />
    </group>
  )
}

/** "ECOLE NATIONALE DES SCIENCES APPLIQUEES" in black letters on the front of the beam. */
function Lettering() {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 4096
    canvas.height = 256
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#161616'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold 170px Rockwell, "Roboto Slab", Georgia, serif'
    ctx.letterSpacing = '10px'
    const text = 'ECOLE NATIONALE DES SCIENCES APPLIQUEES'
    const scale = Math.min(1, (canvas.width - 80) / ctx.measureText(text).width)
    ctx.setTransform(scale, 0, 0, 1, canvas.width / 2, canvas.height / 2)
    ctx.fillText(text, 0, 0)
    const t = new THREE.CanvasTexture(canvas)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    return t
  }, [])

  return (
    <mesh position={[0, (TOP + BEAM_TOP) / 2, 2.21]}>
      <planeGeometry args={[19, 19 * (256 / 4096)]} />
      <meshStandardMaterial map={texture} transparent alphaTest={0.3} roughness={0.5} />
    </mesh>
  )
}

/** Moroccan flag on a pole, waving. */
function Flag({ position }: { position: [number, number, number] }) {
  const POLE = 4.5
  const W = 2.4
  const H = 1.6
  const mesh = useRef<THREE.Mesh>(null)

  const { geometry, base, texture } = useMemo(() => {
    const geometry = new THREE.PlaneGeometry(W, H, 24, 8)
    geometry.translate(W / 2, 0, 0) // attach the left edge to the pole
    const base = Float32Array.from(geometry.attributes.position.array)

    const canvas = document.createElement('canvas')
    canvas.width = 300
    canvas.height = 200
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#c1272d'
    ctx.fillRect(0, 0, 300, 200)
    // Green interlaced pentagram outline
    ctx.strokeStyle = '#006233'
    ctx.lineWidth = 7
    ctx.beginPath()
    for (let k = 0; k <= 5; k++) {
      const a = -Math.PI / 2 + (k * 2 * (2 * Math.PI)) / 5
      const x = 150 + 52 * Math.cos(a)
      const y = 104 + 52 * Math.sin(a)
      if (k === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.closePath()
    ctx.stroke()
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    return { geometry, base, texture }
  }, [])

  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const pos = geometry.attributes.position
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3]
      const y = base[i * 3 + 1]
      const k = x / W // 0 at the pole, 1 at the free edge
      pos.setZ(i, Math.sin(x * 2.2 - t * 5 + y * 0.5) * 0.18 * k)
    }
    pos.needsUpdate = true
    geometry.computeVertexNormals()
  })

  return (
    <group position={position}>
      <mesh position={[0, POLE / 2, 0]} castShadow>
        <cylinderGeometry args={[0.05, 0.06, POLE, 8]} />
        <meshStandardMaterial color="#9a9da1" metalness={0.8} roughness={0.3} />
      </mesh>
      <mesh ref={mesh} geometry={geometry} position={[0.06, POLE - H / 2 - 0.1, 0]} castShadow>
        <meshStandardMaterial map={texture} side={THREE.DoubleSide} roughness={0.8} />
      </mesh>
    </group>
  )
}
