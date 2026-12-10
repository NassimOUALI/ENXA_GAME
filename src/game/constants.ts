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
  [470, 400],
  [420, 330],
  [330, 420],
  [470, 450],
  [482, 760],
  [600, 780],
  [430, 702],
  [250, 585],
  [140, 500],
  [580, 112],
  [670, 160],
]
