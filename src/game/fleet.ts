import { layoutBikes, bicycle, moped } from './Bikes'
import { CURB_HEIGHT, mapPixelToWorld } from './constants'
import { buildCarGeometries, CAR_MODELS, generateCars } from './Parking'
import { POLO_PLACE, POLO_WIDTH } from './Polo'
import { SCOOTERS } from './Scooter'

// Every parked vehicle on the campus: the cars, the grey Polo, the scooter, the mopeds and the
// bicycles. They are scenery: drawn in a few batches (Vehicles.tsx), each with a box collider.

export type VehicleKind = 'car' | 'polo' | 'moped' | 'scooter' | 'bicycle'
export type Pose = { x: number; y: number; z: number; yaw: number; lean: number }

export type Vehicle = {
  id: string
  kind: VehicleKind
  /** Car model (CAR_MODELS index), 0 for the others */
  model: number
  color: string
  /** Collider half size along the model's own x, y, z */
  half: [number, number, number]
  pose: Pose
}

/** Two-wheelers point along their own z (and lean on their stand); cars along x */
export const frontAxis = (kind: VehicleKind) => (kind === 'car' || kind === 'polo' ? 'x' : 'z')

function make(id: string, kind: VehicleKind, pose: Pose, half: [number, number, number], color = '#ffffff', model = 0): Vehicle {
  return { id, kind, model, color, half, pose }
}

function buildVehicles() {
  const list: Vehicle[] = []
  const carSizes = CAR_MODELS.map((m) => {
    const g = buildCarGeometries(m)
    return { length: g.length, height: g.height, width: m.width }
  })
  generateCars().forEach((c, i) => {
    const s = carSizes[c.model]
    list.push(make(`car-${i}`, 'car', { x: c.position[0], y: c.position[1], z: c.position[2], yaw: c.rotation, lean: 0 }, [s.length / 2, s.height / 2, s.width / 2], c.color, c.model))
  })
  const [px, pz] = mapPixelToWorld(...POLO_PLACE.pixel)
  list.push(make('polo', 'polo', { x: px, y: CURB_HEIGHT, z: pz, yaw: POLO_PLACE.rotation, lean: 0 }, [2.0, 0.72, POLO_WIDTH / 2]))
  SCOOTERS.forEach((s, i) => {
    const [x, z] = mapPixelToWorld(...s.pixel)
    list.push(make(`scooter-${i}`, 'scooter', { x, y: s.y, z, yaw: s.rotation, lean: 0.09 }, [0.2, 0.6, 0.9]))
  })
  const bikes = layoutBikes().placed
  const mopedHalf = [...moped().collider] as [number, number, number]
  const bikeHalf = [...bicycle().collider] as [number, number, number]
  bikes.moped.forEach((b, i) => list.push(make(`moped-${i}`, 'moped', { x: b.position[0], y: b.position[1], z: b.position[2], yaw: b.rotation[1], lean: b.rotation[2] }, mopedHalf, b.color)))
  bikes.bicycle.forEach((b, i) => list.push(make(`bike-${i}`, 'bicycle', { x: b.position[0], y: b.position[1], z: b.position[2], yaw: b.rotation[1], lean: b.rotation[2] }, bikeHalf, b.color)))
  return list
}

export const vehicles = buildVehicles()
