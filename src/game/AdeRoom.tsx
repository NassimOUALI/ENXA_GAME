import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'

// The ADE club room in the espace amphi's south-east wing: white walls covered in drawings, a lit
// drinks fridge, a whiteboard, a metal shelf, a table along the wall, a low wooden table with
// wood-and-black chairs round it. Positions come from Amphi.tsx (world x, y, z and facing).
type Spot = { pos: [number, number, number]; yaw: number }
export type AdeLayout = {
  fridge: Spot
  worktable: Spot
  doodlesE: Spot & { w: number }
  doodlesS: Spot & { w: number }
  whiteboard: Spot
  shelf: Spot
  lowTable: Spot
  /** Pile of gold and money with its sign, against the wall (local +z faces into the room) */
  treasure: Spot
  lights: [number, number, number][]
}

const WALL_H = 2.6 // height of the drawings band

function doodleTexture(widthM: number, seed: number) {
  const ppm = 110
  const W = Math.min(4096, Math.round(widthM * ppm))
  const H = Math.round(WALL_H * ppm)
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#f1f0ec'
  ctx.fillRect(0, 0, W, H)
  let s = seed
  const rnd = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646
  const colors = ['#222', '#222', '#222', '#d23b3b', '#2d6fc4', '#f0a21a', '#3a9a4a']
  const words = ['ADE', 'Clubs', 'Hackathon', '</>', '{ }', 'Ideas', 'Team', 'Code', 'ENSA', 'Events', 'Design', 'AI']
  ctx.lineCap = 'round'
  for (let i = 0; i < (W * H) / 9000; i++) {
    const x = rnd() * W
    const y = 20 + rnd() * (H - 40)
    const r = 12 + rnd() * 26
    ctx.strokeStyle = ctx.fillStyle = colors[Math.floor(rnd() * colors.length)]
    ctx.lineWidth = 2.5
    ctx.beginPath()
    switch (Math.floor(rnd() * 7)) {
      case 0: // light bulb
        ctx.arc(x, y, r * 0.6, Math.PI * 0.8, Math.PI * 2.2)
        ctx.lineTo(x + r * 0.3, y + r)
        ctx.lineTo(x - r * 0.3, y + r)
        ctx.closePath()
        break
      case 1: // laptop
        ctx.rect(x - r, y - r * 0.6, r * 2, r * 1.2)
        ctx.moveTo(x - r * 1.3, y + r * 0.8)
        ctx.lineTo(x + r * 1.3, y + r * 0.8)
        break
      case 2: // gear
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2
          const rr = k % 2 ? r * 0.7 : r * 0.9
          ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr)
        }
        ctx.closePath()
        break
      case 3: // arrow
        ctx.moveTo(x - r, y)
        ctx.quadraticCurveTo(x, y - r, x + r, y)
        ctx.lineTo(x + r * 0.6, y - r * 0.3)
        ctx.moveTo(x + r, y)
        ctx.lineTo(x + r * 0.6, y + r * 0.3)
        break
      case 4: // star
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2 - Math.PI / 2
          const rr = k % 2 ? r * 0.4 : r
          ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr)
        }
        ctx.closePath()
        break
      case 5: // speech bubble
        ctx.ellipse(x, y, r, r * 0.65, 0, 0, Math.PI * 2)
        ctx.moveTo(x - r * 0.3, y + r * 0.6)
        ctx.lineTo(x - r * 0.6, y + r)
        ctx.lineTo(x, y + r * 0.62)
        break
      default: {
        ctx.font = `bold ${Math.round(r * 0.9)}px Segoe Print, Comic Sans MS, sans-serif`
        ctx.fillText(words[Math.floor(rnd() * words.length)], x - r, y)
        continue
      }
    }
    ctx.stroke()
  }
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function Doodles({ spot, seed }: { spot: Spot & { w: number }; seed: number }) {
  const tex = useMemo(() => doodleTexture(spot.w, seed), [spot.w, seed])
  return (
    <mesh position={spot.pos} rotation-y={spot.yaw}>
      <planeGeometry args={[spot.w, WALL_H]} />
      <meshStandardMaterial map={tex} roughness={0.9} />
    </mesh>
  )
}

function Fridge({ spot }: { spot: Spot }) {
  return (
    <group position={spot.pos} rotation-y={spot.yaw}>
      <mesh position={[0, 0.95, 0]}>
        <boxGeometry args={[0.7, 1.9, 0.7]} />
        <meshStandardMaterial color="#1d4fa3" roughness={0.5} />
      </mesh>
      {/* lit sign on top */}
      <mesh position={[0, 1.8, 0.36]}>
        <planeGeometry args={[0.6, 0.14]} />
        <meshStandardMaterial color="#ffffff" emissive="#cfe1ff" emissiveIntensity={0.9} />
      </mesh>
      {/* glass door with lit shelves behind */}
      <mesh position={[0, 0.98, 0.351]}>
        <planeGeometry args={[0.56, 1.45]} />
        <meshStandardMaterial color="#e9f4ff" emissive="#dbeeff" emissiveIntensity={0.55} />
      </mesh>
      {[0.45, 0.75, 1.05, 1.35].map((y, i) => (
        <group key={y}>
          <mesh position={[0, y, 0.33]}>
            <boxGeometry args={[0.54, 0.02, 0.3]} />
            <meshStandardMaterial color="#b9c3cc" />
          </mesh>
          {Array.from({ length: 6 }, (_, k) => (
            <mesh key={k} position={[-0.22 + k * 0.088, y + 0.08, 0.36]}>
              <boxGeometry args={[0.06, 0.14, 0.02]} />
              <meshStandardMaterial color={['#e63a3a', '#f3c34a', '#ffffff', '#4bb34b', '#ff8a1f'][(k + i) % 5]} emissive="#ffffff" emissiveIntensity={0.15} />
            </mesh>
          ))}
        </group>
      ))}
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[0.35, 0.95, 0.35]} position={[0, 0.95, 0]} />
      </RigidBody>
    </group>
  )
}

function Chair({ position, yaw }: { position: [number, number, number]; yaw: number }) {
  const chrome = <meshStandardMaterial color="#d7dade" metalness={0.9} roughness={0.25} />
  return (
    <group position={position} rotation-y={yaw}>
      {/* wooden shell: seat and back */}
      <mesh position={[0, 0.45, 0]}>
        <boxGeometry args={[0.5, 0.04, 0.48]} />
        <meshStandardMaterial color="#8a3a1e" roughness={0.45} />
      </mesh>
      <mesh position={[0, 0.78, -0.25]} rotation-x={-0.12}>
        <boxGeometry args={[0.5, 0.6, 0.04]} />
        <meshStandardMaterial color="#8a3a1e" roughness={0.45} />
      </mesh>
      {/* black cushions */}
      <mesh position={[0, 0.485, 0.01]}>
        <boxGeometry args={[0.42, 0.04, 0.4]} />
        <meshStandardMaterial color="#141414" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.8, -0.225]} rotation-x={-0.12}>
        <boxGeometry args={[0.42, 0.42, 0.03]} />
        <meshStandardMaterial color="#141414" roughness={0.5} />
      </mesh>
      {/* chrome tube frame */}
      {[-0.26, 0.26].map((x) => (
        <group key={x}>
          <mesh position={[x, 0.22, 0]}>
            <boxGeometry args={[0.025, 0.44, 0.5]} />
            {chrome}
          </mesh>
          <mesh position={[x, 0.62, 0.05]}>
            <boxGeometry args={[0.025, 0.025, 0.4]} />
            {chrome}
          </mesh>
        </group>
      ))}
    </group>
  )
}

function LowTable({ spot }: { spot: Spot }) {
  const chairs = useMemo(() => {
    const out: { p: [number, number, number]; yaw: number }[] = []
    for (let i = 0; i < 5; i++) {
      const a = spot.yaw + (i / 5) * Math.PI * 2 + 0.4
      const p: [number, number, number] = [spot.pos[0] + Math.cos(a) * 1.15, 0, spot.pos[2] + Math.sin(a) * 1.15]
      // face the table
      out.push({ p, yaw: Math.atan2(spot.pos[0] - p[0], spot.pos[2] - p[2]) })
    }
    return out
  }, [spot])
  return (
    <>
      <group position={spot.pos}>
        <mesh position={[0, 0.42, 0]}>
          <cylinderGeometry args={[0.5, 0.5, 0.06, 8]} />
          <meshStandardMaterial color="#4a1d12" roughness={0.4} />
        </mesh>
        <mesh position={[0, 0.455, 0]}>
          <cylinderGeometry args={[0.42, 0.42, 0.012, 8]} />
          <meshStandardMaterial color="#1b1b1b" roughness={0.05} metalness={0.3} />
        </mesh>
        {[0, 1, 2, 3].map((k) => (
          <mesh key={k} position={[Math.cos((k * Math.PI) / 2 + Math.PI / 8) * 0.38, 0.2, Math.sin((k * Math.PI) / 2 + Math.PI / 8) * 0.38]}>
            <cylinderGeometry args={[0.045, 0.03, 0.4, 8]} />
            <meshStandardMaterial color="#4a1d12" roughness={0.4} />
          </mesh>
        ))}
        {/* water bottle and mug */}
        <mesh position={[-0.1, 0.57, 0.05]}>
          <cylinderGeometry args={[0.035, 0.035, 0.22, 10]} />
          <meshStandardMaterial color="#cfe6f7" transparent opacity={0.7} roughness={0.1} />
        </mesh>
        <mesh position={[0.12, 0.505, -0.08]}>
          <cylinderGeometry args={[0.045, 0.04, 0.09, 12]} />
          <meshStandardMaterial color="#59b9c9" roughness={0.4} />
        </mesh>
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider args={[0.45, 0.22, 0.45]} position={[0, 0.22, 0]} />
        </RigidBody>
      </group>
      {chairs.map((c, i) => (
        <Chair key={i} position={c.p} yaw={c.yaw} />
      ))}
    </>
  )
}

// ---- Pile of gold and money, and the sign behind it ----
const GOLD = new THREE.MeshStandardMaterial({ color: '#e8b931', metalness: 0.9, roughness: 0.25, emissive: '#5a3c00', emissiveIntensity: 0.25 })
const NOTES = new THREE.MeshStandardMaterial({ color: '#7fae7a', roughness: 0.8 })
const BAND = new THREE.MeshStandardMaterial({ color: '#f4efe2', roughness: 0.8 })

function signTexture() {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 256
  const g = c.getContext('2d')!
  // Painted wooden board
  g.fillStyle = '#b07a45'
  g.fillRect(0, 0, 512, 256)
  g.strokeStyle = 'rgba(70,40,15,0.35)'
  g.lineWidth = 3
  for (let y = 20; y < 256; y += 38) {
    g.beginPath()
    g.moveTo(0, y)
    g.bezierCurveTo(170, y + 8, 340, y - 8, 512, y + 4)
    g.stroke()
  }
  g.fillStyle = '#fff6e0'
  g.font = 'bold 92px "Comic Sans MS", Arial, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText('flous l BDE', 256, 112)
  // Sticker, stuck on at an angle in the bottom-right corner
  g.save()
  g.translate(372, 204)
  g.rotate(-0.12)
  g.fillStyle = '#ffffff'
  g.fillRect(-128, -30, 256, 60)
  g.strokeStyle = '#1d4ed8'
  g.lineWidth = 6
  g.strokeRect(-125, -27, 250, 54)
  g.fillStyle = '#d61f2c'
  g.font = 'bold 30px Arial, sans-serif'
  g.fillText('DD f fransa inshaalah', 0, 2)
  g.restore()
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function Treasure({ spot }: { spot: Spot }) {
  const { bars, coins, stacks, sign } = useMemo(() => {
    let seed = 7
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const m = new THREE.Matrix4()
    const e = new THREE.Euler()
    const q = new THREE.Quaternion()
    const one = new THREE.Vector3(1, 1, 1)
    const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one).clone()
    // Gold bars in a stepped pyramid (4 x 3, 3 x 2, 2 x 1, 1)
    const bars: THREE.Matrix4[] = []
    ;[[4, 3], [3, 2], [2, 1], [1, 1]].forEach(([nx, nz], layer) => {
      for (let i = 0; i < nx; i++)
        for (let j = 0; j < nz; j++) bars.push(at((i - (nx - 1) / 2) * 0.27, 0.045 + layer * 0.085, (j - (nz - 1) / 2) * 0.14, 0, (layer % 2) * 0.08, 0))
    })
    // Loose coins spilling round it
    const coins: THREE.Matrix4[] = []
    for (let i = 0; i < 70; i++) {
      const a = rnd() * Math.PI * 2
      const r = 0.45 + rnd() * 0.5
      coins.push(at(Math.cos(a) * r, 0.006 + rnd() * 0.04, Math.sin(a) * r * 0.7 + 0.1, (rnd() - 0.5) * 0.6, rnd() * 3, (rnd() - 0.5) * 0.6))
    }
    // Banknote bundles, some piled up
    const stacks: THREE.Matrix4[] = []
    for (let i = 0; i < 16; i++) {
      const side = i % 2 ? 1 : -1
      const x = side * (0.65 + rnd() * 0.35)
      const layer = Math.floor(i / 6)
      stacks.push(at(x, 0.03 + layer * 0.06, (rnd() - 0.3) * 0.6, 0, rnd() * 1.2 - 0.6, 0))
    }
    return { bars, coins, stacks, sign: signTexture() }
  }, [])
  const inst = (list: THREE.Matrix4[]) => (mesh: THREE.InstancedMesh | null) => {
    if (!mesh) return
    list.forEach((mm, i) => mesh.setMatrixAt(i, mm))
    mesh.instanceMatrix.needsUpdate = true
    mesh.computeBoundingSphere()
  }
  return (
    <group position={spot.pos} rotation-y={spot.yaw}>
      <instancedMesh ref={inst(bars)} args={[undefined, GOLD, bars.length]} castShadow>
        <boxGeometry args={[0.25, 0.08, 0.12]} />
      </instancedMesh>
      <instancedMesh ref={inst(coins)} args={[undefined, GOLD, coins.length]}>
        <cylinderGeometry args={[0.035, 0.035, 0.008, 12]} />
      </instancedMesh>
      <instancedMesh ref={inst(stacks)} args={[undefined, NOTES, stacks.length]}>
        <boxGeometry args={[0.16, 0.06, 0.08]} />
      </instancedMesh>
      <instancedMesh ref={inst(stacks)} args={[undefined, BAND, stacks.length]} scale={[0.25, 1.02, 1.03]}>
        <boxGeometry args={[0.16, 0.06, 0.08]} />
      </instancedMesh>
      {/* Sign on a post behind the pile */}
      <group position={[0, 0, -0.75]}>
        <mesh position={[0, 0.55, 0]}>
          <boxGeometry args={[0.07, 1.1, 0.07]} />
          <meshStandardMaterial color="#5b3a1e" roughness={0.8} />
        </mesh>
        <mesh position={[0, 1.25, 0.045]} rotation-z={0.04}>
          <boxGeometry args={[1.1, 0.55, 0.03]} />
          <meshStandardMaterial color="#8a5a2e" roughness={0.8} />
        </mesh>
        <mesh position={[0, 1.25, 0.062]} rotation-z={0.04}>
          <planeGeometry args={[1.04, 0.5]} />
          <meshStandardMaterial map={sign} roughness={0.7} />
        </mesh>
      </group>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[1, 0.2, 0.55]} position={[0, 0.2, -0.15]} />
      </RigidBody>
    </group>
  )
}

export function AdeRoom({ layout }: { layout: AdeLayout }) {
  const { worktable, whiteboard, shelf } = layout
  return (
    <>
      <Doodles spot={layout.doodlesE} seed={11} />
      <Doodles spot={layout.doodlesS} seed={29} />
      <Fridge spot={layout.fridge} />
      <LowTable spot={layout.lowTable} />
      <Treasure spot={layout.treasure} />

      {/* Table along the wall with bags on it */}
      <group position={worktable.pos} rotation-y={worktable.yaw}>
        <mesh position={[0, 0.74, 0]}>
          <boxGeometry args={[2.2, 0.04, 0.7]} />
          <meshStandardMaterial color="#6a4a32" roughness={0.6} />
        </mesh>
        {[-1.02, 1.02].map((x) =>
          [-0.3, 0.3].map((z) => (
            <mesh key={`${x}${z}`} position={[x, 0.37, z]}>
              <boxGeometry args={[0.04, 0.72, 0.04]} />
              <meshStandardMaterial color="#2c2c2c" />
            </mesh>
          )),
        )}
        <mesh position={[-0.5, 0.9, 0]}>
          <boxGeometry args={[0.45, 0.28, 0.3]} />
          <meshStandardMaterial color="#1e1e1e" roughness={0.8} />
        </mesh>
        <mesh position={[0.4, 0.86, 0.05]}>
          <boxGeometry args={[0.55, 0.2, 0.35]} />
          <meshStandardMaterial color="#3b3b3b" roughness={0.8} />
        </mesh>
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider args={[1.1, 0.4, 0.35]} position={[0, 0.4, 0]} />
        </RigidBody>
      </group>

      {/* Whiteboard */}
      <group position={whiteboard.pos} rotation-y={whiteboard.yaw}>
        <mesh position-z={-0.01}>
          <boxGeometry args={[1.3, 1.55, 0.03]} />
          <meshStandardMaterial color="#9aa0a6" metalness={0.5} roughness={0.4} />
        </mesh>
        <mesh position-z={0.01}>
          <planeGeometry args={[1.2, 1.45]} />
          <meshStandardMaterial color="#fbfbf9" roughness={0.25} />
        </mesh>
      </group>

      {/* Grey metal shelf with boxes */}
      <group position={shelf.pos} rotation-y={shelf.yaw}>
        <mesh position={[0, 1, 0]}>
          <boxGeometry args={[0.9, 2, 0.45]} />
          <meshStandardMaterial color="#b8bcc0" metalness={0.4} roughness={0.5} />
        </mesh>
        {[0.45, 0.95, 1.45].map((y, i) => (
          <mesh key={y} position={[(i - 1) * 0.15, y + 0.12, 0.1]}>
            <boxGeometry args={[0.35, 0.22, 0.3]} />
            <meshStandardMaterial color={['#e9e1cf', '#c94a3a', '#f2f2f2'][i]} roughness={0.8} />
          </mesh>
        ))}
        <RigidBody type="fixed" colliders={false}>
          <CuboidCollider args={[0.45, 1, 0.23]} position={[0, 1, 0]} />
        </RigidBody>
      </group>

      {/* Ceiling light panels */}
      {layout.lights.map((p, i) => (
        <mesh key={i} position={p} rotation-x={Math.PI / 2}>
          <planeGeometry args={[1.2, 0.6]} />
          <meshBasicMaterial color="#fffdf5" side={THREE.DoubleSide} />
        </mesh>
      ))}
    </>
  )
}
