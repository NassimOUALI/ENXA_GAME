import * as THREE from 'three'

// Held weapons, made of a few boxes like the characters. Coordinates are in the hand's space:
// the fist is at the origin and the forearm points down -y, so a tool "extends the arm" along -y
// and is thrust forward with every punch.

type Box = { size: [number, number, number]; at: [number, number, number]; color: string; glow?: boolean }

const WEAPON_BOXES: Record<string, Box[]> = {
  mec_torque_wrench: [
    { size: [0.05, 0.14, 0.05], at: [0, -0.02, 0], color: '#b3261e' }, // red grip
    { size: [0.035, 0.5, 0.025], at: [0, -0.3, 0], color: '#a4aab0' },
    { size: [0.13, 0.07, 0.04], at: [0, -0.57, 0], color: '#a4aab0' },
  ],
  mec_hydraulic_hammer: [
    { size: [0.05, 0.72, 0.05], at: [0, -0.3, 0], color: '#5b4632' },
    { size: [0.32, 0.17, 0.17], at: [0, -0.7, 0], color: '#3d4650' },
    { size: [0.33, 0.04, 0.18], at: [0, -0.62, 0], color: '#f2c200' },
  ],
  sw_mechanical_keyboard: [
    { size: [0.05, 0.12, 0.05], at: [0, -0.02, 0], color: '#2b2b2e' },
    { size: [0.13, 0.62, 0.03], at: [0, -0.4, 0], color: '#1d1d1f' },
    { size: [0.11, 0.58, 0.012], at: [0, -0.4, 0.02], color: '#3a3a3e' },
    { size: [0.012, 0.6, 0.034], at: [0.068, -0.4, 0], color: '#5ad1ff', glow: true }, // RGB edge
  ],
  elec_taser_probe: [
    { size: [0.055, 0.28, 0.055], at: [0, -0.12, 0], color: '#2b2b2e' },
    { size: [0.016, 0.22, 0.016], at: [0, -0.37, 0], color: '#c9cdd1' },
    { size: [0.035, 0.035, 0.035], at: [0, -0.49, 0], color: '#ffd60a', glow: true },
  ],
  btp_rebar: [
    { size: [0.032, 1.5, 0.032], at: [0, -0.45, 0], color: '#8a4b2a' },
    { size: [0.02, 0.12, 0.02], at: [0, -1.25, 0], color: '#6b3a20' },
  ],
  btp_jackhammer: [
    { size: [0.34, 0.045, 0.045], at: [0, 0.03, 0], color: '#222222' }, // handlebar
    { size: [0.13, 0.42, 0.13], at: [0, -0.24, 0], color: '#f2c200' },
    { size: [0.035, 0.26, 0.035], at: [0, -0.57, 0], color: '#bcbcbc' },
  ],
}

/** Any other weapon: a plain metal bar */
const FALLBACK: Box[] = [{ size: [0.04, 0.6, 0.04], at: [0, -0.28, 0], color: '#8d939a' }]

const MAT = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.25 })
const cache = new Map<string, THREE.Material>()
function mat(color: string, glow?: boolean) {
  const key = color + (glow ? '!' : '')
  let m = cache.get(key)
  if (!m) {
    const s = MAT.clone()
    s.color.set(color)
    if (glow) {
      s.emissive.set(color)
      s.emissiveIntensity = 2
    }
    cache.set(key, (m = s))
  }
  return m
}

/** A new model of the weapon, to hang on a hand bone (tilted a little forward) */
export function weaponModel(id: string) {
  const g = new THREE.Group()
  for (const b of WEAPON_BOXES[id] ?? FALLBACK) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(...b.size), mat(b.color, b.glow))
    m.position.set(...b.at)
    m.castShadow = true
    g.add(m)
  }
  g.rotation.x = 0.45
  return g
}
