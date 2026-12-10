import { Instance, Instances } from '@react-three/drei'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import { CURB_HEIGHT, MAP_METERS_PER_PIXEL, mapPixelToWorld } from './constants'
import { isOnRoad, type Px } from './Ground'

// Double-globe lamp posts, as in the site photos. Rows traced on ENSA_MAP.png (pixels); spacing in pixels.
const ROWS: { from: Px; to: Px; every: number }[] = [
  // Forecourt, along the outside of the south wall (either side of the gate)
  { from: [150, 842], to: [440, 842], every: 48 },
  { from: [560, 842], to: [800, 842], every: 48 },
  // Courtyard: from the gate north towards the amphitheatre and the library
  { from: [452, 790], to: [452, 570], every: 40 },
  { from: [545, 790], to: [545, 640], every: 40 },
  // Along the front of the north and west buildings
  { from: [348, 300], to: [560, 300], every: 46 },
  { from: [335, 350], to: [335, 760], every: 46 },
]

const POLE_HEIGHT = 3.6
const ARM = 0.42 // half distance between the two globes

export function Lamps() {
  const lamps = useMemo(() => {
    const out: { x: number; z: number; rotation: number }[] = []
    for (const r of ROWS) {
      const [x1, z1] = mapPixelToWorld(...r.from)
      const [x2, z2] = mapPixelToWorld(...r.to)
      const len = Math.hypot(x2 - x1, z2 - z1)
      const step = r.every * MAP_METERS_PER_PIXEL
      // Globes sit side by side along the row
      const rotation = Math.atan2(-(z2 - z1), x2 - x1)
      for (let d = 0; d <= len + 0.01; d += step) {
        const t = d / len
        const x = x1 + (x2 - x1) * t
        const z = z1 + (z2 - z1) * t
        if (!isOnRoad(x, z, 0.5)) out.push({ x, z, rotation })
      }
    }
    return out
  }, [])

  const globes = lamps.flatMap((l) =>
    [-1, 1].map((side) => ({
      x: l.x + Math.cos(l.rotation) * ARM * side,
      z: l.z - Math.sin(l.rotation) * ARM * side,
    })),
  )
  const y = CURB_HEIGHT

  return (
    <>
      <Instances limit={lamps.length} castShadow>
        <cylinderGeometry args={[0.05, 0.08, POLE_HEIGHT, 8]} />
        <meshStandardMaterial color="#4b5055" metalness={0.6} roughness={0.4} />
        {lamps.map((l, i) => (
          <Instance key={i} position={[l.x, y + POLE_HEIGHT / 2, l.z]} />
        ))}
      </Instances>
      {/* Curved arms, approximated by a bar under the globes */}
      <Instances limit={lamps.length}>
        <boxGeometry args={[ARM * 2, 0.05, 0.05]} />
        <meshStandardMaterial color="#4b5055" metalness={0.6} roughness={0.4} />
        {lamps.map((l, i) => (
          <Instance key={i} position={[l.x, y + POLE_HEIGHT - 0.35, l.z]} rotation-y={l.rotation} />
        ))}
      </Instances>
      <Instances limit={globes.length}>
        <sphereGeometry args={[0.2, 16, 12]} />
        <meshStandardMaterial color="#ffffff" emissive="#fff6e0" emissiveIntensity={0.25} roughness={0.2} />
        {globes.map((g, i) => (
          <Instance key={i} position={[g.x, y + POLE_HEIGHT - 0.15, g.z]} />
        ))}
      </Instances>
      <RigidBody type="fixed" colliders={false}>
        {lamps.map((l, i) => (
          <CuboidCollider key={i} args={[0.08, POLE_HEIGHT / 2, 0.08]} position={[l.x, y + POLE_HEIGHT / 2, l.z]} />
        ))}
      </RigidBody>
    </>
  )
}
