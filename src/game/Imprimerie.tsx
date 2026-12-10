import { useMemo } from 'react'
import * as THREE from 'three'
import { IMPRIMERIE } from './buildingPlans'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'
import { Interact } from './Interact'
import { useUi } from './ui'

// The Imprimerie in the recess at K's north-west corner, beside the prayer container: a closed grey double door at the
// back with a sign over it. Pressing E there opens the weapon shop (shop_imprimerie in items.json).
const DOOR = { width: 1.8, height: 2.3 }

export function Imprimerie() {
  const { x, z, m } = useMemo(() => {
    const [x, z] = mapPixelToWorld((IMPRIMERIE.x1 + IMPRIMERIE.x2) / 2, IMPRIMERIE.y + IMPRIMERIE.depth)
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 96
    const g = canvas.getContext('2d')!
    g.fillStyle = '#1d2a44'
    g.fillRect(0, 0, 512, 96)
    g.fillStyle = '#ffffff'
    g.font = 'bold 54px Arial'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('IMPRIMERIE', 256, 52)
    const sign = new THREE.CanvasTexture(canvas)
    sign.colorSpace = THREE.SRGBColorSpace
    return {
      x,
      z,
      m: {
        frame: new THREE.MeshStandardMaterial({ color: '#4a4f56', metalness: 0.4, roughness: 0.5 }),
        leaf: new THREE.MeshStandardMaterial({ color: '#8a9099', metalness: 0.45, roughness: 0.45 }),
        glass: new THREE.MeshStandardMaterial({ color: '#9fb4c4', metalness: 0.2, roughness: 0.1, transparent: true, opacity: 0.75 }),
        handle: new THREE.MeshStandardMaterial({ color: '#d0d4d8', metalness: 0.8, roughness: 0.25 }),
        sign: new THREE.MeshBasicMaterial({ map: sign }),
        light: new THREE.MeshBasicMaterial({ color: '#fff6e0' }),
      },
    }
  }, [])
  const y = CURB_HEIGHT
  const half = DOOR.width / 2
  return (
    <>
    {/* Interact works in world space, so it sits outside the turned group, just in front of the door */}
    <Interact position={[x, y, z - 0.6]} label="Imprimerie · armes" reach={2.2} onUse={() => useUi.getState().open({ kind: 'shop', shop: 'shop_imprimerie' })} />
    {/* The back wall faces north (-z): local +z is turned to face it */}
    <group position={[x, y, z]} rotation-y={Math.PI}>
      <mesh material={m.frame} position={[0, DOOR.height / 2 + 0.05, 0.03]}>
        <boxGeometry args={[DOOR.width + 0.2, DOOR.height + 0.1, 0.06]} />
      </mesh>
      {[-1, 1].map((s) => (
        <group key={s} position={[(s * half) / 2, 0, 0.07]}>
          <mesh material={m.leaf} position={[0, DOOR.height / 2, 0]}>
            <boxGeometry args={[half - 0.04, DOOR.height - 0.04, 0.04]} />
          </mesh>
          <mesh material={m.glass} position={[0, DOOR.height * 0.68, 0.025]}>
            <planeGeometry args={[half - 0.3, DOOR.height * 0.4]} />
          </mesh>
          <mesh material={m.handle} position={[-s * (half / 2 - 0.12), DOOR.height * 0.45, 0.05]}>
            <boxGeometry args={[0.03, 0.35, 0.03]} />
          </mesh>
        </group>
      ))}
      <mesh material={m.sign} position={[0, DOOR.height + 0.45, 0.04]}>
        <planeGeometry args={[2.6, 0.49]} />
      </mesh>
      {/* light in the recess ceiling */}
      {[-4.5, 0, 4.5].map((dx) => (
        <mesh key={dx} material={m.light} position={[dx, 3.55, 3]} rotation-x={Math.PI / 2}>
          <planeGeometry args={[1.2, 0.25]} />
        </mesh>
      ))}
      <pointLight position={[0, 3.1, 3]} intensity={10} distance={12} color="#fff1d6" />
    </group>
    </>
  )
}
