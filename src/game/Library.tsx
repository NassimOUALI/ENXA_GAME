import { Html, Instance, Instances } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { CuboidCollider, CylinderCollider, RigidBody } from '@react-three/rapier'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { useComputer } from './computer'
import { playerPosition } from './Player'
import { TravelZone } from './TravelZone'
import { LIBRARY_EXIT_MARKER, TO_CAMPUS } from './travel'

// ---------------------------------------------------------------------------------------------
// Médiathèque reading room: a separate map (own coordinates, floor at y = 0), loaded only when the
// player goes in. From the photos:
// - white walls, high white ceiling with a lower band round the edge, square grilles, light strips
// - plain white round columns
// - one long wall of windows behind continuous patterned curtains with a pleated valance;
//   high curtained windows over grey metal shelving at the far end
// - long rows of light-topped tables on dark metal frames, reddish-brown chairs, terrazzo floor
// - entrance: a big opening in the white wall onto a glazed recess with dark frames, glass door on
//   the right, red lounge chairs
// Room: x -15..15 (entrance recess on the east, x 15..18), z -10..10. Arrival is in travel.ts.
// ---------------------------------------------------------------------------------------------
const ROOM = { width: 30, depth: 20, height: 6.5 }
const HW = ROOM.width / 2
const HD = ROOM.depth / 2
const SOFFIT = { width: 2.2, y: 5.6 } // lower ceiling band round the edge
const RECESS = { x2: 18, z1: -4, z2: 4, height: 3.4 } // glazed entrance recess
const DOOR = { z: 2.1, width: 2.2, height: 2.5 }
const TABLE = { length: 4.8, width: 1.0, height: 0.76 }
const TABLE_X = [-10.6, -4.3, 2.0]
const TABLE_Z = [-7.0, 0, 7.0]
const COLUMN_X = [-12, -6, 0, 6, 12]
const COLUMN_Z = [-3.8, 3.8]
const COLUMN_R = 0.33
const CURTAIN = { y1: 0.9, y2: SOFFIT.y - 0.05 }
const HIGH_WINDOWS = { y1: 2.6, y2: SOFFIT.y - 0.05, z: [-7.2, -2.4, 2.4, 7.2], width: 4.0 }

function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d')!)
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** Plane with vertical folds (real geometry, so the light shows the pleats). */
function foldedPlane(width: number, height: number, period: number, amp: number) {
  const g = new THREE.PlaneGeometry(width, height, Math.ceil(width / (period / 6)), 1)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) / period) * Math.PI * 2) * amp)
  g.computeVertexNormals()
  return g
}

function useAssets() {
  return useMemo(() => {
    const std = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
      new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra })

    // Terrazzo: beige with grey and dark chips
    const terrazzo = canvasTex(512, 512, (ctx) => {
      ctx.fillStyle = '#cfc6b6'
      ctx.fillRect(0, 0, 512, 512)
      const chips = ['#b3aa9a', '#e3dccf', '#8f877a', '#a49b8b', '#6f685e', '#ece6da']
      for (let i = 0; i < 9000; i++) {
        ctx.fillStyle = chips[i % chips.length]
        const s = 1 + Math.random() * (i % 7 === 0 ? 5 : 2.5)
        ctx.beginPath()
        ctx.ellipse(Math.random() * 512, Math.random() * 512, s, s * (0.5 + Math.random() * 0.5), Math.random() * 3, 0, Math.PI * 2)
        ctx.fill()
      }
    })
    terrazzo.repeat.set(ROOM.width / 2.5, ROOM.depth / 2.5)

    // Curtain fabric: white with soft grey swirls
    const fabric = canvasTex(256, 256, (ctx) => {
      ctx.fillStyle = '#f4f3ef'
      ctx.fillRect(0, 0, 256, 256)
      ctx.strokeStyle = 'rgba(140,140,135,0.45)'
      ctx.lineWidth = 3
      for (const [x, y] of [[64, 64], [192, 192], [192, 64], [64, 192]]) {
        ctx.beginPath()
        for (let t = 0; t < 14; t += 0.1) {
          const r = 4 + t * 3.2
          ctx.lineTo(x + Math.cos(t) * r * 0.8, y + Math.sin(t) * r)
        }
        ctx.stroke()
      }
    })
    const valanceAlpha = canvasTex(256, 64, (ctx) => {
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, 256, 64)
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, 256, 34)
      for (let x = 0; x < 256; x += 64) {
        ctx.beginPath()
        ctx.ellipse(x + 32, 34, 32, 26, 0, 0, Math.PI)
        ctx.fill()
      }
    }, false)
    valanceAlpha.repeat.set(ROOM.width / 1.2, 1)
    const grille = canvasTex(64, 64, (ctx) => {
      ctx.fillStyle = '#c9cbcc'
      ctx.fillRect(0, 0, 64, 64)
      ctx.fillStyle = '#6d7174'
      for (let i = 6; i < 58; i += 6) for (let j = 6; j < 58; j += 6) ctx.fillRect(i, j, 4, 4)
      ctx.strokeStyle = '#e4e5e6'
      ctx.lineWidth = 4
      ctx.strokeRect(2, 2, 60, 60)
    })

    // Furniture geometry (merged, instanced)
    const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)
    const L = TABLE.length
    const W = TABLE.width
    const legH = TABLE.height - 0.05
    const tableFrame = mergeGeometries([
      ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => box(0.05, legH, 0.05, sx * (L / 2 - 0.08), legH / 2, sz * (W / 2 - 0.08)))),
      // middle legs where two tables meet
      box(0.05, legH, 0.05, 0, legH / 2, -(W / 2 - 0.08)),
      box(0.05, legH, 0.05, 0, legH / 2, W / 2 - 0.08),
      // dark apron round the top
      box(L, 0.08, 0.03, 0, TABLE.height - 0.09, -(W / 2 - 0.02)),
      box(L, 0.08, 0.03, 0, TABLE.height - 0.09, W / 2 - 0.02),
      box(0.03, 0.08, W, -(L / 2 - 0.02), TABLE.height - 0.09, 0),
      box(0.03, 0.08, W, L / 2 - 0.02, TABLE.height - 0.09, 0),
    ])!
    const tableTop = box(L, 0.035, W, 0, TABLE.height - 0.0175, 0)
    const chairSeat = mergeGeometries([box(0.44, 0.03, 0.42, 0, 0.46, 0), box(0.42, 0.3, 0.025, 0, 0.78, -0.22)])!
    const chairFrame = mergeGeometries([
      ...[[-0.2, -0.19], [0.2, -0.19], [-0.2, 0.19], [0.2, 0.19]].map(([x, z]) => box(0.022, 0.45, 0.022, x, 0.225, z)),
      box(0.022, 0.5, 0.022, -0.2, 0.7, -0.2),
      box(0.022, 0.5, 0.022, 0.2, 0.7, -0.2),
      box(0.42, 0.02, 0.02, 0, 0.2, -0.19),
    ])!
    // Grey steel shelving unit, 1 m wide, open front facing +z
    const shelfUnit = mergeGeometries([
      box(0.03, 2.0, 0.4, -0.5, 1.0, 0),
      box(0.03, 2.0, 0.4, 0.5, 1.0, 0),
      box(1.0, 2.0, 0.015, 0, 1.0, -0.195),
      ...[0.08, 0.5, 0.92, 1.34, 1.76, 1.99].map((y) => box(1.0, 0.025, 0.4, 0, y, 0)),
    ])!
    const armchair = mergeGeometries([
      box(0.8, 0.42, 0.78, 0, 0.21, 0),
      box(0.8, 0.45, 0.16, 0, 0.62, -0.31),
      box(0.14, 0.24, 0.78, -0.33, 0.54, 0),
      box(0.14, 0.24, 0.78, 0.33, 0.54, 0),
    ])!

    return {
      m: {
        floor: new THREE.MeshStandardMaterial({ map: terrazzo, roughness: 0.4 }),
        wall: std('#f1efea'),
        ceiling: std('#f5f4f0'),
        column: std('#f3f2ee', { roughness: 0.6 }),
        tableTop: std('#ddd0ae', { roughness: 0.5 }),
        darkMetal: std('#3f4347', { metalness: 0.6, roughness: 0.45 }),
        chair: std('#7d3726', { roughness: 0.55 }),
        fabricChair: std('#8c3a29', { roughness: 0.9 }),
        steel: std('#7d8286', { metalness: 0.55, roughness: 0.45 }),
        mullion: std('#2f3437', { metalness: 0.4, roughness: 0.5 }),
        daylight: new THREE.MeshBasicMaterial({ color: '#f3f8ff' }),
        outside: new THREE.MeshBasicMaterial({ color: '#bfd3c2' }),
        glass: new THREE.MeshStandardMaterial({ color: '#c8d8e0', transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide }),
        light: new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fff8ea', emissiveIntensity: 1.3 }),
        grille: new THREE.MeshStandardMaterial({ map: grille }),
        curtain: new THREE.MeshStandardMaterial({ map: fabric, emissive: '#fffdf6', emissiveIntensity: 0.35, emissiveMap: fabric, transparent: true, opacity: 0.9, side: THREE.DoubleSide, roughness: 1 }),
        valance: new THREE.MeshStandardMaterial({ color: '#9da1a3', alphaMap: valanceAlpha, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9 }),
        laptop: std('#1c1e21', { metalness: 0.5, roughness: 0.35 }),
        screen: new THREE.MeshStandardMaterial({ color: '#0d1014', emissive: '#1c2a3a', emissiveIntensity: 0.6, roughness: 0.15 }),
        exitSign: new THREE.MeshStandardMaterial({
          map: canvasTex(256, 96, (ctx) => {
            ctx.fillStyle = '#1e8a3e'
            ctx.fillRect(0, 0, 256, 96)
            ctx.fillStyle = '#ffffff'
            ctx.font = 'bold 54px "Segoe UI", Arial, sans-serif'
            ctx.textAlign = 'center'
            ctx.textBaseline = 'middle'
            ctx.fillText('SORTIE', 128, 50)
          }),
          emissive: '#ffffff',
          emissiveIntensity: 0.25,
        }),
      },
      fabric,
      tableFrame,
      tableTop,
      chairSeat,
      chairFrame,
      shelfUnit,
      armchair,
    }
  }, [])
}

type Assets = ReturnType<typeof useAssets>
type M = Assets['m']

function Wall({ m, w, h, position, rotationY = 0 }: { m: M; w: number; h: number; position: [number, number, number]; rotationY?: number }) {
  return (
    <mesh position={position} rotation-y={rotationY} material={m.wall} receiveShadow>
      <planeGeometry args={[w, h]} />
    </mesh>
  )
}

function Shell({ m }: { m: M }) {
  const H = ROOM.height
  const sideLen = HD + RECESS.z1 // wall length either side of the recess opening (6 m)
  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[HW + 1.5, 0.1, HD]} position={[1.5, -0.1, 0]} />
        <CuboidCollider args={[HW + 1.5, 0.15, HD]} position={[1.5, H + 0.15, 0]} />
        <CuboidCollider args={[HW, H / 2, 0.15]} position={[0, H / 2, -HD - 0.15]} />
        <CuboidCollider args={[HW, H / 2, 0.15]} position={[0, H / 2, HD + 0.15]} />
        <CuboidCollider args={[0.15, H / 2, HD]} position={[-HW - 0.15, H / 2, 0]} />
        {/* East wall with the recess opening, and the recess itself */}
        <CuboidCollider args={[0.15, H / 2, sideLen / 2]} position={[HW + 0.15, H / 2, -HD + sideLen / 2]} />
        <CuboidCollider args={[0.15, H / 2, sideLen / 2]} position={[HW + 0.15, H / 2, HD - sideLen / 2]} />
        <CuboidCollider args={[0.15, (H - RECESS.height) / 2, 4]} position={[HW + 0.15, (H + RECESS.height) / 2, 0]} />
        <CuboidCollider args={[0.1, RECESS.height / 2, 4]} position={[RECESS.x2 + 0.1, RECESS.height / 2, 0]} />
        <CuboidCollider args={[1.5, RECESS.height / 2, 0.1]} position={[HW + 1.5, RECESS.height / 2, RECESS.z1 - 0.1]} />
        <CuboidCollider args={[1.5, RECESS.height / 2, 0.1]} position={[HW + 1.5, RECESS.height / 2, RECESS.z2 + 0.1]} />
      </RigidBody>

      {/* Terrazzo floor (room + recess) */}
      <mesh rotation-x={-Math.PI / 2} material={m.floor} receiveShadow>
        <planeGeometry args={[ROOM.width, ROOM.depth]} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[HW + 1.5, 0.001, 0]} material={m.floor} receiveShadow>
        <planeGeometry args={[3, RECESS.z2 - RECESS.z1]} />
      </mesh>

      {/* Walls */}
      <Wall m={m} w={ROOM.width} h={H} position={[0, H / 2, -HD]} />
      <Wall m={m} w={ROOM.width} h={H} position={[0, H / 2, HD]} rotationY={Math.PI} />
      <Wall m={m} w={ROOM.depth} h={H} position={[-HW, H / 2, 0]} rotationY={Math.PI / 2} />
      <Wall m={m} w={sideLen} h={H} position={[HW, H / 2, -HD + sideLen / 2]} rotationY={-Math.PI / 2} />
      <Wall m={m} w={sideLen} h={H} position={[HW, H / 2, HD - sideLen / 2]} rotationY={-Math.PI / 2} />
      <Wall m={m} w={8} h={H - RECESS.height} position={[HW, (H + RECESS.height) / 2, 0]} rotationY={-Math.PI / 2} />

      {/* Ceiling: high centre, lower band round the edge with a light strip on its inner edge */}
      <mesh position={[0, H, 0]} rotation-x={Math.PI / 2} material={m.ceiling}>
        <planeGeometry args={[ROOM.width, ROOM.depth]} />
      </mesh>
      {[
        [0, -HD + SOFFIT.width / 2, ROOM.width, SOFFIT.width],
        [0, HD - SOFFIT.width / 2, ROOM.width, SOFFIT.width],
        [-HW + SOFFIT.width / 2, 0, SOFFIT.width, ROOM.depth - SOFFIT.width * 2],
        [HW - SOFFIT.width / 2, 0, SOFFIT.width, ROOM.depth - SOFFIT.width * 2],
      ].map(([x, z, w, d], i) => (
        <mesh key={i} position={[x, (SOFFIT.y + H) / 2, z]} material={m.ceiling}>
          <boxGeometry args={[w, H - SOFFIT.y, d]} />
        </mesh>
      ))}
      {[
        [0, -HD + SOFFIT.width, ROOM.width - SOFFIT.width * 2, 0.06],
        [0, HD - SOFFIT.width, ROOM.width - SOFFIT.width * 2, 0.06],
        [-HW + SOFFIT.width, 0, 0.06, ROOM.depth - SOFFIT.width * 2],
        [HW - SOFFIT.width, 0, 0.06, ROOM.depth - SOFFIT.width * 2],
      ].map(([x, z, w, d], i) => (
        <mesh key={`s${i}`} position={[x, SOFFIT.y + 0.04, z]} material={m.light}>
          <boxGeometry args={[w, 0.05, d]} />
        </mesh>
      ))}
    </>
  )
}

function CeilingFixtures({ m }: { m: M }) {
  const grilles: [number, number][] = []
  for (let x = -10.5; x <= 10.5; x += 3.5) for (const z of [-5.5, -1.8, 1.8, 5.5]) grilles.push([x, z])
  const strips: [number, number, number][] = [] // x, z, y
  for (let x = -12; x <= 12; x += 4) strips.push([x, -HD + 1.1, SOFFIT.y - 0.01], [x, HD - 1.1, SOFFIT.y - 0.01])
  for (let x = -8.75; x <= 8.75; x += 3.5) strips.push([x, 0, ROOM.height - 0.01])
  return (
    <>
      <Instances limit={grilles.length} material={m.grille}>
        <planeGeometry args={[0.6, 0.6]} />
        {grilles.map(([x, z], i) => (
          <Instance key={i} position={[x, ROOM.height - 0.01, z]} rotation-x={Math.PI / 2} />
        ))}
      </Instances>
      <Instances limit={strips.length} material={m.light}>
        <boxGeometry args={[1.2, 0.04, 0.16]} />
        {strips.map(([x, z, y], i) => (
          <Instance key={i} position={[x, y, z]} />
        ))}
      </Instances>
    </>
  )
}

/** Curtains with a pleated valance, lit from behind by the window. */
function CurtainWall({ a, width, y1, y2, position, rotationY }: { a: Assets; width: number; y1: number; y2: number; position: [number, number, number]; rotationY: number }) {
  const h = y2 - y1
  const { curtain, valance, mat } = useMemo(() => {
    const curtain = foldedPlane(width, h, 0.24, 0.05)
    const valance = foldedPlane(width, 0.55, 0.16, 0.035)
    const mat = a.m.curtain.clone()
    mat.map = a.fabric.clone()
    mat.map.repeat.set(width / 0.7, h / 0.7)
    mat.emissiveMap = mat.map
    return { curtain, valance, mat }
  }, [a, width, h])
  return (
    <group position={position} rotation-y={rotationY}>
      <mesh position={[0, (y1 + y2) / 2, 0]} material={a.m.daylight}>
        <planeGeometry args={[width, h]} />
      </mesh>
      <mesh geometry={curtain} material={mat} position={[0, (y1 + y2) / 2, 0.2]} />
      <mesh geometry={valance} material={a.m.valance} position={[0, y2 - 0.25, 0.3]} />
    </group>
  )
}

function Windows({ a }: { a: Assets }) {
  return (
    <>
      {/* Long north wall: one continuous run of curtained windows */}
      <CurtainWall a={a} width={ROOM.width - 0.4} y1={CURTAIN.y1} y2={CURTAIN.y2} position={[0, 0, -HD + 0.02]} rotationY={0} />
      {/* Far west wall: high windows over the shelving */}
      {HIGH_WINDOWS.z.map((z) => (
        <CurtainWall key={z} a={a} width={HIGH_WINDOWS.width} y1={HIGH_WINDOWS.y1} y2={HIGH_WINDOWS.y2} position={[-HW + 0.02, 0, z]} rotationY={Math.PI / 2} />
      ))}
    </>
  )
}

function Columns({ m }: { m: M }) {
  const spots = COLUMN_X.flatMap((x) => COLUMN_Z.map((z) => [x, z] as [number, number]))
  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        {spots.map(([x, z], i) => (
          <CylinderCollider key={i} args={[ROOM.height / 2, COLUMN_R]} position={[x, ROOM.height / 2, z]} />
        ))}
      </RigidBody>
      <Instances limit={spots.length} material={m.column} castShadow receiveShadow>
        <cylinderGeometry args={[COLUMN_R, COLUMN_R, ROOM.height, 32]} />
        {spots.map(([x, z], i) => (
          <Instance key={i} position={[x, ROOM.height / 2, z]} />
        ))}
      </Instances>
    </>
  )
}

function StudyTables({ a }: { a: Assets }) {
  const { tables, chairs } = useMemo(() => {
    const tables: [number, number][] = TABLE_X.flatMap((x) => TABLE_Z.map((z) => [x, z] as [number, number]))
    const chairs: { position: [number, number, number]; rotation: number }[] = []
    let n = 0
    for (const [x, z] of tables) {
      for (let k = 0; k < 4; k++) {
        const cx = x - TABLE.length / 2 + 0.6 + k * ((TABLE.length - 1.2) / 3)
        for (const side of [-1, 1]) {
          n++
          // Chairs pulled out by different amounts and slightly turned, facing the table
          const out = 0.3 + ((n * 37) % 7) * 0.04
          const turn = (((n * 53) % 9) - 4) * 0.04
          chairs.push({ position: [cx, 0, z + side * (TABLE.width / 2 + out)], rotation: (side > 0 ? Math.PI : 0) + turn })
        }
      }
    }
    return { tables, chairs }
  }, [])
  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        {tables.map(([x, z], i) => (
          <CuboidCollider key={i} args={[TABLE.length / 2, TABLE.height / 2, TABLE.width / 2]} position={[x, TABLE.height / 2, z]} />
        ))}
      </RigidBody>
      <Instances limit={tables.length} geometry={a.tableTop} material={a.m.tableTop} castShadow receiveShadow>
        {tables.map(([x, z], i) => (
          <Instance key={i} position={[x, 0, z]} />
        ))}
      </Instances>
      <Instances limit={tables.length} geometry={a.tableFrame} material={a.m.darkMetal} castShadow>
        {tables.map(([x, z], i) => (
          <Instance key={i} position={[x, 0, z]} />
        ))}
      </Instances>
      <Instances limit={chairs.length} geometry={a.chairSeat} material={a.m.chair} castShadow>
        {chairs.map((c, i) => (
          <Instance key={i} position={c.position} rotation-y={c.rotation} />
        ))}
      </Instances>
      <Instances limit={chairs.length} geometry={a.chairFrame} material={a.m.darkMetal}>
        {chairs.map((c, i) => (
          <Instance key={i} position={c.position} rotation-y={c.rotation} />
        ))}
      </Instances>
    </>
  )
}

/** Open laptop on the table nearest the entrance (the photo's foreground). Press E next to it to
 *  sit down: the camera zooms onto the screen and the page shows its desktop (ComputerScreen). */
const _v = new THREE.Vector3()
const _n = new THREE.Vector3()
const SCREEN = { w: 0.33, h: 0.2 }
/** Look straight at the screen from close enough that it fills most of the view: 72% of its height,
 *  or 90% of its width on a narrow (upright phone) view, where the height rule would cut its sides off */
function viewOf(screen: THREE.Mesh, camera: THREE.PerspectiveCamera) {
  const target = screen.getWorldPosition(new THREE.Vector3())
  _n.set(0, 0, 1).applyQuaternion(screen.getWorldQuaternion(new THREE.Quaternion()))
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)
  const dist = Math.max(SCREEN.h / 2 / (0.72 * t), SCREEN.w / 2 / (0.9 * t * camera.aspect))
  return { pos: target.clone().addScaledVector(_n, dist), target }
}
function Laptop({ m }: { m: M }) {
  const root = useRef<THREE.Group>(null)
  const screen = useRef<THREE.Mesh>(null)
  const [near, setNear] = useState(false)
  const nearRef = useRef(false)
  const active = useComputer((s) => s.active)
  const { camera, size } = useThree()

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyE' || e.repeat || !nearRef.current || useComputer.getState().active || !screen.current) return
      useComputer.getState().open(viewOf(screen.current, camera as THREE.PerspectiveCamera))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [camera])
  // The window resized or the phone turned while sitting here: zoom again so the screen still fits
  useEffect(() => {
    if (active && screen.current) useComputer.setState({ view: viewOf(screen.current, camera as THREE.PerspectiveCamera) })
  }, [active, camera, size.width, size.height])

  useFrame(() => {
    if (!root.current) return
    root.current.getWorldPosition(_v)
    const isNear = Math.hypot(playerPosition.x - _v.x, playerPosition.z - _v.z) < 1.6 && Math.abs(playerPosition.y - _v.y) < 2
    if (isNear !== nearRef.current) {
      nearRef.current = isNear
      setNear(isNear)
    }
    // While sitting at it, tell the page where the screen is (its corners, projected)
    const pc = useComputer.getState()
    if (!pc.active || !screen.current || !pc.view || camera.position.distanceTo(pc.view.pos) > 0.02) return
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      _v.set((sx * SCREEN.w) / 2, (sy * SCREEN.h) / 2, 0)
      screen.current.localToWorld(_v).project(camera)
      const px = ((_v.x + 1) / 2) * size.width
      const py = ((1 - _v.y) / 2) * size.height
      x1 = Math.min(x1, px); x2 = Math.max(x2, px); y1 = Math.min(y1, py); y2 = Math.max(y2, py)
    }
    pc.setRect({ left: x1, top: y1, width: x2 - x1, height: y2 - y1 })
  })

  return (
    <group ref={root} position={[TABLE_X[2] + 1.6, TABLE.height + 0.002, TABLE_Z[1] + 0.15]} rotation-y={-0.2}>
      {near && !active && (
        <Html position={[0, 0.4, 0]} center zIndexRange={[10, 0]}>
          <div style={{ whiteSpace: 'nowrap', padding: '4px 10px', borderRadius: 6, background: 'rgba(20,20,20,0.78)', color: '#fff', font: '600 13px Segoe UI, Arial, sans-serif' }}>
            <b style={{ background: '#fff', color: '#111', borderRadius: 3, padding: '0 5px', marginRight: 6 }}>E</b>Utiliser l'ordinateur
          </div>
        </Html>
      )}
      <mesh position={[0, 0.01, 0]} material={m.laptop} castShadow>
        <boxGeometry args={[0.36, 0.02, 0.25]} />
      </mesh>
      <group position={[0, 0.02, -0.125]} rotation-x={-0.25}>
        <mesh position={[0, 0.115, 0]} material={m.laptop} castShadow>
          <boxGeometry args={[0.36, 0.23, 0.01]} />
        </mesh>
        <mesh ref={screen} position={[0, 0.115, 0.006]} material={m.screen}>
          <planeGeometry args={[0.33, 0.2]} />
        </mesh>
      </group>
    </group>
  )
}

/** Grey steel shelving along the far wall, sparsely filled. */
function Shelves({ a }: { a: Assets }) {
  const { units, books } = useMemo(() => {
    const units: [number, number][] = []
    for (const z0 of [-8.3, -3.5, 1.3, 6.1]) for (let k = 0; k < 3; k++) units.push([-HW + 0.22, z0 + k * 1.0])
    const books: { position: [number, number, number]; scale: [number, number, number]; color: string }[] = []
    const colors = ['#7b2d26', '#2d4a6b', '#3d5e3a', '#b08a3e', '#6b4b6e', '#d8d2c2', '#24384f', '#8c6a3a']
    let s = 7
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647
    for (const [x, z] of units) {
      for (const y of [0.1, 0.52, 0.94, 1.36]) {
        if (rnd() < 0.35) continue
        let zz = z - 0.46
        const end = z - 0.46 + rnd() * 0.9
        while (zz < end) {
          const t = 0.03 + rnd() * 0.04
          const h = 0.22 + rnd() * 0.1
          books.push({ position: [x + 0.02, y + 0.013 + h / 2, zz + t / 2], scale: [0.2, h, t], color: colors[Math.floor(rnd() * colors.length)] })
          zz += t + 0.003
        }
      }
    }
    return { units, books }
  }, [])
  return (
    <>
      <RigidBody type="fixed" colliders={false}>
        {[-7.3, -2.5, 2.3, 7.1].map((z) => (
          <CuboidCollider key={z} args={[0.2, 1.0, 1.5]} position={[-HW + 0.22, 1.0, z]} />
        ))}
      </RigidBody>
      <Instances limit={units.length} geometry={a.shelfUnit} material={a.m.steel} castShadow>
        {units.map(([x, z], i) => (
          <Instance key={i} position={[x, 0, z]} rotation-y={Math.PI / 2} />
        ))}
      </Instances>
      <Instances limit={books.length}>
        <boxGeometry />
        <meshStandardMaterial roughness={0.8} />
        {books.map((b, i) => (
          <Instance key={i} position={b.position} scale={b.scale} color={b.color} />
        ))}
      </Instances>
    </>
  )
}

/** Entrance recess: big opening in the white wall, glass wall with dark frames, door on the right. */
function Entrance({ a }: { a: Assets }) {
  const m = a.m
  const H = RECESS.height
  const x = RECESS.x2
  const width = RECESS.z2 - RECESS.z1
  const verticals = [-4, -2.6, -1.3, 0, DOOR.z - DOOR.width / 2, DOOR.z, DOOR.z + DOOR.width / 2, 4]
  return (
    <group>
      {/* Recess ceiling and the plain right-hand wall */}
      <mesh position={[HW + 1.5, H, 0]} rotation-x={Math.PI / 2} material={m.ceiling}>
        <planeGeometry args={[3, width]} />
      </mesh>
      <mesh position={[HW + 1.5, H / 2, RECESS.z2]} rotation-y={Math.PI} material={m.wall}>
        <planeGeometry args={[3, H]} />
      </mesh>
      {/* Outside seen through the glass: sky over greenery */}
      <mesh position={[x + 0.6, H / 2, 0]} rotation-y={-Math.PI / 2} material={m.daylight}>
        <planeGeometry args={[width + 2, H + 1]} />
      </mesh>
      <mesh position={[x + 0.5, 0.6, 0]} rotation-y={-Math.PI / 2} material={m.outside}>
        <planeGeometry args={[width + 2, 1.2]} />
      </mesh>
      <mesh position={[HW + 1.5, H / 2, RECESS.z1 - 0.6]} material={m.daylight}>
        <planeGeometry args={[3.6, H + 1]} />
      </mesh>
      {/* Glass back wall and glass left side */}
      <mesh position={[x, H / 2, 0]} rotation-y={-Math.PI / 2} material={m.glass}>
        <planeGeometry args={[width, H]} />
      </mesh>
      <mesh position={[HW + 1.5, H / 2, RECESS.z1]} material={m.glass}>
        <planeGeometry args={[3, H]} />
      </mesh>
      {/* Dark frames: verticals, transoms, door frame */}
      {verticals.map((z) => (
        <mesh key={z} position={[x - 0.03, H / 2, z]} material={m.mullion}>
          <boxGeometry args={[0.08, H, 0.07]} />
        </mesh>
      ))}
      {[0.04, H * 0.78, H - 0.04].map((y) => (
        <mesh key={y} position={[x - 0.03, y, 0]} material={m.mullion}>
          <boxGeometry args={[0.08, 0.07, width]} />
        </mesh>
      ))}
      <mesh position={[x - 0.03, DOOR.height, DOOR.z]} material={m.mullion}>
        <boxGeometry args={[0.08, 0.07, DOOR.width]} />
      </mesh>
      {[1.15, H * 0.5].map((y) => (
        <mesh key={`l${y}`} position={[x - 0.03, y, (RECESS.z1 + 0.35) / 2]} material={m.mullion}>
          <boxGeometry args={[0.08, 0.05, 0.35 - RECESS.z1]} />
        </mesh>
      ))}
      {[16, 17].map((xx) => (
        <mesh key={`s${xx}`} position={[xx, H / 2, RECESS.z1 + 0.03]} material={m.mullion}>
          <boxGeometry args={[0.07, H, 0.08]} />
        </mesh>
      ))}
      {[H * 0.33, H * 0.66].map((y) => (
        <mesh key={`st${y}`} position={[HW + 1.5, y, RECESS.z1 + 0.03]} material={m.mullion}>
          <boxGeometry args={[3, 0.06, 0.08]} />
        </mesh>
      ))}
      {/* White pier between the glazing and the door */}
      <mesh position={[x - 0.2, H / 2, 0.6]} material={m.wall} castShadow>
        <boxGeometry args={[0.4, H, 0.4]} />
      </mesh>
      <mesh position={[HW - 0.02, RECESS.height + 0.35, 0]} rotation-y={-Math.PI / 2} material={m.exitSign}>
        <planeGeometry args={[0.9, 0.34]} />
      </mesh>
      {/* Red lounge chairs by the glass */}
      <RigidBody type="fixed" colliders={false}>
        <CuboidCollider args={[0.4, 0.4, 1.6]} position={[17.4, 0.4, -2.2]} />
      </RigidBody>
      <Instances limit={4} geometry={a.armchair} material={m.fabricChair} castShadow>
        {[-3.4, -2.6, -1.8, -1.0].map((z) => (
          <Instance key={z} position={[17.45, 0, z]} rotation-y={-Math.PI / 2} />
        ))}
      </Instances>
    </group>
  )
}

export function Library() {
  const a = useAssets()
  return (
    <>
      <color attach="background" args={['#e6e2d8']} />
      <ambientLight intensity={0.45} />
      <hemisphereLight args={['#ffffff', '#b9ae98', 1.0]} />
      {/* Daylight through the long window wall */}
      <directionalLight
        position={[6, 14, -24]}
        intensity={1.5}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-20}
        shadow-camera-right={20}
        shadow-camera-top={14}
        shadow-camera-bottom={-14}
        shadow-camera-far={60}
        shadow-bias={-0.0005}
      />
      <Shell m={a.m} />
      <CeilingFixtures m={a.m} />
      <Windows a={a} />
      <Columns m={a.m} />
      <StudyTables a={a} />
      <Laptop m={a.m} />
      <Shelves a={a} />
      <Entrance a={a} />
      <TravelZone position={LIBRARY_EXIT_MARKER} to={TO_CAMPUS} />
    </>
  )
}
