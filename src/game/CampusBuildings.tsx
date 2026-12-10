import { CuboidCollider, RigidBody } from '@react-three/rapier'
import { useMemo } from 'react'
import * as THREE from 'three'
import { Amphitheatre } from './Amphitheatre'
import { ELEVATORS, F_ENTRANCE, F_FOOTPRINT, F_GROUND, IMPRIMERIE, LINKS, STAIR_WINGS } from './buildingPlans'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'
import { toShape, type Px } from './Ground'
import { facadeTexture, sideUVsByHeight, type FacadeStyle } from './textures'

// ---------------------------------------------------------------------------------------------
// Buildings: footprints traced on ENSA_MAP.png (pixels), styled from the site photos.
// - classroom blocks: white render, tall windows with grey louvred shutters, red roof band,
//   some with a floating grey roof on columns
// - Administration: on stilts (glass ground floor), dark ribbon windows, red pipe, floating roof
// - Médiathèque: large dark glazing, floating grey roof
// ---------------------------------------------------------------------------------------------
type Building = {
  name: string
  footprint: Px[]
  floors: number
  facade: FacadeStyle
  fascia?: 'red' | 'grey' // band at the roof edge
  canopy?: boolean // floating roof on columns
  canopyFootprint?: Px[] // roof outline when it differs from the walls (e.g. over an open corner)
  glassTop?: boolean // top storey glazed all round (F)
  lantern?: Px[] // raised glass lantern on the roof over this outline (H's atrium)
  pilotis?: boolean // glass ground floor set back behind columns
  groundFootprint?: Px[] // ground floor outline when it differs (e.g. a recessed porch)
  groundHeight?: number // how tall that ground part is (default one floor); the full outline starts above it
  redPipe?: boolean // red vertical pipe on the south facade (Administration)
  sign?: { text: string; side: 'north' | 'south' | 'east' | 'west'; at?: Px } // building letter near the top of one facade; `at` = wall point when not on the bounding box
  doors?: Door[]
  glassWalls?: [Px, Px][] // wall segments in clockwise footprint order, covered in full-height glass
}

type Facing = 'north' | 'south' | 'east' | 'west'
/** A double glass door on a wall: `at` = middle of the door on the wall (pixels), `raise` = sill height (m). */
type Door = { at: Px; facing: Facing | number; raise?: number } // facing: a side, or the outward angle in radians (0 = south, PI/2 = east)

// Gaps between H's wing and H's two outer edges: raised floor with steps up from the open (south) end
const GAP_RAISE = 0.6
const GAPS: { x1: number; x2: number; y1: number; y2: number }[] = [
  { x1: 174, x2: 194, y1: 500, y2: 520 },
  { x1: 249, x2: 269, y1: 500, y2: 520 },
]

const rect = (x1: number, y1: number, x2: number, y2: number): Px[] => [[x1, y1], [x2, y1], [x2, y2], [x1, y2]]

const BUILDINGS: Building[] = [
  {
    // Turned 45 degrees, mirror-symmetric across the line from its north-west end to the entrance (buildingPlans.ts)
    name: 'F (R+3)',
    footprint: F_FOOTPRINT,
    groundFootprint: F_GROUND,
    floors: 4, facade: 'louvers', fascia: 'red', sign: { text: 'F', side: 'east', at: [284.5, 164] },
    doors: [{ at: [(F_ENTRANCE[0][0] + F_ENTRANCE[1][0]) / 2, (F_ENTRANCE[0][1] + F_ENTRANCE[1][1]) / 2], facing: Math.PI / 4 }], // centred on the glass face
    glassWalls: [F_ENTRANCE], // the face towards the courtyard is fully glazed, like the links
  },
  { name: 'F-K link', footprint: LINKS[1].footprint, floors: LINKS[1].floors, facade: 'glass', fascia: 'red' },
  {
    name: 'K (R+2)',
    // Two 16 x 6 m corners cut out of the north side on every floor: the Imprimerie (north-west) and its twin at the
    // north-east corner of K + its cafeteria block (they read as one facade), which cuts into both
    footprint: [
      [365, 120 + IMPRIMERIE.depth], [IMPRIMERIE.x2, 120 + IMPRIMERIE.depth], [IMPRIMERIE.x2, 120],
      [563 - (IMPRIMERIE.x2 - 365), 120], [563 - (IMPRIMERIE.x2 - 365), 120 + IMPRIMERIE.depth], [535, 120 + IMPRIMERIE.depth],
      [535, 283], [365, 283],
    ],
    // The whole ground floor is set back 3 m along the south wall; R+1 and R+2 overhang it
    groundFootprint: [
      [365, 120 + IMPRIMERIE.depth], [IMPRIMERIE.x2, 120 + IMPRIMERIE.depth], [IMPRIMERIE.x2, 120],
      [563 - (IMPRIMERIE.x2 - 365), 120], [563 - (IMPRIMERIE.x2 - 365), 120 + IMPRIMERIE.depth], [535, 120 + IMPRIMERIE.depth],
      [535, 283 - 3 / 0.275], [365, 283 - 3 / 0.275],
    ],
    floors: 3, facade: 'louvers', fascia: 'red', canopy: true, sign: { text: 'K', side: 'south' } },
  // Block of K east of it, down to the stair wing: the cafeteria is its ground floor (shop front in Cafeteria.tsx)
  { name: 'K cafeteria block', footprint: rect(535, 120 + IMPRIMERIE.depth, 563, 184), floors: 3, facade: 'louvers', fascia: 'red' },
  {
    name: 'Cafeteria wing (stairs)', footprint: rect(535, 184, 600, 219), floors: 3, facade: 'louvers', fascia: 'grey',
    doors: [{ at: [540.5, 219], facing: 'south' }], // in the corner by K; the north side touches the cafeteria block
  },
  { name: 'H-F link', footprint: LINKS[0].footprint, floors: LINKS[0].floors, facade: 'glass', fascia: 'red' },
  ...ELEVATORS.map((e): Building => ({ name: `${e.id} elevator`, footprint: e.footprint, floors: e.floors, facade: 'plain', fascia: 'grey' })),
  // U-stair wings on the links' outer sides
  ...STAIR_WINGS.filter((w) => w.id.includes('link')).map((w): Building => ({ name: `${w.id} stairs`, footprint: w.footprint, floors: w.floors, facade: 'louvers', fascia: 'grey' })),
  {
    // South side: the two outer edges come out by half the wing's length, the wing sits between them
    name: 'H (R+2)',
    footprint: [[130, 345], [314, 345], [314, 520], [269, 520], [269, 500], [174, 500], [174, 520], [130, 520]],
    floors: 3, facade: 'louvers', fascia: 'red', canopy: true, lantern: rect(170, 385, 274, 460), sign: { text: 'H', side: 'east' },
  },
  {
    name: 'H wing (stairs)', footprint: rect(194, 500, 249, 540), floors: 3, facade: 'louvers', fascia: 'grey',
    doors: [{ at: [194, 510], facing: 'west', raise: GAP_RAISE }, { at: [249, 510], facing: 'east', raise: GAP_RAISE }],
  },
  // North-west corner open full height under the roof, on tall columns (MediathequeEntrance.tsx)
  { name: 'Médiathèque', footprint: [[146, 622], [230, 622], [230, 600], [330, 600], [330, 785], [146, 785]], floors: 2, facade: 'glass', fascia: 'grey', canopy: true, canopyFootprint: rect(146, 600, 330, 785) }, // entrance: MediathequeEntrance.tsx
  { name: 'Administration west', footprint: rect(565, 685, 648, 755), floors: 4, facade: 'ribbon', canopy: true, pilotis: true, redPipe: true },
  { name: 'Administration link', footprint: rect(648, 700, 700, 740), floors: 2, facade: 'ribbon', fascia: 'grey' },
  { name: 'Administration east', footprint: rect(700, 680, 785, 752), floors: 4, facade: 'ribbon', canopy: true, pilotis: true, redPipe: true },
  { name: 'Génie Mécanique workshop', footprint: rect(640, 10, 775, 80), floors: 2, facade: 'plain' }, // roof + iron door in GenieMeca.tsx
  { name: 'Workshop sheds', footprint: rect(845, 152, 912, 245), floors: 1, facade: 'plain', fascia: 'grey' },
]

const FLOOR = 3.6 // m per storey
const BAY = 3.0 // m per window bay
const CANOPY_GAP = 2.0 // floating roof height above the roof

const COLORS = {
  roof: '#d6d4cf',
  red: '#d8362b',
  grey: '#6f7579',
  canopy: '#5e6367',
  glass: '#3a4a57',
  column: '#a3a8ab',
}

/** Footprint scaled around its centre, in pixels (for roof overhangs and recessed ground floors). */
function scaled(points: Px[], k: number): Px[] {
  const cx = points.reduce((s, p) => s + p[0], 0) / points.length
  const cy = points.reduce((s, p) => s + p[1], 0) / points.length
  return points.map(([x, y]) => [cx + (x - cx) * k, cy + (y - cy) * k])
}

/** Extruded footprint from `from` to `from + height` (metres above the school floor). Groups: 0 = caps, 1 = walls. */
function prism(points: Px[], from: number, height: number) {
  const g = new THREE.ExtrudeGeometry(toShape(points), { depth: height, bevelEnabled: false })
  g.rotateX(-Math.PI / 2)
  g.translate(0, from, 0)
  sideUVsByHeight(g) // facade UVs: v = height above the building base, so windows line up with floors
  g.translate(0, CURB_HEIGHT, 0)
  return g
}

function useMaterials() {
  return useMemo(() => {
    const std = (color: string, extra: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
      new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra })
    const facade = (style: FacadeStyle) => new THREE.MeshStandardMaterial({ map: facadeTexture(style, BAY, FLOOR), roughness: 0.85 })
    return {
      facades: { louvers: facade('louvers'), ribbon: facade('ribbon'), glass: facade('glass'), plain: facade('plain') },
      roof: std(COLORS.roof),
      // A little self-light so the red bands stay bright red in shade, as in the photos
      red: std(COLORS.red, { roughness: 0.6, emissive: COLORS.red, emissiveIntensity: 0.25 }),
      grey: std(COLORS.grey, { metalness: 0.4, roughness: 0.5 }),
      canopy: std(COLORS.canopy, { metalness: 0.4, roughness: 0.5 }),
      glass: std(COLORS.glass, { metalness: 0.5, roughness: 0.15 }),
      doorFrame: std('#2a2d30', { metalness: 0.4, roughness: 0.4 }),
      wood: std('#7a4b2a', { roughness: 0.7 }),
      pushBar: std('#c9cdd1', { metalness: 0.8, roughness: 0.3 }),
      step: std('#d9d2c5'),
      column: std(COLORS.column, { roughness: 0.6 }),
    }
  }, [])
}

type Materials = ReturnType<typeof useMaterials>

const FACING_ROT: Record<Facing, number> = { south: 0, north: Math.PI, east: Math.PI / 2, west: -Math.PI / 2 }

/** Double glass door in a dark frame, built facing +z and turned to the wall's outside. */
function DoorMesh({ d, m }: { d: Door; m: Materials }) {
  const [x, z] = mapPixelToWorld(...d.at)
  const y = CURB_HEIGHT + (d.raise ?? 0)
  return (
    <group position={[x, y, z]} rotation-y={typeof d.facing === 'number' ? d.facing : FACING_ROT[d.facing]}>
      <mesh position={[0, 1.3, 0.04]} material={m.doorFrame} castShadow>
        <boxGeometry args={[2.4, 2.6, 0.08]} />
      </mesh>
      {[-0.55, 0.55].map((dx) => (
        <group key={dx} position-x={dx}>
          {/* Wooden leaf with a push bar across the middle */}
          <mesh position={[0, 1.22, 0.1]} material={m.wood} castShadow>
            <boxGeometry args={[1.0, 2.3, 0.05]} />
          </mesh>
          <mesh position={[0, 1.05, 0.16]} material={m.pushBar}>
            <boxGeometry args={[0.85, 0.06, 0.06]} />
          </mesh>
          {[-0.4, 0.4].map((bx) => (
            <mesh key={bx} position={[bx, 1.05, 0.14]} material={m.pushBar}>
              <boxGeometry args={[0.05, 0.1, 0.06]} />
            </mesh>
          ))}
        </group>
      ))}
      <mesh position={[0, 2.85, 0.25]} material={m.canopy} castShadow>
        <boxGeometry args={[2.8, 0.12, 0.6]} />
      </mesh>
    </group>
  )
}

/** Full-height glass over one wall segment, just outside it (uses the 'glass' facade texture). */
function GlassWall({ a, b, height, m }: { a: Px; b: Px; height: number; m: Materials }) {
  const { geometry, position, rotation } = useMemo(() => {
    const [x1, z1] = mapPixelToWorld(...a)
    const [x2, z2] = mapPixelToWorld(...b)
    const len = Math.hypot(x2 - x1, z2 - z1)
    const g = new THREE.PlaneGeometry(len, height)
    const uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len, uv.getY(i) * height) // texture repeats in metres
    // Footprints wind clockwise on the map (+x right, +z down).
    const nx = (z2 - z1) / len
    const nz = -(x2 - x1) / len
    return {
      geometry: g,
      position: [(x1 + x2) / 2 + nx * 0.06, CURB_HEIGHT + height / 2, (z1 + z2) / 2 + nz * 0.06] as [number, number, number],
      rotation: Math.atan2(nx, nz),
    }
  }, [a, b, height])
  return <mesh geometry={geometry} position={position} rotation-y={rotation} material={m.facades.glass} receiveShadow />
}

/** Raised floor in each gap beside H's wing, with steps across its open south end. */
function GapSteps({ m }: { m: Materials }) {
  const STEP_DEPTH = 0.35
  const steps = Math.round(GAP_RAISE / 0.15)
  return (
    <RigidBody type="fixed" colliders={false}>
      {GAPS.map((g, i) => {
        const [x1, z1] = mapPixelToWorld(g.x1, g.y1)
        const [x2, z2] = mapPixelToWorld(g.x2, g.y2)
        const w = x2 - x1
        const cx = (x1 + x2) / 2
        return (
          <group key={i}>
            <mesh position={[cx, CURB_HEIGHT + GAP_RAISE / 2, (z1 + z2) / 2]} material={m.step} receiveShadow castShadow>
              <boxGeometry args={[w, GAP_RAISE, z2 - z1]} />
            </mesh>
            <CuboidCollider args={[w / 2, GAP_RAISE / 2, (z2 - z1) / 2]} position={[cx, CURB_HEIGHT + GAP_RAISE / 2, (z1 + z2) / 2]} />
            {Array.from({ length: steps - 1 }, (_, k) => {
              const h = GAP_RAISE - (k + 1) * (GAP_RAISE / steps) // the raised floor is the top step
              const zc = z2 + STEP_DEPTH * (k + 0.5)
              return (
                <group key={k}>
                  <mesh position={[cx, CURB_HEIGHT + h / 2, zc]} material={m.step} receiveShadow castShadow>
                    <boxGeometry args={[w, h, STEP_DEPTH]} />
                  </mesh>
                  <CuboidCollider args={[w / 2, h / 2, STEP_DEPTH / 2]} position={[cx, CURB_HEIGHT + h / 2, zc]} />
                </group>
              )
            })}
          </group>
        )
      })}
    </RigidBody>
  )
}

/** Big red building letter on a transparent plane, placed just off the middle of one facade near the roof. */
function BuildingSign({ b, height }: { b: Building; height: number }) {
  const { texture, position, rotation } = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 256
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = COLORS.red
    ctx.font = 'bold 220px Arial, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(b.sign!.text, 128, 140)
    const texture = new THREE.CanvasTexture(canvas)
    texture.colorSpace = THREE.SRGBColorSpace
    const xs = b.footprint.map((p) => p[0])
    const ys = b.footprint.map((p) => p[1])
    const [x1, z1] = mapPixelToWorld(Math.min(...xs), Math.min(...ys))
    const [x2, z2] = mapPixelToWorld(Math.max(...xs), Math.max(...ys))
    const off = 0.06
    const at = {
      north: { position: [(x1 + x2) / 2, z1 - off], rotation: Math.PI },
      south: { position: [(x1 + x2) / 2, z2 + off], rotation: 0 },
      east: { position: [x2 + off, (z1 + z2) / 2], rotation: Math.PI / 2 },
      west: { position: [x1 - off, (z1 + z2) / 2], rotation: -Math.PI / 2 },
    }[b.sign!.side]
    if (b.sign!.at) {
      const [sx, sz] = mapPixelToWorld(...b.sign!.at)
      const n = { north: [0, -off], south: [0, off], east: [off, 0], west: [-off, 0] }[b.sign!.side]
      at.position = [sx + n[0], sz + n[1]]
    }
    return { texture, position: at.position, rotation: at.rotation }
  }, [b])
  return (
    <mesh position={[position[0], CURB_HEIGHT + height - 2, position[1]]} rotation-y={rotation}>
      <planeGeometry args={[3, 3]} />
      <meshStandardMaterial map={texture} transparent emissive={COLORS.red} emissiveIntensity={0.15} emissiveMap={texture} />
    </mesh>
  )
}

function BuildingMesh({ b, m }: { b: Building; m: Materials }) {
  const parts = useMemo(() => {
    const height = b.floors * FLOOR
    const bodyFrom = b.pilotis ? FLOOR : b.groundFootprint ? b.groundHeight ?? FLOOR : 0
    const corners = (pts: Px[]) => pts.map(([px, py]) => mapPixelToWorld(px, py))
    return {
      height,
      body: prism(b.footprint, bodyFrom, height - bodyFrom),
      ground: b.pilotis ? prism(scaled(b.footprint, 0.82), 0, FLOOR) : null,
      groundBody: b.groundFootprint ? prism(b.groundFootprint, 0, b.groundHeight ?? FLOOR) : null,
      stilts: b.pilotis ? corners(scaled(b.footprint, 0.94)) : [],
      fascia: b.fascia ? prism(scaled(b.footprint, 1.03), height - 0.1, 0.7) : null,
      glassTop: b.glassTop ? prism(scaled(b.footprint, 1.004), height - FLOOR, FLOOR - 0.1) : null,
      lantern: b.lantern ? prism(b.lantern, height, 2.4) : null,
      lanternRoof: b.lantern ? prism(scaled(b.lantern, 1.06), height + 2.4, 0.3) : null,
      canopy: b.canopy ? prism(scaled(b.canopyFootprint ?? b.footprint, 1.12), height + CANOPY_GAP, 0.3) : null,
      canopyPosts: b.canopy ? corners(scaled(b.footprint, 0.97)) : [],
      // Red pipe on the south (+z) facade, in the middle
      pipe: b.redPipe
        ? (() => {
            const xs = b.footprint.map((p) => p[0])
            const ys = b.footprint.map((p) => p[1])
            const [x, z] = mapPixelToWorld((Math.min(...xs) + Math.max(...xs)) / 2, Math.max(...ys))
            return [x, z + 0.25] as [number, number]
          })()
        : null,
    }
  }, [b])

  const y = CURB_HEIGHT
  return (
    <>
      <RigidBody type="fixed" colliders="trimesh">
        <mesh geometry={parts.body} material={[m.roof, m.facades[b.facade]]} castShadow receiveShadow />
        {parts.ground && <mesh geometry={parts.ground} material={[m.roof, m.glass]} castShadow receiveShadow />}
        {parts.groundBody && <mesh geometry={parts.groundBody} material={[m.roof, m.facades[b.facade]]} castShadow receiveShadow />}
      </RigidBody>

      {parts.stilts.map(([x, z], i) => (
        <mesh key={`s${i}`} position={[x, y + FLOOR / 2, z]} material={m.column} castShadow>
          <cylinderGeometry args={[0.25, 0.25, FLOOR, 10]} />
        </mesh>
      ))}
      {b.sign && <BuildingSign b={b} height={parts.height} />}
      {b.doors?.map((d, i) => <DoorMesh key={`d${i}`} d={d} m={m} />)}
      {b.glassWalls?.map(([a, c], i) => <GlassWall key={`g${i}`} a={a} b={c} height={parts.height} m={m} />)}
      {parts.glassTop && <mesh geometry={parts.glassTop} material={[m.roof, m.facades.glass]} castShadow receiveShadow />}
      {parts.lantern && <mesh geometry={parts.lantern} material={[m.roof, m.facades.glass]} castShadow />}
      {parts.lanternRoof && <mesh geometry={parts.lanternRoof} material={[m.grey, m.grey]} castShadow receiveShadow />}
      {parts.fascia && <mesh geometry={parts.fascia} material={[m.roof, b.fascia === 'red' ? m.red : m.grey]} castShadow receiveShadow />}
      {parts.canopy && <mesh geometry={parts.canopy} material={[m.canopy, m.canopy]} castShadow receiveShadow />}
      {parts.canopyPosts.map(([x, z], i) => (
        <mesh key={`c${i}`} position={[x, y + parts.height + CANOPY_GAP / 2, z]} material={m.column} castShadow>
          <cylinderGeometry args={[0.15, 0.15, CANOPY_GAP, 8]} />
        </mesh>
      ))}
      {parts.pipe && (
        <mesh position={[parts.pipe[0], y + (parts.height + CANOPY_GAP) / 2 + 1, parts.pipe[1]]} material={m.red} castShadow>
          <cylinderGeometry args={[0.18, 0.18, parts.height + CANOPY_GAP - 2, 10]} />
        </mesh>
      )}
    </>
  )
}

export function CampusBuildings() {
  const m = useMaterials()
  return (
    <>
      {BUILDINGS.map((b) => (
        <BuildingMesh key={b.name} b={b} m={m} />
      ))}
      <GapSteps m={m} />
      <Amphitheatre />
    </>
  )
}
