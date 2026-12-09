import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'

// ---------------------------------------------------------------------------------------------
// Génie Mécanique workshop (top right, above the back parking lot): a tall white hall with a low
// metal roof and a big corrugated iron door on its south front, like a small factory.
// The walls themselves are the 'Génie Mécanique workshop' entry in CampusBuildings.tsx.
// ---------------------------------------------------------------------------------------------
export const GENIE_MECA = { x1: 640, y1: 10, x2: 775, y2: 80, height: 7.2 } // map pixels, metres
const DOOR = { px: 707, width: 7, height: 5.6 }

function corrugatedTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')!
  for (let y = 0; y < 256; y += 16) {
    const g = ctx.createLinearGradient(0, y, 0, y + 16)
    g.addColorStop(0, '#6f7880')
    g.addColorStop(0.5, '#4a525a')
    g.addColorStop(1, '#353b41')
    ctx.fillStyle = g
    ctx.fillRect(0, y, 256, 16)
  }
  ctx.fillStyle = 'rgba(120,70,40,0.18)' // a bit of rust
  for (let i = 0; i < 60; i++) ctx.fillRect(Math.random() * 256, Math.random() * 256, 3 + Math.random() * 10, 2)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(2, 4)
  return t
}

function signTexture() {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 128
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#8e1f2b'
  ctx.font = 'bold 84px "Segoe UI", Arial, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText('GÉNIE MÉCANIQUE', 512, 68)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export function GenieMeca() {
  const parts = useMemo(() => {
    const [x1, z1] = mapPixelToWorld(GENIE_MECA.x1, GENIE_MECA.y1)
    const [x2, z2] = mapPixelToWorld(GENIE_MECA.x2, GENIE_MECA.y2)
    const [dx] = mapPixelToWorld(DOOR.px, GENIE_MECA.y2)
    // Low gable roof along the hall's length (east-west ridge)
    const d = z2 - z1 + 0.8
    const s = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, 1.4)])
    const roof = new THREE.ExtrudeGeometry(s, { depth: x2 - x1 + 0.8, bevelEnabled: false })
    roof.rotateY(Math.PI / 2) // extrusion along +x
    roof.translate(x1 - 0.4, CURB_HEIGHT + GENIE_MECA.height, (z1 + z2) / 2)
    roof.computeVertexNormals()
    return {
      roof,
      front: z2,
      dx,
      materials: {
        roof: new THREE.MeshStandardMaterial({ color: '#8d969c', metalness: 0.5, roughness: 0.45, flatShading: true }),
        door: new THREE.MeshStandardMaterial({ map: corrugatedTexture(), metalness: 0.6, roughness: 0.5 }),
        frame: new THREE.MeshStandardMaterial({ color: '#2e3236', metalness: 0.5, roughness: 0.4 }),
        sign: new THREE.MeshStandardMaterial({ map: signTexture(), transparent: true }),
        hazard: new THREE.MeshStandardMaterial({ color: '#e0b020', roughness: 0.7 }),
      },
    }
  }, [])
  const { materials: m, dx, front } = parts
  const y = CURB_HEIGHT
  return (
    <>
      <mesh geometry={parts.roof} material={m.roof} castShadow receiveShadow />
      {/* Big iron door: steel frame, corrugated leaf, yellow bump posts either side */}
      <mesh position={[dx, y + DOOR.height / 2 + 0.15, front + 0.05]} material={m.frame} castShadow>
        <boxGeometry args={[DOOR.width + 0.6, DOOR.height + 0.3, 0.1]} />
      </mesh>
      <mesh position={[dx, y + DOOR.height / 2, front + 0.11]} material={m.door}>
        <planeGeometry args={[DOOR.width, DOOR.height]} />
      </mesh>
      <mesh position={[dx, y + DOOR.height + 0.65, front + 0.11]} material={m.frame}>
        <boxGeometry args={[DOOR.width + 0.6, 0.6, 0.5]} />
      </mesh>
      <mesh position={[dx, y + DOOR.height + 1.25, front + 0.06]} material={m.sign}>
        <planeGeometry args={[7, 0.9]} />
      </mesh>
      <RigidBody type="fixed" colliders={false}>
        {[-1, 1].map((side) => (
          <group key={side}>
            <mesh position={[dx + side * (DOOR.width / 2 + 0.6), y + 0.5, front + 0.4]} material={m.hazard} castShadow>
              <cylinderGeometry args={[0.12, 0.12, 1, 10]} />
            </mesh>
            <CuboidCollider args={[0.12, 0.5, 0.12]} position={[dx + side * (DOOR.width / 2 + 0.6), y + 0.5, front + 0.4]} />
          </group>
        ))}
      </RigidBody>
    </>
  )
}
