// World scale: 1 unit = 1 metre.

// Satellite map (assets/ENSA_MAP.png): 959 x 1032 px.
// Rough estimate from parked cars. Calibrate with the Google Earth ruler and update this one number.
export const MAP_METERS_PER_PIXEL = 0.275
export const MAP_PIXELS = { width: 959, height: 1032 }
export const MAP_SIZE = {
  width: MAP_PIXELS.width * MAP_METERS_PER_PIXEL,
  depth: MAP_PIXELS.height * MAP_METERS_PER_PIXEL,
}

/** Convert a pixel on ENSA_MAP.png to world X/Z (image top = north = -Z). */
export function mapPixelToWorld(px: number, py: number): [number, number] {
  return [
    (px - MAP_PIXELS.width / 2) * MAP_METERS_PER_PIXEL,
    (py - MAP_PIXELS.height / 2) * MAP_METERS_PER_PIXEL,
  ]
}

// Height of sidewalks, forecourt and school floor above the road (m)
export const CURB_HEIGHT = 0.15

// Player
export const PLAYER = {
  walkSpeed: 5, // m/s, matches student_stats.speed.base in 03_items.json
  sprintMultiplier: 1.6,
  jumpVelocity: 5,
  radius: 0.35,
  halfHeight: 0.55, // capsule total height = 2 * (halfHeight + radius) = 1.8 m
}

// Dev helper: ?spawn=840,600&yaw=-1.57 starts at that map pixel with the camera turned (radians).
const params = new URLSearchParams(location.search)
const spawnParam = params.get('spawn')?.split(',').map(Number)
export const START_YAW = Number(params.get('yaw') ?? 0)
/** Dev helper: ?top shows the whole campus from above. */
export const TOP_VIEW = params.has('top')

// In front of the main entrance, from the map (or ?spawn=px,py)
export const PLAYER_SPAWN = (() => {
  const [px, py] = spawnParam?.length === 2 ? spawnParam : [490, 880]
  const [x, z] = mapPixelToWorld(px, py)
  return [x, 2, z] as [number, number, number]
})()

/** Where enemies appear, and where PvP players respawn (map pixels): open ground round the courtyard and the gate */
export const SPAWN_POINTS: [number, number][] = [
  // each one checked in the game: open ground with at least 8 m clear all round (no roof, wall or planter)
  [490, 480], // courtyard, middle
  [530, 640], // courtyard, south
  [330, 320], // courtyard, by the H-F link
  [690, 360], // between the espace amphi and K
  [630, 260], // south of K
  [250, 80], // back road, west
  [450, 80], // back road, middle
  [770, 180], // back parking
  [870, 400], // east lane
  [850, 700], // east lane, south
  [710, 780], // south strip, east
]
