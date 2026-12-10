import { CuboidCollider, CylinderCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { F_PORCH, fToPx } from './buildingPlans'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'

// F's short north-west end, from the site photo: cream walls with square grid windows on the
// upper floors (two pairs with a grey downpipe between), a glazed entrance on the ground floor,
// set back inside F's ground floor behind a porch: a red box frame on four round grey columns
// on the facade line, with the upper floors over it.
const FLOOR = 3.6
const FLOORS = 4
const PX = 0.275
const PORCH = { depth: F_PORCH.depth * PX, width: 2 * F_PORCH.hv * PX, top: FLOOR, beam: 0.55, columns: [-5.2, -1.75, 1.75, 5.2] }
const WIN = { w: 1.9, h: 1.55, xs: [-5.1, -2.7, 2.7, 5.1] }

export function FNorthEntrance() {
  const { pos, yaw, width, geo } = useMemo(() => {
    const a = fToPx(-81.5, 28)
    const b = fToPx(-81.5, -28)
    const [ax, az] = mapPixelToWorld(...a)
    const [bx, bz] = mapPixelToWorld(...b)
    const width = Math.hypot(bx - ax, bz - az)
    // Local +z points out of the face (north-west), local x along it
    const yaw = (-3 * Math.PI) / 4
    const pos: [number, number, number] = [(ax + bx) / 2, CURB_HEIGHT, (az + bz) / 2]

    const frames: THREE.BufferGeometry[] = []
    const glass: THREE.BufferGeometry[] = []
    const bars: THREE.BufferGeometry[] = []
    const at = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z)
    // Upper floors: four framed windows each, a 3 x 2 grid of panes
    for (let k = 1; k < FLOORS; k++) {
      const yc = k * FLOOR + 1.75
      for (const x of WIN.xs) {
        // Frame: a raised border, the glass set just in front of its back
        frames.push(at(new THREE.BoxGeometry(WIN.w + 0.22, WIN.h + 0.22, 0.1), x, yc, 0.07))
        glass.push(at(new THREE.PlaneGeometry(WIN.w, WIN.h), x, yc, 0.125))
        for (const dx of [-WIN.w / 6, WIN.w / 6]) bars.push(at(new THREE.BoxGeometry(0.05, WIN.h, 0.04), x + dx, yc, 0.14))
        bars.push(at(new THREE.BoxGeometry(WIN.w, 0.05, 0.04), x, yc, 0.14))
      }
    }
    // Ground floor: glazed front at the back of the porch with a double door in the middle
    const gw = 10
    const gz = -PORCH.depth
    glass.push(at(new THREE.PlaneGeometry(gw, 2.9), 0, 1.45, gz + 0.06))
    for (let i = 0; i <= 8; i++) bars.push(at(new THREE.BoxGeometry(0.08, 2.9, 0.08), -gw / 2 + (i * gw) / 8, 1.45, gz + 0.09))
    bars.push(at(new THREE.BoxGeometry(gw, 0.1, 0.08), 0, 2.9, gz + 0.09))
    bars.push(at(new THREE.BoxGeometry(2.5, 0.08, 0.08), 0, 2.25, gz + 0.09))
    bars.push(at(new THREE.BoxGeometry(0.06, 2.25, 0.08), 0, 1.12, gz + 0.12))
    return {
      pos,
      yaw,
      width,
      geo: { frames: mergeGeometries(frames)!, glass: mergeGeometries(glass)!, bars: mergeGeometries(bars)! },
    }
  }, [])

  const m = useMemo(
    () => ({
      cream: new THREE.MeshStandardMaterial({ color: '#ece3d2', roughness: 0.9 }),
      frame: new THREE.MeshStandardMaterial({ color: '#d8cbb3', roughness: 0.7 }),
      glass: new THREE.MeshStandardMaterial({ color: '#2b3a4b', metalness: 0.6, roughness: 0.12 }),
      bars: new THREE.MeshStandardMaterial({ color: '#4b5157', metalness: 0.5, roughness: 0.4 }),
      red: new THREE.MeshStandardMaterial({ color: '#c8202c', roughness: 0.55 }),
      grey: new THREE.MeshStandardMaterial({ color: '#8c949a', metalness: 0.3, roughness: 0.5 }),
    }),
    [],
  )

  const H = FLOORS * FLOOR
  const { depth, width: pw, top, beam } = PORCH
  return (
    <group position={pos} rotation-y={yaw}>
      {/* Cream cladding: the upper floors over the whole face, the two strips beside the porch */}
      <mesh position={[0, (H + FLOOR) / 2, 0.03]} material={m.cream} receiveShadow>
        <planeGeometry args={[width, H - FLOOR]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(s * (width + pw)) / 4, FLOOR / 2, 0.03]} material={m.cream} receiveShadow>
          <planeGeometry args={[(width - pw) / 2, FLOOR]} />
        </mesh>
      ))}
      {/* Inside the porch: cream ceiling, side walls and back wall */}
      <mesh position={[0, FLOOR - 0.02, -depth / 2]} rotation-x={Math.PI / 2} material={m.cream}>
        <planeGeometry args={[pw, depth]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(s * pw) / 2 - s * 0.02, FLOOR / 2, -depth / 2]} rotation-y={-s * (Math.PI / 2)} material={m.cream} receiveShadow>
          <planeGeometry args={[depth, FLOOR]} />
        </mesh>
      ))}
      <mesh position={[0, FLOOR / 2, -depth + 0.03]} material={m.cream} receiveShadow>
        <planeGeometry args={[pw, FLOOR]} />
      </mesh>
      <mesh geometry={geo.frames} material={m.frame} castShadow />
      <mesh geometry={geo.glass} material={m.glass} />
      <mesh geometry={geo.bars} material={m.bars} />
      {/* Grey downpipe between the window pairs */}
      <mesh position={[0, (H + top) / 2, 0.16]} material={m.grey}>
        <cylinderGeometry args={[0.1, 0.1, H - top, 10]} />
      </mesh>
      {/* Red box frame round the porch opening, on the facade line */}
      <mesh position={[0, top - beam / 2, 0.1]} material={m.red} castShadow>
        <boxGeometry args={[pw + 0.36, beam, 0.4]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(s * (pw + 0.18)) / 2, (top - beam) / 2, 0.1]} material={m.red} castShadow>
          <boxGeometry args={[0.36, top - beam, 0.4]} />
        </mesh>
      ))}
      {PORCH.columns.map((x) => (
        <mesh key={x} position={[x, (top - beam) / 2, -0.45]} material={m.grey} castShadow>
          <cylinderGeometry args={[0.28, 0.28, top - beam, 16]} />
        </mesh>
      ))}
      <RigidBody type="fixed" colliders={false}>
        {PORCH.columns.map((x) => (
          <CylinderCollider key={x} args={[(top - beam) / 2, 0.28]} position={[x, (top - beam) / 2, -0.45]} />
        ))}
        {/* The glazed front stays closed: you can't walk into F here */}
        <CuboidCollider args={[pw / 2, 1.5, 0.1]} position={[0, 1.5, -depth + 0.1]} />
      </RigidBody>
    </group>
  )
}
