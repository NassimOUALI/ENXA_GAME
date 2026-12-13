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
  gen_t_square: [
    { size: [0.05, 0.9, 0.012], at: [0, -0.4, 0], color: '#d9b77a' },
    { size: [0.32, 0.05, 0.03], at: [0, -0.87, 0], color: '#2f2f33' },
  ],
  gen_fire_extinguisher: [
    { size: [0.05, 0.1, 0.05], at: [0, 0, 0], color: '#2b2b2e' }, // handle
    { size: [0.14, 0.42, 0.14], at: [0, -0.28, 0], color: '#d0281f' },
    { size: [0.1, 0.05, 0.1], at: [0, -0.07, 0], color: '#2b2b2e' },
  ],
  sw_ethernet_whip: [
    { size: [0.05, 0.12, 0.05], at: [0, -0.02, 0], color: '#2b2b2e' },
    { size: [0.018, 1.1, 0.018], at: [0, -0.62, 0], color: '#3a7bd5' },
    { size: [0.035, 0.05, 0.025], at: [0, -1.19, 0], color: '#e8edf1' }, // the plug
  ],
  sw_gaming_laptop: [
    { size: [0.36, 0.02, 0.25], at: [0, -0.06, 0.12], color: '#1d1d1f' },
    { size: [0.36, 0.25, 0.015], at: [0, -0.18, 0.245], color: '#1d1d1f' },
    { size: [0.34, 0.012, 0.02], at: [0, -0.06, 0.25], color: '#ff2bd6', glow: true }, // RGB strip
  ],
  elec_soldering_iron: [
    { size: [0.05, 0.22, 0.05], at: [0, -0.08, 0], color: '#2a6bd1' },
    { size: [0.018, 0.2, 0.018], at: [0, -0.29, 0], color: '#c9cdd1' },
    { size: [0.02, 0.04, 0.02], at: [0, -0.4, 0], color: '#ff7a1a', glow: true },
  ],
  elec_power_strip: [
    { size: [0.016, 0.6, 0.016], at: [0, -0.3, 0], color: '#f2f2f2' }, // cable
    { size: [0.09, 0.42, 0.05], at: [0, -0.8, 0], color: '#f2f2f2' },
    { size: [0.02, 0.02, 0.06], at: [0.03, -0.62, 0], color: '#ff3b30', glow: true },
  ],
  fin_calculator: [
    { size: [0.1, 0.18, 0.03], at: [0, -0.1, 0], color: '#2b2b2e' },
    { size: [0.08, 0.04, 0.01], at: [0, -0.05, 0.016], color: '#9bd17a', glow: true },
  ],
  // a gold tube on a black grip, a coin hopper on top and a green muzzle light
  fin_coin_launcher: [
    { size: [0.05, 0.14, 0.06], at: [0, -0.02, 0], color: '#1d1d1f' }, // grip
    { size: [0.09, 0.09, 0.42], at: [0, -0.1, 0.16], color: '#c9a64a' }, // barrel, pointing forward
    { size: [0.1, 0.1, 0.03], at: [0, -0.1, -0.06], color: '#8a6d2a' }, // back plate
    { size: [0.07, 0.1, 0.07], at: [0, -0.01, 0.12], color: '#e8c766' }, // coin hopper
    { size: [0.1, 0.1, 0.02], at: [0, -0.1, 0.38], color: '#30d158', glow: true }, // muzzle
  ],
  fin_cash_briefcase: [
    { size: [0.12, 0.04, 0.03], at: [0, 0, 0], color: '#2b2b2e' }, // handle
    { size: [0.46, 0.34, 0.1], at: [0, -0.2, 0], color: '#3b2a1f' },
    { size: [0.47, 0.02, 0.11], at: [0, -0.06, 0], color: '#c9a64a' },
  ],
  btp_spirit_level: [
    { size: [0.05, 0.8, 0.03], at: [0, -0.36, 0], color: '#f2c200' },
    { size: [0.03, 0.08, 0.032], at: [0, -0.4, 0], color: '#7fe07a', glow: true },
  ],
  btp_shovel: [
    { size: [0.04, 0.85, 0.04], at: [0, -0.35, 0], color: '#7a5532' },
    { size: [0.24, 0.3, 0.02], at: [0, -0.88, 0], color: '#6d7176' },
  ],
  mec_adjustable_wrench: [
    { size: [0.05, 0.14, 0.05], at: [0, -0.02, 0], color: '#b3261e' },
    { size: [0.06, 0.55, 0.03], at: [0, -0.33, 0], color: '#a4aab0' },
    { size: [0.2, 0.1, 0.04], at: [0.03, -0.64, 0], color: '#a4aab0' },
  ],
  mec_drive_chain: [
    { size: [0.05, 0.1, 0.05], at: [0, 0, 0], color: '#2b2b2e' },
    ...Array.from({ length: 9 }, (_, k): Box => ({ size: [0.05, 0.1, 0.03], at: [0, -0.1 - k * 0.11, 0], color: k % 2 ? '#5a5e63' : '#8d939a' })),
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

// ---- attack styles ------------------------------------------------------------------------------
// Every weapon fights in one style; each style has its own 3-hit combo (see COMBOS in Player).
export type AttackStyle = 'fists' | 'swing' | 'slam' | 'thrust' | 'whip' | 'shoot'

export const WEAPON_STYLES: Record<string, AttackStyle> = {
  // one-handed swings: forehand, backhand, overhead chop
  mec_torque_wrench: 'swing',
  mec_adjustable_wrench: 'swing',
  sw_mechanical_keyboard: 'swing',
  btp_shovel: 'swing',
  btp_spirit_level: 'swing',
  fin_calculator: 'swing',
  gen_t_square: 'swing',
  // heavy two-handed smashes
  mec_hydraulic_hammer: 'slam',
  sw_gaming_laptop: 'slam',
  fin_cash_briefcase: 'slam',
  // ranged: every click fires a coin (see CoinShots)
  fin_coin_launcher: 'shoot',
  gen_fire_extinguisher: 'slam',
  btp_jackhammer: 'slam',
  // stabs: long reach, quick
  btp_rebar: 'thrust',
  elec_soldering_iron: 'thrust',
  elec_taser_probe: 'thrust',
  // lashes, then a spin that hits all around
  sw_ethernet_whip: 'whip',
  elec_power_strip: 'whip',
  mec_drive_chain: 'whip',
}

export function attackStyle(weaponId: string | undefined): AttackStyle {
  return weaponId ? (WEAPON_STYLES[weaponId] ?? 'swing') : 'fists'
}
