import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import { playerPosition } from './Player'

// Late-morning sun from the south (Agadir ≈ 30.4°N). Direction from the target towards the sun.
const SUN_DIRECTION = new THREE.Vector3(0.4, 1, 0.6).normalize()
const SHADOW_SIZE = 40 // metres covered by the shadow map around the player

/** Directional sun whose shadow area follows the player, so shadows stay sharp on a big map. */
export function Sun({ night = false }: { night?: boolean }) {
  const light = useRef<THREE.DirectionalLight>(null)

  useFrame(() => {
    const l = light.current
    if (!l) return
    l.target.position.copy(playerPosition)
    l.position.copy(playerPosition).addScaledVector(SUN_DIRECTION, 60)
    l.target.updateMatrixWorld()
  })

  return (
    <>
      <hemisphereLight args={night ? ['#41537a', '#15130f', 0.28] : ['#cfe8ff', '#d8c3a5', 1.1]} />
      <directionalLight
        ref={light}
        intensity={night ? 0.35 : 3.2}
        color={night ? '#9fb4ff' : '#fff4e0'}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0005}
        shadow-camera-left={-SHADOW_SIZE / 2}
        shadow-camera-right={SHADOW_SIZE / 2}
        shadow-camera-top={SHADOW_SIZE / 2}
        shadow-camera-bottom={-SHADOW_SIZE / 2}
        shadow-camera-near={1}
        shadow-camera-far={150}
      />
    </>
  )
}
