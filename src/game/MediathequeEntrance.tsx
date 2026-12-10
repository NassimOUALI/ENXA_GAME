import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'

// ---------------------------------------------------------------------------------------------
// Médiathèque entrance on its courtyard (east) wall, from the photo: a red rendered frame the full
// height of the building; inside it a 3 x 3 grid of dark glass upstairs, a red band with a round
// wall lamp, and a glazed ground floor with dark frames, a double door (right leaf open) and the
// word "Médiathèque" in white, written upwards on the left panel. Two grey steps in front.
// Local coordinates: +z = out of the facade (east), +x = to the viewer's right (north), y = up.
// ---------------------------------------------------------------------------------------------
const AT: [number, number] = [330, 705] // facade point on the map
const BAY = { width: 6.0, height: 7.2, depth: 0.35 }
const JAMB = 0.55 // red frame sides
const GROUND = { y1: 0.3, y2: 3.0 } // glazed ground floor (above the steps)
const UPPER = { y1: 3.9, y2: 6.95 }
const DOOR = { x: -0.35, width: 1.9 } // double door, two leaves
const STEP = { rise: 0.15, run: 0.4, width: 6.6 }

function letteringTexture() {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 96
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.font = '600 70px "Segoe UI", Arial, sans-serif'
  ctx.textBaseline = 'middle'
  ctx.fillText('Médiathèque', 8, 50)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

export function MediathequeEntrance() {
  const [x, z] = mapPixelToWorld(...AT)
  const m = useMemo(
    () => ({
      red: new THREE.MeshStandardMaterial({ color: '#e5574b', emissive: '#e5574b', emissiveIntensity: 0.18, roughness: 0.85 }),
      frame: new THREE.MeshStandardMaterial({ color: '#2a2e31', metalness: 0.5, roughness: 0.45 }),
      darkGlass: new THREE.MeshStandardMaterial({ color: '#3b4448', metalness: 0.6, roughness: 0.12 }),
      doorGlass: new THREE.MeshStandardMaterial({ color: '#4a5a62', metalness: 0.5, roughness: 0.1, transparent: true, opacity: 0.75 }),
      inside: new THREE.MeshBasicMaterial({ color: '#15191b' }),
      lamp: new THREE.MeshStandardMaterial({ color: '#fff7e6', emissive: '#fff1cc', emissiveIntensity: 0.6, roughness: 0.3 }),
      lampRim: new THREE.MeshStandardMaterial({ color: '#b8a98a', metalness: 0.6, roughness: 0.4 }),
      step: new THREE.MeshStandardMaterial({ color: '#7c8083', roughness: 0.9 }),
      stepNose: new THREE.MeshStandardMaterial({ color: '#c9bfae', roughness: 0.8 }),
      lettering: new THREE.MeshBasicMaterial({ map: letteringTexture(), transparent: true, depthWrite: false }),
    }),
    [],
  )

  const glassW = BAY.width - JAMB * 2
  const left = -glassW / 2
  const right = glassW / 2
  const zf = BAY.depth + 0.01 // front face of the bay
  const zg = BAY.depth - 0.12 // glass sits a little back inside the red frame
  const gh = GROUND.y2 - GROUND.y1
  const uh = UPPER.y2 - UPPER.y1
  const doorL = DOOR.x - DOOR.width / 2
  const doorR = DOOR.x + DOOR.width / 2
  const leafW = DOOR.width / 2
  const doorH = 2.35

  return (
    <group position={[x, CURB_HEIGHT, z]} rotation-y={Math.PI / 2}>
      {/* Red frame: two sides, the band between floors, the top */}
      {[
        [-(BAY.width - JAMB) / 2, BAY.height / 2, JAMB, BAY.height],
        [(BAY.width - JAMB) / 2, BAY.height / 2, JAMB, BAY.height],
        [0, (GROUND.y2 + UPPER.y1) / 2, glassW, UPPER.y1 - GROUND.y2],
        [0, (UPPER.y2 + BAY.height) / 2 + 0.05, glassW, BAY.height - UPPER.y2 + 0.1],
      ].map(([px, py, w, h], i) => (
        <mesh key={i} position={[px, py, BAY.depth / 2]} material={m.red} castShadow receiveShadow>
          <boxGeometry args={[w, h, BAY.depth]} />
        </mesh>
      ))}

      {/* Upstairs: 3 x 3 dark glass grid */}
      <mesh position={[0, (UPPER.y1 + UPPER.y2) / 2, zg]} material={m.darkGlass}>
        <planeGeometry args={[glassW, uh]} />
      </mesh>
      {[0, 1, 2, 3].map((i) => (
        <mesh key={`uv${i}`} position={[left + (glassW / 3) * i, (UPPER.y1 + UPPER.y2) / 2, zg + 0.03]} material={m.frame}>
          <boxGeometry args={[0.06, uh, 0.06]} />
        </mesh>
      ))}
      {[0, 1, 2, 3].map((i) => (
        <mesh key={`uh${i}`} position={[0, UPPER.y1 + (uh / 3) * i, zg + 0.03]} material={m.frame}>
          <boxGeometry args={[glassW, 0.06, 0.06]} />
        </mesh>
      ))}

      {/* Round wall lamp on the red band */}
      <group position={[-0.95, (GROUND.y2 + UPPER.y1) / 2 + 0.1, zf]}>
        <mesh rotation-x={Math.PI / 2} material={m.lampRim}>
          <cylinderGeometry args={[0.17, 0.17, 0.05, 24]} />
        </mesh>
        <mesh position={[0, 0, 0.03]} scale={[1, 1, 0.45]} material={m.lamp}>
          <sphereGeometry args={[0.14, 20, 12]} />
        </mesh>
      </group>

      {/* Ground floor: dark glass, frames, transom, the open doorway */}
      <mesh position={[(left + doorL) / 2, (GROUND.y1 + GROUND.y2) / 2, zg]} material={m.darkGlass}>
        <planeGeometry args={[doorL - left, gh]} />
      </mesh>
      <mesh position={[(doorR + right) / 2, (GROUND.y1 + GROUND.y2) / 2, zg]} material={m.darkGlass}>
        <planeGeometry args={[right - doorR, gh]} />
      </mesh>
      <mesh position={[DOOR.x, (GROUND.y1 + doorH + GROUND.y2) / 2, zg]} material={m.darkGlass}>
        <planeGeometry args={[DOOR.width, GROUND.y2 - GROUND.y1 - doorH]} />
      </mesh>
      {/* Dark lobby seen through the open door */}
      <mesh position={[DOOR.x, GROUND.y1 + doorH / 2, zg - 0.6]} material={m.inside}>
        <planeGeometry args={[DOOR.width, doorH]} />
      </mesh>
      {[left, left + 0.9, doorL, doorR, right - 0.55, right].map((px, i) => (
        <mesh key={`gv${i}`} position={[px, (GROUND.y1 + GROUND.y2) / 2, zg + 0.03]} material={m.frame}>
          <boxGeometry args={[0.07, gh, 0.07]} />
        </mesh>
      ))}
      {[GROUND.y1 + 0.02, GROUND.y1 + doorH, GROUND.y2 - 0.03].map((py, i) => (
        <mesh key={`gh${i}`} position={[0, py, zg + 0.03]} material={m.frame}>
          <boxGeometry args={[glassW, 0.07, 0.07]} />
        </mesh>
      ))}
      {[GROUND.y1 + 0.8, GROUND.y1 + 1.6].map((py) => (
        <mesh key={`sp${py}`} position={[(right - 0.55 + right) / 2, py, zg + 0.03]} material={m.frame}>
          <boxGeometry args={[0.55, 0.05, 0.06]} />
        </mesh>
      ))}

      {/* "Médiathèque", written upwards on the left panel */}
      <mesh position={[left + 0.45, GROUND.y1 + 1.35, zg + 0.07]} rotation-z={Math.PI / 2} material={m.lettering}>
        <planeGeometry args={[2.2, 0.41]} />
      </mesh>

      {/* Double door: left leaf closed, right leaf swung open outwards */}
      <DoorLeaf m={m} position={[doorL, GROUND.y1, zg]} width={leafW} height={doorH} angle={0} />
      <DoorLeaf m={m} position={[doorR, GROUND.y1, zg]} width={-leafW} height={doorH} angle={1.2} />

      {/* Two steps the width of the bay */}
      {[0, 1].map((i) => (
        <group key={i}>
          <mesh position={[0, (STEP.rise * (2 - i)) / 2, BAY.depth + STEP.run * (i + 0.5)]} material={m.step} receiveShadow castShadow>
            <boxGeometry args={[STEP.width, STEP.rise * (2 - i), STEP.run]} />
          </mesh>
          <mesh position={[0, STEP.rise * (2 - i) - 0.01, BAY.depth + STEP.run * (i + 1) - 0.03]} material={m.stepNose}>
            <boxGeometry args={[STEP.width, 0.025, 0.06]} />
          </mesh>
        </group>
      ))}
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[STEP.width / 2, STEP.rise, STEP.run / 2]} position={[0, 0, BAY.depth + STEP.run * 0.5]} />
        <CuboidCollider args={[STEP.width / 2, STEP.rise / 2, STEP.run / 2]} position={[0, 0, BAY.depth + STEP.run * 1.5]} />
        <CuboidCollider args={[BAY.width / 2, BAY.height / 2, BAY.depth / 2]} position={[0, BAY.height / 2, BAY.depth / 2]} />
      </RigidBody>
    </group>
  )
}

/** Door leaf hinged at its outer edge; negative width hangs it to the left of the hinge. */
function DoorLeaf({ m, position, width, height, angle }: { m: Record<string, THREE.Material>; position: [number, number, number]; width: number; height: number; angle: number }) {
  const w = Math.abs(width)
  const cx = width / 2
  return (
    <group position={position} rotation-y={angle}>
      <group position={[0, 0, 0.06]}>
        <mesh position={[cx, height / 2, 0]} material={m.doorGlass}>
          <planeGeometry args={[w - 0.12, height - 0.12]} />
        </mesh>
        {[
          [cx, 0.03, w, 0.06],
          [cx, height - 0.03, w, 0.06],
          [cx, height * 0.42, w, 0.05],
        ].map(([px, py, ww, hh], i) => (
          <mesh key={i} position={[px, py, 0]} material={m.frame}>
            <boxGeometry args={[ww, hh, 0.05]} />
          </mesh>
        ))}
        {[0.03 * Math.sign(width), width - 0.03 * Math.sign(width)].map((px, i) => (
          <mesh key={`v${i}`} position={[px, height / 2, 0]} material={m.frame}>
            <boxGeometry args={[0.06, height, 0.05]} />
          </mesh>
        ))}
        <mesh position={[width - 0.12 * Math.sign(width), 1.05, 0.04]} material={m.lampRim}>
          <boxGeometry args={[0.03, 0.22, 0.03]} />
        </mesh>
      </group>
    </group>
  )
}

// ---------------------------------------------------------------------------------------------
// North-west corner, facing H: the ground and upper floor are cut back 6 m, leaving a paved,
// full-height covered space; tall grey round columns on the old wall line carry the roof.
// ---------------------------------------------------------------------------------------------
const CORNER_COLUMNS: [number, number][] = [[150, 602], [170, 602], [190, 602], [210, 602], [228, 602]]
const CORNER_HEIGHT = 2 * 3.6 + 2.0 // building height + floating roof gap

export function MediathequeCorner() {
  const spots = CORNER_COLUMNS.map(([px, py]) => mapPixelToWorld(px, py))
  return (
    <RigidBody type="fixed" colliders={false}>
      {spots.map(([x, z], i) => (
        <group key={i} position={[x, CURB_HEIGHT, z]}>
          <mesh position-y={CORNER_HEIGHT / 2} castShadow receiveShadow>
            <cylinderGeometry args={[0.42, 0.42, CORNER_HEIGHT, 28]} />
            <meshStandardMaterial color="#6f7478" roughness={0.6} metalness={0.2} />
          </mesh>
          <CuboidCollider args={[0.42, CORNER_HEIGHT / 2, 0.42]} position-y={CORNER_HEIGHT / 2} />
        </group>
      ))}
    </RigidBody>
  )
}
