import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { mapPixelToWorld } from './constants'

// ---------------------------------------------------------------------------------------------
// Parking rows traced on ENSA_MAP.png (pixel coordinates).
// 'bay' = cars side by side, perpendicular to the row. 'street' = parallel parking along the row.
// ---------------------------------------------------------------------------------------------
type Row = { from: [number, number]; to: [number, number]; kind: 'bay' | 'street'; fill: number }

const ROWS: Row[] = [
  // Main parking in front of the entrance, split by the crosswalk
  { from: [160, 940], to: [465, 940], kind: 'bay', fill: 0.8 },
  { from: [525, 940], to: [785, 940], kind: 'bay', fill: 0.6 },
  { from: [135, 1005], to: [465, 1005], kind: 'bay', fill: 0.7 },
  { from: [540, 1005], to: [800, 1005], kind: 'bay', fill: 0.6 },
  // North-east lot
  { from: [670, 110], to: [800, 110], kind: 'bay', fill: 0.35 },
  { from: [665, 188], to: [725, 188], kind: 'bay', fill: 0.6 },
  { from: [665, 238], to: [800, 238], kind: 'bay', fill: 0.85 },
  // Street parking on the east and west roads
  { from: [823, 265], to: [823, 600], kind: 'street', fill: 0.35 },
  { from: [26, 255], to: [26, 900], kind: 'street', fill: 0.5 },
]

/** Only this share of each row's spots has a car (every car is a vehicle you can drive, so few) */
const CAR_SHARE = 0.2
const BAY_SPACING = 2.7 // m
const STREET_SPACING = 6 // m

// Typical colours on Moroccan streets: lots of white, grey and silver
const COLORS = ['#f2f2f2', '#f2f2f2', '#e8e8e8', '#b9bcc0', '#8a8d91', '#3b3e42', '#1d1f22', '#1f3a5f', '#7a1e1e', '#c9b99a']

// ---------------------------------------------------------------------------------------------
// Car models. Each is a side profile (x = length, front at +x; y = height, in metres) extruded
// across the car's width. 'body' = painted lower body, 'cabin' = glass greenhouse, 'roof' = painted
// roof panel on top of the cabin. Placeholders until real GLB models replace them.
// ---------------------------------------------------------------------------------------------
type CarModel = {
  name: string
  width: number
  body: [number, number][]
  cabin: [number, number][]
  roof: { from: number; to: number; y: number }
  wheelX: number // half wheelbase
  wheelRadius: number
  weight: number // how often it appears
  color?: string // fixed colour, otherwise random from COLORS
}

export const CAR_MODELS: CarModel[] = [
  {
    name: 'hatchback', // small city car
    width: 1.75,
    body: [[-2.0, 0.25], [1.95, 0.25], [2.0, 0.45], [1.95, 0.72], [1.0, 0.88], [-1.95, 0.92], [-2.0, 0.6]],
    cabin: [[0.95, 0.88], [0.15, 1.42], [-1.55, 1.42], [-1.95, 0.92]],
    roof: { from: -1.55, to: 0.15, y: 1.42 },
    wheelX: 1.3,
    wheelRadius: 0.31,
    weight: 4,
  },
  {
    name: 'sedan', // three-box saloon with a separate boot
    width: 1.78,
    body: [[-2.28, 0.28], [2.2, 0.28], [2.25, 0.5], [2.2, 0.72], [1.25, 0.86], [-1.75, 0.92], [-2.25, 0.88], [-2.28, 0.55]],
    cabin: [[1.2, 0.86], [0.35, 1.4], [-0.9, 1.42], [-1.7, 0.92]],
    roof: { from: -0.9, to: 0.35, y: 1.41 },
    wheelX: 1.4,
    wheelRadius: 0.32,
    weight: 3,
  },
  {
    name: 'suv', // tall, boxy, bigger wheels
    width: 1.88,
    body: [[-2.3, 0.4], [2.25, 0.4], [2.3, 0.6], [2.25, 0.95], [1.35, 1.08], [-2.25, 1.1], [-2.3, 0.8]],
    cabin: [[1.3, 1.08], [0.6, 1.7], [-2.05, 1.72], [-2.25, 1.1]],
    roof: { from: -2.05, to: 0.6, y: 1.71 },
    wheelX: 1.4,
    wheelRadius: 0.38,
    weight: 2,
  },
]

function extrudeProfile(points: [number, number][], depth: number) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)))
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
    bevelSegments: 2,
  })
  geometry.translate(0, 0, -depth / 2)
  return geometry
}

/** A car model's painted body and glass (front at +x, wheels on y = 0), and its size */
export function buildCarGeometries(model: CarModel) {
  const lower = extrudeProfile(model.body, model.width - 0.08)
  const roofLength = model.roof.to - model.roof.from
  const roof = new THREE.BoxGeometry(roofLength + 0.08, 0.06, model.width * 0.88).toNonIndexed()
  roof.translate(model.roof.from + roofLength / 2, model.roof.y, 0)
  lower.clearGroups()
  const body = mergeGeometries([lower, roof])!
  const glass = extrudeProfile(model.cabin, model.width * 0.86 - 0.08)
  const height = model.roof.y + 0.05
  const length = Math.max(...model.body.map(([x]) => x)) - Math.min(...model.body.map(([x]) => x))
  return { body, glass, height, length }
}

// ---------------------------------------------------------------------------------------------
// Placement
// ---------------------------------------------------------------------------------------------
export type Car = { model: number; position: [number, number, number]; rotation: number; color: string }

/** Deterministic random numbers, so the same cars appear on every load. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pickModel(r: number) {
  const total = CAR_MODELS.reduce((sum, m) => sum + m.weight, 0)
  let acc = 0
  let last = 0
  for (let i = 0; i < CAR_MODELS.length; i++) {
    if (CAR_MODELS[i].weight === 0) continue
    acc += CAR_MODELS[i].weight / total
    last = i
    if (r < acc) return i
  }
  return last
}

/** Every parked car, the same on every load and on every player's computer */
export function generateCars(): Car[] {
  const random = rng(2026)
  const cars: Car[] = []
  for (const row of ROWS) {
    const [x1, z1] = mapPixelToWorld(...row.from)
    const [x2, z2] = mapPixelToWorld(...row.to)
    const dx = x2 - x1
    const dz = z2 - z1
    const length = Math.hypot(dx, dz)
    const spacing = row.kind === 'bay' ? BAY_SPACING : STREET_SPACING
    const count = Math.floor(length / spacing) + 1
    // Rotation that aligns the car's length (local X) with the row
    const rowAngle = Math.atan2(-dz, dx)
    for (let i = 0; i < count; i++) {
      if (random() > row.fill * CAR_SHARE) continue
      const t = count === 1 ? 0.5 : i / (count - 1)
      const facing = row.kind === 'bay' ? rowAngle + Math.PI / 2 : rowAngle
      const model = pickModel(random())
      cars.push({
        model,
        position: [x1 + dx * t + (random() - 0.5) * 0.3, 0, z1 + dz * t + (random() - 0.5) * 0.3],
        rotation: facing + (random() < 0.5 ? 0 : Math.PI) + (random() - 0.5) * 0.08,
        color: CAR_MODELS[model].color ?? COLORS[Math.floor(random() * COLORS.length)],
      })
    }
  }
  return cars
}
