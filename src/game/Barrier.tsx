import { Instance, Instances } from '@react-three/drei'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import * as THREE from 'three'

const POST_HEIGHT = 1.0
const ARM_LENGTH = 6
const OPEN_ANGLE = THREE.MathUtils.degToRad(82)

/**
 * Boom barrier: a post with a red arm that pivots at the top of the post.
 * The arm points along local +X when closed; `open` raises it (always open for now).
 */
export function Barrier({ position, rotation = 0, open = true }: { position: [number, number, number]; rotation?: number; open?: boolean }) {
  return (
    <group position={position} rotation-y={rotation}>
      <RigidBody type="fixed" colliders="cuboid">
        <mesh position={[0, POST_HEIGHT / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.35, POST_HEIGHT, 0.35]} />
          <meshStandardMaterial color="#c4161c" roughness={0.5} />
        </mesh>
      </RigidBody>
      {/* Pivot (the "axle") at the top of the post */}
      <group position={[0, POST_HEIGHT - 0.1, 0.25]} rotation-z={open ? OPEN_ANGLE : 0}>
        <mesh rotation-x={Math.PI / 2} castShadow>
          <cylinderGeometry args={[0.07, 0.07, 0.2, 12]} />
          <meshStandardMaterial color="#555" metalness={0.7} roughness={0.4} />
        </mesh>
        <mesh position={[ARM_LENGTH / 2, 0, 0]} castShadow>
          <boxGeometry args={[ARM_LENGTH, 0.1, 0.08]} />
          <meshStandardMaterial color="#d81e1e" roughness={0.45} />
        </mesh>
      </group>
    </group>
  )
}

const GATE_RED = '#b52a22'

/**
 * Two-leaf iron gate: red frame with vertical bars you can see through. Spans `width` along local X,
 * centred on `position`. `open` swings both leaves inwards (towards -Z) by 90°.
 */
export function IronGate({ position, width, rotation = 0, open = false }: {
  position: [number, number, number]
  width: number
  rotation?: number
  open?: boolean
}) {
  const HEIGHT = 2.3
  const BAR_SPACING = 0.13
  const leaf = width / 2
  const bars = Math.floor(leaf / BAR_SPACING)

  return (
    <group position={position} rotation-y={rotation}>
      {/* Posts */}
      {[-1, 1].map((side) => (
        <mesh key={side} position={[side * (leaf + 0.12), HEIGHT / 2 + 0.1, 0]} castShadow>
          <boxGeometry args={[0.24, HEIGHT + 0.2, 0.24]} />
          <meshStandardMaterial color={GATE_RED} roughness={0.5} metalness={0.4} />
        </mesh>
      ))}
      {/* Each leaf hinges on its post */}
      {[-1, 1].map((side) => (
        <group key={side} position={[side * leaf, 0, 0]} rotation-y={open ? -side * (Math.PI / 2) : 0}>
          <group position={[-side * (leaf / 2), 0, 0]}>
            {/* Frame: bottom, middle and top rails + end stiles */}
            {[0.15, 1.2, HEIGHT].map((y) => (
              <mesh key={y} position={[0, y, 0]} castShadow>
                <boxGeometry args={[leaf, 0.08, 0.06]} />
                <meshStandardMaterial color={GATE_RED} roughness={0.5} metalness={0.4} />
              </mesh>
            ))}
            {[-1, 1].map((end) => (
              <mesh key={end} position={[end * (leaf / 2 - 0.04), HEIGHT / 2 + 0.05, 0]} castShadow>
                <boxGeometry args={[0.08, HEIGHT - 0.1, 0.06]} />
                <meshStandardMaterial color={GATE_RED} roughness={0.5} metalness={0.4} />
              </mesh>
            ))}
            {/* Vertical bars */}
            <Instances limit={bars} castShadow>
              <cylinderGeometry args={[0.018, 0.018, HEIGHT - 0.1, 6]} />
              <meshStandardMaterial color={GATE_RED} roughness={0.5} metalness={0.4} />
              {Array.from({ length: bars }, (_, i) => (
                <Instance key={i} position={[-leaf / 2 + (i + 0.5) * (leaf / bars), HEIGHT / 2 + 0.05, 0]} />
              ))}
            </Instances>
          </group>
        </group>
      ))}
      {!open && (
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider args={[width / 2, HEIGHT / 2, 0.1]} position={[0, HEIGHT / 2, 0]} />
        </RigidBody>
      )}
    </group>
  )
}
