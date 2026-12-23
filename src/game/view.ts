import * as THREE from 'three'

// The camera for the screen's shape. three.js's field of view is vertical, so with the same 60° a
// phone held upright would only see a narrow slice of the campus, and not the enemies at its sides.
// Upright (taller than wide) the field of view widens so the sideways view stays what a square
// screen sees, and the camera steps back a little. Matching a phone on its side exactly would take
// about 130°, which bends the picture too much: it stops at MAX_FOV and the step back does the rest.
// PC screens, tablets on their side and phones on their side keep 60°.

export const BASE_FOV = 60
const MAX_FOV = 100
/** How much further back the camera sits on the narrowest upright phones */
const MAX_PULL = 0.3

/** The vertical field of view for a screen of this width / height */
export function fovFor(aspect: number) {
  if (aspect >= 1) return BASE_FOV
  const half = THREE.MathUtils.degToRad(BASE_FOV / 2)
  return Math.min(MAX_FOV, THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(half) / aspect)))
}

/** Read by the player's camera every frame: its distance is multiplied by this */
export const view = { pull: 1 }

export function setAspect(aspect: number) {
  // 1 on a square or wide screen, up to 1 + MAX_PULL on a phone (about 9 : 19.5)
  view.pull = aspect >= 1 ? 1 : 1 + MAX_PULL * Math.min(1, (1 - aspect) / 0.54)
}
