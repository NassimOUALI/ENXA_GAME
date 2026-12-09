import { Instance, Instances } from '@react-three/drei'
import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'
import { flagstoneTexture } from './textures'

// ---------------------------------------------------------------------------------------------
// Cafeteria (the game's main shop), from the site photos:
// - the wing east of K (3 levels, the stairs) sits south; the cafeteria takes the space north of it
// - shop = one-storey building against K, door + "Cafétéria" letters facing east
// - covered terrace in front of the shop: grey roof with a red valance on dark posts; red chairs, foosball
// - red-framed glass stair towers: middle of the wing's east wall, and the same on H's south wall
// - wooden lattice pergola north of the wing, stone planters
// Positions are map pixels on ENSA_MAP.png (see the building outline in CampusBuildings.tsx).
// ---------------------------------------------------------------------------------------------
const W = (px: number, py: number) => mapPixelToWorld(px, py)
const Y = CURB_HEIGHT

const SHOP = { x1: 535, x2: 563, y1: 100, y2: 150, height: 3.8 } // cafeteria building (pixels); its east wall is the shop front
const TERRACE = { x1: 563, x2: 603, y1: 98, y2: 150, height: 3.4 } // covered terrace in front (east) of the shop
// Red-framed glass stair towers: attach point = middle of the wall (pixels), facing = which way the glass looks
const STAIR_TOWERS: { px: [number, number]; facing: 'east' | 'south'; width: number; depth: number; height: number }[] = [
  { px: [600, 177], facing: 'east', width: 6, depth: 1.9, height: 12.4 }, // the wing east of K (wing = rect 535,160 - 600,195)
  { px: [238, 540], facing: 'south', width: 6, depth: 1.3, height: 12.4 }, // H, facing the Médiathèque
]
const PERGOLA = { x1: 580, y1: 70, x2: 616, y2: 95, height: 2.7 }
const DOOR = { py: 133, width: 2.2, height: 2.6 } // south part of the shop front (left of the sign, as in the photo)
const SIGN_PY = 120

/** Where the shop counter is: stand here to open the shop (used by the shop UI later). */
export const CAFETERIA_SHOP: [number, number, number] = (() => {
  const [x, z] = W(SHOP.x2, DOOR.py)
  return [x + 1.5, Y, z]
})()

const TABLES: [number, number][] = [
  [574, 108], [592, 110], [575, 141], [593, 140], // terrace
  [591, 84], [606, 86], // pergola
  [618, 140], // out on the paving (photo 2)
]

function canvas(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

function useAssets() {
  return useMemo(() => {
    const std = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
      new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra })

    // Diagonal wooden lattice: weathered red-brown slats with darker edges, transparent gaps
    const lattice = canvas(256, 256, (ctx) => {
      const slats = (color: string, width: number) => {
        ctx.strokeStyle = color
        ctx.lineWidth = width
        for (let i = -256; i <= 512; i += 64) {
          ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 256, 256); ctx.stroke()
          ctx.beginPath(); ctx.moveTo(i, 256); ctx.lineTo(i + 256, 0); ctx.stroke()
        }
      }
      slats('#5a3328', 15)
      slats('#94604d', 10)
    })
    lattice.wrapS = lattice.wrapT = THREE.RepeatWrapping

    const sign = canvas(1024, 192, (ctx) => {
      ctx.fillStyle = '#8e1f2b'
      ctx.font = 'bold 150px "Segoe UI", Arial, sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('Cafétéria', 512, 100)
    })

    // What you see through the open door: drink shelves and a red fridge
    const shop = canvas(256, 320, (ctx) => {
      ctx.fillStyle = '#1b1d20'
      ctx.fillRect(0, 0, 256, 320)
      const bottles = ['#e8a33a', '#d94a2b', '#f4e04d', '#3d8b3d', '#e9e9e9', '#c0392b', '#f39c12']
      for (let shelf = 0; shelf < 5; shelf++) {
        const y = 40 + shelf * 44
        ctx.fillStyle = '#6b6f73'
        ctx.fillRect(10, y + 34, 160, 4)
        for (let x = 14; x < 166; x += 11) {
          ctx.fillStyle = bottles[(x + shelf * 3) % bottles.length]
          ctx.fillRect(x, y + 6, 8, 28)
        }
      }
      ctx.fillStyle = '#c4161c'
      ctx.fillRect(180, 60, 70, 260)
      ctx.fillStyle = '#2b3036'
      ctx.fillRect(188, 72, 54, 170)
    })

    const menu = canvas(128, 256, (ctx) => {
      ctx.fillStyle = '#f6f3ee'
      ctx.fillRect(0, 0, 128, 256)
      for (let y = 12; y < 244; y += 9) {
        ctx.fillStyle = y % 45 < 9 ? '#b3202a' : '#555'
        ctx.fillRect(10, y, y % 45 < 9 ? 50 : 70 + ((y * 7) % 30), 3)
      }
    })

    // Stair tower glass: dark panes in a 2 x N grid
    const towerGlass = canvas(128, 256, (ctx) => {
      ctx.fillStyle = '#1e2429'
      ctx.fillRect(0, 0, 128, 256)
      ctx.fillStyle = 'rgba(160,180,195,0.18)'
      ctx.fillRect(8, 6, 52, 240)
      ctx.fillStyle = '#3a4046'
      ctx.fillRect(62, 0, 4, 256)
      for (let y = 0; y < 256; y += 32) ctx.fillRect(0, y, 128, 3)
    })
    towerGlass.wrapT = THREE.RepeatWrapping

    // One red plastic chair (seat + back), grey legs, round white table
    const chair = mergeGeometries([
      new THREE.BoxGeometry(0.46, 0.05, 0.44).translate(0, 0.45, 0),
      new THREE.BoxGeometry(0.46, 0.36, 0.05).rotateX(-0.15).translate(0, 0.66, -0.21),
      new THREE.BoxGeometry(0.05, 0.05, 0.4).translate(-0.23, 0.62, 0),
      new THREE.BoxGeometry(0.05, 0.05, 0.4).translate(0.23, 0.62, 0),
    ])!
    const legs = mergeGeometries(
      [[-0.2, -0.18], [0.2, -0.18], [-0.2, 0.18], [0.2, 0.18]].map(([x, z]) =>
        new THREE.CylinderGeometry(0.015, 0.015, 0.45, 6).translate(x, 0.225, z),
      ),
    )!
    const table = mergeGeometries([
      new THREE.CylinderGeometry(0.42, 0.42, 0.03, 20).translate(0, 0.73, 0),
      new THREE.CylinderGeometry(0.035, 0.035, 0.72, 8).translate(0, 0.36, 0),
      new THREE.CylinderGeometry(0.25, 0.28, 0.03, 16).translate(0, 0.015, 0),
    ])!

    const chairs: { position: [number, number, number]; rotation: number }[] = []
    const tables = TABLES.map(([px, py], i) => {
      const [x, z] = W(px, py)
      for (let k = 0; k < 4; k++) {
        if ((i + k) % 5 === 4) continue // a missing chair here and there
        const a = (k / 4) * Math.PI * 2 + i * 0.4
        const cx = x + Math.cos(a) * 0.8
        const cz = z + Math.sin(a) * 0.8
        chairs.push({ position: [cx, Y, cz], rotation: Math.atan2(x - cx, z - cz) + (((i * 7 + k * 3) % 5) - 2) * 0.1 })
      }
      return [x, Y, z] as [number, number, number]
    })

    return {
      m: {
        wood: std('#7f4f3f', { roughness: 0.95 }),
        woodRoof: std('#8e5a4a', { roughness: 0.95, flatShading: true }),
        olive: std('#8a9a68', { roughness: 0.9, flatShading: true }),
        oliveTrunk: std('#7a6a55'),
        post: std('#3b3430', { roughness: 0.6 }),
        roof: std('#7d8286', { metalness: 0.3, roughness: 0.6 }),
        red: std('#c4161c', { roughness: 0.6, emissive: '#c4161c', emissiveIntensity: 0.2 }),
        valance: std('#b3202a', { roughness: 0.9, side: THREE.DoubleSide }),
        plastic: std('#d4171e', { roughness: 0.45 }),
        metal: std('#b8bcc0', { metalness: 0.7, roughness: 0.35 }),
        white: std('#f2f2ef'),
        concrete: std('#c9c2b6'),
        doorFrame: std('#222426', { metalness: 0.4, roughness: 0.4 }),
        lattice: new THREE.MeshStandardMaterial({ map: lattice, alphaTest: 0.5, transparent: false, side: THREE.DoubleSide, roughness: 0.9 }),
        sign: new THREE.MeshStandardMaterial({ map: sign, transparent: true, roughness: 0.6 }),
        shop: new THREE.MeshStandardMaterial({ map: shop, emissive: '#ffffff', emissiveMap: shop, emissiveIntensity: 0.35 }),
        menu: new THREE.MeshStandardMaterial({ map: menu, roughness: 0.7 }),
        towerGlass: new THREE.MeshStandardMaterial({ map: towerGlass, metalness: 0.6, roughness: 0.15 }),
        planter: new THREE.MeshStandardMaterial({ map: flagstoneTexture(1.2), roughness: 0.95 }),
        foosTop: std('#2f8a5a'),
        bush: std('#4f7d2c'),
      },
      lattice,
      chair,
      legs,
      table,
      chairs,
      tables,
    }
  }, [])
}

/** Box helper: centre (x, y, z) and size, in metres. */
function Box({ at, size, material, cast = true }: { at: [number, number, number]; size: [number, number, number]; material: THREE.Material; cast?: boolean }) {
  return (
    <mesh position={at} material={material} castShadow={cast} receiveShadow>
      <boxGeometry args={size} />
    </mesh>
  )
}

function Terrace({ m }: { m: ReturnType<typeof useAssets>['m'] }) {
  const [x1, z1] = W(TERRACE.x1, TERRACE.y1)
  const [x2, z2] = W(TERRACE.x2, TERRACE.y2)
  const [sx1, sz1] = W(SHOP.x1, SHOP.y1)
  const [sx2, sz2] = W(SHOP.x2, SHOP.y2)
  const w = x2 - x1
  const d = z2 - z1
  const h = TERRACE.height
  // Posts along the open east edge, and one on the north edge
  const posts: [number, number][] = [
    ...[0, 0.33, 0.66, 1].map((t) => [x2 - 0.2, z1 + 0.2 + (d - 0.4) * t] as [number, number]),
    [x1 + w * 0.5, z1 + 0.2],
  ]
  return (
    <>
      <Box at={[(x1 + x2) / 2, Y + h + 0.08, (z1 + z2) / 2]} size={[w, 0.16, d]} material={m.roof} />
      {/* Red fabric valance on the open sides */}
      <Box at={[x2, Y + h - 0.2, (z1 + z2) / 2]} size={[0.03, 0.45, d + 0.04]} material={m.valance} />
      <Box at={[(x1 + x2) / 2, Y + h - 0.2, z1]} size={[w, 0.45, 0.03]} material={m.valance} />
      <Box at={[(x1 + x2) / 2, Y + h - 0.2, z2]} size={[w, 0.45, 0.03]} material={m.valance} />
      <RigidBody type="fixed" colliders={false}>
        {/* Cafeteria building: one storey, a little taller than the terrace roof */}
        <Box at={[(sx1 + sx2) / 2, Y + SHOP.height / 2, (sz1 + sz2) / 2]} size={[sx2 - sx1, SHOP.height, sz2 - sz1]} material={m.white} />
        <Box at={[(sx1 + sx2) / 2, Y + SHOP.height + 0.15, (sz1 + sz2) / 2]} size={[sx2 - sx1 + 0.3, 0.3, sz2 - sz1 + 0.3]} material={m.red} />
        <CuboidCollider args={[(sx2 - sx1) / 2, SHOP.height / 2, (sz2 - sz1) / 2]} position={[(sx1 + sx2) / 2, Y + SHOP.height / 2, (sz1 + sz2) / 2]} />
        {posts.map(([x, z], i) => (
          <group key={i}>
            <Box at={[x, Y + h / 2, z]} size={[0.16, h, 0.16]} material={m.post} />
            <CuboidCollider args={[0.08, h / 2, 0.08]} position={[x, Y + h / 2, z]} />
          </group>
        ))}
      </RigidBody>
    </>
  )
}

function ShopFront({ m }: { m: ReturnType<typeof useAssets>['m'] }) {
  // Local frame: wall plane z = 0, facing +z; turned a quarter so +z points east. Local +x = north.
  const [wx, doorZ] = W(SHOP.x2, DOOR.py)
  const [, signZ] = W(SHOP.x2, SIGN_PY)
  const dx = 0 // door at the group origin
  const sx = doorZ - signZ // sign is north of the door = local +x
  const z = 0.02
  return (
    <group position={[wx, 0, doorZ]} rotation-y={Math.PI / 2}>
      {/* Step in front of the door */}
      <Box at={[dx, Y + 0.07, z + 0.45]} size={[DOOR.width + 1.2, 0.14, 0.9]} material={m.concrete} cast={false} />
      {/* Door opening: frame + the lit shop interior */}
      <Box at={[dx, Y + DOOR.height / 2, z]} size={[DOOR.width + 0.24, DOOR.height + 0.12, 0.04]} material={m.doorFrame} />
      <mesh position={[dx, Y + DOOR.height / 2, z + 0.025]} material={m.shop}>
        <planeGeometry args={[DOOR.width, DOOR.height]} />
      </mesh>
      {/* Open door leaf (hinged on the sign side) with the menu board */}
      <group position={[dx + DOOR.width / 2, Y, z + 0.05]} rotation-y={1.3}>
        <Box at={[-0.55, DOOR.height / 2, 0]} size={[1.1, DOOR.height, 0.05]} material={m.doorFrame} />
        <mesh position={[-0.55, DOOR.height * 0.6, 0.03]} material={m.menu}>
          <planeGeometry args={[0.8, 1.4]} />
        </mesh>
      </group>
      {/* "Cafétéria" letters */}
      <mesh position={[sx, Y + 2.6, z + 0.03]} material={m.sign}>
        <planeGeometry args={[3.6, 0.68]} />
      </mesh>
    </group>
  )
}

function StairTower({ m, t }: { m: ReturnType<typeof useAssets>['m']; t: (typeof STAIR_TOWERS)[number] }) {
  // Built facing +x, then turned to face the wall's outside direction
  const [ax, az] = W(...t.px)
  const rot = t.facing === 'east' ? 0 : -Math.PI / 2
  const out: [number, number] = t.facing === 'east' ? [1, 0] : [0, 1]
  const h = t.height
  const glass = useMemo(() => {
    const g = new THREE.PlaneGeometry(t.width - 1.0, h - 1.4)
    const uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * ((h - 1.4) / 3.2)) // pane rows
    return g
  }, [t.width, h])
  return (
    <group position={[ax + (out[0] * t.depth) / 2, Y, az + (out[1] * t.depth) / 2]} rotation-y={rot}>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[t.depth / 2, h / 2, t.width / 2]} position={[0, h / 2, 0]} />
      </RigidBody>
      <Box at={[0, h / 2, 0]} size={[t.depth, h, t.width]} material={m.red} />
      <mesh geometry={glass} position={[t.depth / 2 + 0.02, (h - 1.4) / 2 + 0.3, 0]} rotation-y={Math.PI / 2} material={m.towerGlass} />
    </group>
  )
}

/** Wooden lattice pergola (photo 3): hipped wooden roof, lattice band under it all round,
 *  framed lattice walls on the north and east sides, open toward the cafeteria and the west. */
function Pergola({ m, lattice }: { m: ReturnType<typeof useAssets>['m']; lattice: THREE.Texture }) {
  const [x1, z1] = W(PERGOLA.x1, PERGOLA.y1)
  const [x2, z2] = W(PERGOLA.x2, PERGOLA.y2)
  const w = x2 - x1
  const d = z2 - z1
  const h = PERGOLA.height
  const cx = (x1 + x2) / 2
  const cz = (z1 + z2) / 2
  const FRIEZE = 0.6 // lattice band under the roof
  const RAIL = h - FRIEZE // mid rail between the band and the wall panels
  const makeMat = (rw: number, rh: number) => {
    const t = lattice.clone()
    t.repeat.set(rw / 0.9, rh / 0.9)
    t.needsUpdate = true
    return new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95 })
  }
  const mats = useMemo(
    () => ({ bandW: makeMat(w, FRIEZE), bandD: makeMat(d, FRIEZE), wallW: makeMat(w / 3, RAIL - 0.15), wallD: makeMat(d / 2, RAIL - 0.15) }),
    [lattice, w, d, h],
  )
  const xs = [x1, x1 + w / 3, x1 + (2 * w) / 3, x2] // posts every third along the long sides
  const zs = [z1, cz, z2]
  const posts: [number, number][] = [...xs.flatMap((x) => [[x, z1], [x, z2]] as [number, number][]), [x1, cz], [x2, cz]]
  const plane = (pos: [number, number, number], rotY: number, size: [number, number], mat: THREE.Material, key: string) => (
    <mesh key={key} position={pos} rotation-y={rotY} material={mat} castShadow>
      <planeGeometry args={size} />
    </mesh>
  )
  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        {posts.map(([x, z], i) => (
          <group key={i}>
            <Box at={[x, Y + h / 2, z]} size={[0.2, h, 0.2]} material={m.wood} />
            <CuboidCollider args={[0.1, h / 2, 0.1]} position={[x, Y + h / 2, z]} />
          </group>
        ))}
        {/* Wall colliders on the closed sides */}
        <CuboidCollider args={[w / 2, RAIL / 2, 0.05]} position={[cx, Y + RAIL / 2, z1]} />
        <CuboidCollider args={[0.05, RAIL / 2, d / 2]} position={[x2, Y + RAIL / 2, cz]} />
      </RigidBody>

      {/* Top beams and mid rails, all round */}
      {[h, RAIL].map((y, k) => (
        <group key={k}>
          <Box at={[cx, Y + y, z1]} size={[w + 0.3, k ? 0.12 : 0.22, 0.14]} material={m.wood} />
          <Box at={[cx, Y + y, z2]} size={[w + 0.3, k ? 0.12 : 0.22, 0.14]} material={m.wood} />
          <Box at={[x1, Y + y, cz]} size={[0.14, k ? 0.12 : 0.22, d + 0.3]} material={m.wood} />
          <Box at={[x2, Y + y, cz]} size={[0.14, k ? 0.12 : 0.22, d + 0.3]} material={m.wood} />
        </group>
      ))}

      {/* Lattice band under the roof, all four sides */}
      {plane([cx, Y + RAIL + FRIEZE / 2, z1], 0, [w, FRIEZE], mats.bandW, 'bn')}
      {plane([cx, Y + RAIL + FRIEZE / 2, z2], 0, [w, FRIEZE], mats.bandW, 'bs')}
      {plane([x1, Y + RAIL + FRIEZE / 2, cz], Math.PI / 2, [d, FRIEZE], mats.bandD, 'bw')}
      {plane([x2, Y + RAIL + FRIEZE / 2, cz], Math.PI / 2, [d, FRIEZE], mats.bandD, 'be')}

      {/* Framed lattice wall panels: north side (3 panels) and east side (2 panels), lifted off the ground */}
      {[0, 1, 2].map((i) => plane([x1 + (w / 3) * (i + 0.5), Y + 0.15 + (RAIL - 0.15) / 2, z1], 0, [w / 3 - 0.2, RAIL - 0.15], mats.wallW, `wn${i}`))}
      {[0, 1].map((i) => plane([x2, Y + 0.15 + (RAIL - 0.15) / 2, zs[0] + (d / 2) * (i + 0.5)], Math.PI / 2, [d / 2 - 0.2, RAIL - 0.15], mats.wallD, `we${i}`))}
      <Box at={[cx, Y + 0.1, z1]} size={[w, 0.1, 0.1]} material={m.wood} />
      <Box at={[x2, Y + 0.1, cz]} size={[0.1, 0.1, d]} material={m.wood} />

      {/* Low hipped wooden roof */}
      <mesh position={[cx, Y + h + 0.11 + 0.45, cz]} rotation-y={Math.PI / 4} scale={[(w + 0.7) / Math.SQRT2, 0.9, (d + 0.7) / Math.SQRT2]} material={m.woodRoof} castShadow receiveShadow>
        <coneGeometry args={[1, 1, 4, 1]} />
      </mesh>
    </>
  )
}

/** Olive tree (photo 3): short twisted grey trunk, wide grey-green crown. */
function OliveTree({ m, px }: { m: ReturnType<typeof useAssets>['m']; px: [number, number] }) {
  const [x, z] = W(...px)
  const blobs: [number, number, number, number][] = [
    [0, 3.6, 0, 2.2], [1.4, 3.3, 0.6, 1.6], [-1.3, 3.4, -0.4, 1.7], [0.3, 4.4, -1.1, 1.5], [-0.4, 3.2, 1.3, 1.4],
  ]
  return (
    <group position={[x, Y, z]}>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[0.2, 1.2, 0.2]} position={[0, 1.2, 0]} />
      </RigidBody>
      <mesh position={[0, 1.3, 0]} rotation-z={0.12} material={m.oliveTrunk} castShadow>
        <cylinderGeometry args={[0.16, 0.26, 2.6, 7]} />
      </mesh>
      <mesh position={[0.35, 2.4, 0]} rotation-z={-0.6} material={m.oliveTrunk} castShadow>
        <cylinderGeometry args={[0.08, 0.13, 1.4, 6]} />
      </mesh>
      {blobs.map(([bx, by, bz, r], i) => (
        <mesh key={i} position={[bx, by, bz]} scale={[1, 0.7, 1]} material={m.olive} castShadow>
          <icosahedronGeometry args={[r, 1]} />
        </mesh>
      ))}
    </group>
  )
}

function Foosball({ m }: { m: ReturnType<typeof useAssets>['m'] }) {
  const [x, z] = W(588, 128)
  const rods = Array.from({ length: 8 }, (_, i) => -0.56 + i * 0.16)
  return (
    <group position={[x, Y, z]}>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[0.75, 0.45, 0.4]} position={[0, 0.45, 0]} />
      </RigidBody>
      <Box at={[0, 0.72, 0]} size={[1.4, 0.26, 0.76]} material={m.white} />
      <Box at={[0, 0.86, 0]} size={[1.3, 0.02, 0.66]} material={m.foosTop} cast={false} />
      {[[-0.6, -0.3], [0.6, -0.3], [-0.6, 0.3], [0.6, 0.3]].map(([lx, lz], i) => (
        <Box key={i} at={[lx, 0.3, lz]} size={[0.08, 0.6, 0.08]} material={m.white} />
      ))}
      {rods.map((rx, i) => (
        <group key={i}>
          <mesh position={[rx, 0.92, 0]} rotation-x={Math.PI / 2} material={m.metal}>
            <cylinderGeometry args={[0.012, 0.012, 1.1, 6]} />
          </mesh>
          <mesh position={[rx, 0.92, i % 2 ? 0.6 : -0.6]} rotation-x={Math.PI / 2} material={m.post}>
            <cylinderGeometry args={[0.03, 0.03, 0.14, 8]} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

function Planters({ m }: { m: ReturnType<typeof useAssets>['m'] }) {
  const spots: [number, number][] = [[626, 99], [637, 99], [648, 99], [626, 72]]
  return (
    <RigidBody type="fixed" colliders={false}>
      {spots.map(([px, py], i) => {
        const [x, z] = W(px, py)
        return (
          <group key={i}>
            <Box at={[x, Y + 0.35, z]} size={[1.3, 0.7, 1.3]} material={m.planter} />
            <mesh position={[x, Y + 1.05, z]} scale={[1, 0.9, 1]} material={m.bush} castShadow>
              <icosahedronGeometry args={[0.55, 1]} />
            </mesh>
            <CuboidCollider args={[0.65, 0.35, 0.65]} position={[x, Y + 0.35, z]} />
          </group>
        )
      })}
    </RigidBody>
  )
}

export function Cafeteria() {
  const a = useAssets()
  const { m } = a
  return (
    <>
      <ShopFront m={m} />
      <Terrace m={m} />
      {STAIR_TOWERS.map((t, i) => (
        <StairTower key={i} m={m} t={t} />
      ))}
      <Pergola m={m} lattice={a.lattice} />
      <OliveTree m={m} px={[640, 82]} />
      <Foosball m={m} />
      <Planters m={m} />

      <Instances limit={a.chairs.length} geometry={a.chair} material={m.plastic} castShadow>
        {a.chairs.map((c, i) => (
          <Instance key={i} position={c.position} rotation-y={c.rotation} />
        ))}
      </Instances>
      <Instances limit={a.chairs.length} geometry={a.legs} material={m.metal}>
        {a.chairs.map((c, i) => (
          <Instance key={i} position={c.position} rotation-y={c.rotation} />
        ))}
      </Instances>
      <Instances limit={a.tables.length} geometry={a.table} material={m.white} castShadow>
        {a.tables.map((p, i) => (
          <Instance key={i} position={p} />
        ))}
      </Instances>
    </>
  )
}
