import * as THREE from 'three'

// Procedural textures drawn on a canvas: no image files needed for the ground.
// `meters` = how many metres of ground one copy of the texture covers (UVs are in metres).

function canvasTexture(meters: number | [number, number], draw: (ctx: CanvasRenderingContext2D, size: number) => void, size = 512) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  draw(canvas.getContext('2d')!, size)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  const [mw, mh] = typeof meters === 'number' ? [meters, meters] : meters
  texture.repeat.set(1 / mw, 1 / mh)
  texture.anisotropy = 8
  return texture
}

function shade(hex: string, amount: number) {
  return new THREE.Color(hex).offsetHSL(0, 0, amount).getStyle()
}

function speckle(ctx: CanvasRenderingContext2D, size: number, count: number, alpha: number) {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = Math.random() < 0.5 ? `rgba(0,0,0,${alpha})` : `rgba(255,255,255,${alpha})`
    ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2)
  }
}

/** Square tiles with grout lines. `tiles` per side, `brick` = offset every other row. */
export function tileTexture(opts: { meters: number | [number, number]; tiles: number; base: string; grout: string; variation: number; brick?: boolean; rows?: number }) {
  const rows = opts.rows ?? opts.tiles
  return canvasTexture(opts.meters, (ctx, size) => {
    ctx.fillStyle = opts.grout
    ctx.fillRect(0, 0, size, size)
    const w = size / opts.tiles
    const h = size / rows
    const g = Math.max(1, size / 256)
    for (let r = 0; r < rows; r++) {
      const offset = opts.brick && r % 2 ? w / 2 : 0
      for (let c = -1; c < opts.tiles; c++) {
        ctx.fillStyle = shade(opts.base, (Math.random() - 0.5) * opts.variation)
        ctx.fillRect(c * w + offset + g, r * h + g, w - 2 * g, h - 2 * g)
      }
    }
    speckle(ctx, size, size * 6, 0.05)
  })
}

export function asphaltTexture() {
  return canvasTexture(4, (ctx, size) => {
    ctx.fillStyle = '#4a4c50'
    ctx.fillRect(0, 0, size, size)
    speckle(ctx, size, size * 40, 0.12)
  })
}

/**
 * Replace a box's 0..1 UVs with UVs in metres (projected on each face), so a texture with
 * `repeat = 1 / meters` keeps the same scale on boxes of any size.
 */
export function uvsInMeters(geometry: THREE.BufferGeometry) {
  const pos = geometry.attributes.position
  const nor = geometry.attributes.normal
  const uv = geometry.attributes.uv
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nor.getX(i))
    const ay = Math.abs(nor.getY(i))
    const az = Math.abs(nor.getZ(i))
    if (ax >= ay && ax >= az) uv.setXY(i, pos.getZ(i), pos.getY(i))
    else if (ay >= az) uv.setXY(i, pos.getX(i), pos.getZ(i))
    else uv.setXY(i, pos.getX(i), pos.getY(i))
  }
  uv.needsUpdate = true
  return geometry
}

/** Light grey poured-concrete slabs with saw-cut joints (forecourt, sidewalks). */
export function concreteTexture() {
  return tileTexture({ meters: 6, tiles: 2, base: '#cfcdc8', grout: '#a9a7a2', variation: 0.025 })
}

/**
 * Beige stamped concrete with the "European fan" cobble pattern seen in the courtyard photos.
 * One texture copy = 2.4 m; fans are 1.2 m wide.
 */
export function stampedConcreteTexture() {
  return canvasTexture(2.4, (ctx, size) => {
    ctx.fillStyle = '#d8c6b3'
    ctx.fillRect(0, 0, size, size)
    const fan = size / 2 // fan radius in px
    ctx.strokeStyle = 'rgba(120, 96, 76, 0.55)'
    ctx.lineWidth = Math.max(1.5, size / 300)
    // Rows of overlapping fans, every other row offset by half a fan (draw past the edges so it tiles)
    for (let row = -1; row <= 4; row++) {
      const cy = row * (fan / 2)
      const offset = row % 2 === 0 ? 0 : fan / 2
      for (let col = -1; col <= 2; col++) {
        const cx = col * fan + offset
        for (let ring = 1; ring <= 4; ring++) {
          const r = (fan / 2) * (ring / 4) + fan / 16
          ctx.beginPath()
          ctx.arc(cx, cy, r, 0, Math.PI)
          ctx.stroke()
          // Radial joints between cobbles on this ring
          const pieces = ring * 3 + 2
          for (let k = 1; k < pieces; k++) {
            const a = (k / pieces) * Math.PI + (ring % 2) * 0.08
            const r0 = (fan / 2) * ((ring - 1) / 4) + fan / 16
            ctx.beginPath()
            ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0)
            ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
            ctx.stroke()
          }
        }
      }
    }
    speckle(ctx, size, size * 10, 0.05)
  }, 1024)
}

/** Rough flagstone (crazy paving) for the stone panels on the boundary wall: Voronoi cells. */
export function flagstoneTexture(meters: number) {
  return canvasTexture(meters, (ctx, size) => {
    const seeds = Array.from({ length: 34 }, () => ({
      x: Math.random() * size,
      y: Math.random() * size,
      c: new THREE.Color('#d9ccb2').offsetHSL(0, (Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.12),
    }))
    const img = ctx.createImageData(size, size)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let d1 = Infinity
        let d2 = Infinity
        let best = seeds[0]
        for (const s of seeds) {
          // Wrap-around distance so the texture tiles
          const dx = Math.min(Math.abs(x - s.x), size - Math.abs(x - s.x))
          const dy = Math.min(Math.abs(y - s.y), size - Math.abs(y - s.y))
          const d = dx * dx + dy * dy
          if (d < d1) {
            d2 = d1
            d1 = d
            best = s
          } else if (d < d2) d2 = d
        }
        const edge = Math.sqrt(d2) - Math.sqrt(d1) < 2.5
        const i = (y * size + x) * 4
        const k = edge ? 0.55 : 1
        img.data[i] = best.c.r * 255 * k
        img.data[i + 1] = best.c.g * 255 * k
        img.data[i + 2] = best.c.b * 255 * k
        img.data[i + 3] = 255
      }
    }
    ctx.putImageData(img, 0, 0)
    speckle(ctx, size, size * 8, 0.08)
  }, 256)
}

export type FacadeStyle = 'louvers' | 'ribbon' | 'glass' | 'plain'

/**
 * One bay x one floor of a facade, as seen in the site photos. UVs on buildings are in metres
 * (u along the wall, v = height above the building's base), so the pattern lines up with floors.
 */
export function facadeTexture(style: FacadeStyle, bay: number, floor: number) {
  return canvasTexture([bay, floor], (ctx, size) => {
    const px = (m: number) => (m / bay) * size // horizontal metres -> px
    const py = (m: number) => (m / floor) * size // vertical metres -> px (0 = top of the floor)
    ctx.fillStyle = '#f2f0eb'
    ctx.fillRect(0, 0, size, size)
    speckle(ctx, size, size * 4, 0.03)

    if (style === 'louvers') {
      // Tall window with a grey louvred shutter (classroom blocks)
      const w = 1.1
      const x = px((bay - w) / 2)
      ctx.fillStyle = '#3a3f44'
      ctx.fillRect(x - 3, py(0.6) - 3, px(w) + 6, py(1.9) + 6)
      ctx.fillStyle = '#7d8388'
      ctx.fillRect(x, py(0.6), px(w), py(1.9))
      ctx.fillStyle = '#5c6166'
      for (let y = py(0.6); y < py(2.5); y += 7) ctx.fillRect(x, y, px(w), 2)
    } else if (style === 'ribbon') {
      // Long dark window band with mullions (Administration)
      ctx.fillStyle = '#2a3238'
      ctx.fillRect(0, py(1.0), size, py(1.0))
      ctx.fillStyle = '#56616a'
      for (let m = 0; m < bay; m += 1) ctx.fillRect(px(m), py(1.0), 3, py(1.0))
    } else if (style === 'glass') {
      // Large glazing with dark frames (Médiathèque)
      ctx.fillStyle = '#2b3036'
      ctx.fillRect(px(0.25), py(0.3), px(bay - 0.5), py(floor - 0.6))
      ctx.fillStyle = '#3d4a55'
      ctx.fillRect(px(0.3), py(0.35), px(bay - 0.6), py(floor - 0.7))
      ctx.fillStyle = '#2b3036'
      ctx.fillRect(px(bay / 2) - 2, py(0.3), 4, py(floor - 0.6))
      ctx.fillRect(px(0.25), py(floor / 2), px(bay - 0.5), 4)
    }
  })
}

/** Leafy noise for hedges and tree crowns. */
export function foliageTexture(base: string) {
  return canvasTexture(1.5, (ctx, size) => {
    ctx.fillStyle = base
    ctx.fillRect(0, 0, size, size)
    for (let i = 0; i < size * 6; i++) {
      ctx.fillStyle = shade(base, (Math.random() - 0.5) * 0.12)
      const r = 1.5 + Math.random() * 3
      ctx.beginPath()
      ctx.arc(Math.random() * size, Math.random() * size, r, 0, Math.PI * 2)
      ctx.fill()
    }
  }, 256)
}

/**
 * Give the side walls of a flat-lying ExtrudeGeometry (already rotated so Y is up) UVs in metres:
 * u = along the wall (kept from three.js), v = height. Caps keep their x/z metre UVs.
 */
export function sideUVsByHeight(geometry: THREE.BufferGeometry) {
  const pos = geometry.attributes.position
  const nor = geometry.attributes.normal
  const uv = geometry.attributes.uv
  for (let i = 0; i < pos.count; i++) {
    if (Math.abs(nor.getY(i)) < 0.5) uv.setY(i, pos.getY(i))
  }
  uv.needsUpdate = true
  return geometry
}

/** White render in tall panels: a soft vertical joint every 1.5 m and a light horizontal joint every 3 m (amphitheatre walls). */
export function panelWallTexture() {
  return canvasTexture(3, (ctx, size) => {
    ctx.fillStyle = '#efece6'
    ctx.fillRect(0, 0, size, size)
    for (let i = 0; i < 4000; i++) {
      ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.025})`
      ctx.fillRect(Math.random() * size, Math.random() * size, 2, 2)
    }
    ctx.fillStyle = 'rgba(80,70,60,0.28)'
    for (const x of [0, size / 2]) ctx.fillRect(x, 0, 3, size)
    ctx.fillStyle = 'rgba(80,70,60,0.12)'
    ctx.fillRect(0, 0, size, 2)
  })
}

/** Beige terrazzo: small dark and light stone chips in a warm cement (espace amphi hall). */
export function terrazzoTexture() {
  return canvasTexture(1.5, (ctx, size) => {
    ctx.fillStyle = '#dccfb6'
    ctx.fillRect(0, 0, size, size)
    const chips = ['#8d8578', '#b9ad97', '#efe6d3', '#6f6a62', '#c9a98a']
    for (let i = 0; i < size * 3; i++) {
      ctx.fillStyle = chips[i % chips.length]
      ctx.globalAlpha = 0.35 + Math.random() * 0.4
      const r = 0.6 + Math.random() * 1.8
      ctx.beginPath()
      ctx.arc(Math.random() * size, Math.random() * size, r, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  })
}

/** Perforated acoustic ceiling panels with a square vent grille now and then (amphitheatres). */
export function perforatedTexture() {
  return canvasTexture(4.8, (ctx, size) => {
    ctx.fillStyle = '#ebe9e4'
    ctx.fillRect(0, 0, size, size)
    const pitch = size / 160 // a hole every 3 cm
    ctx.fillStyle = 'rgba(60,60,60,0.28)'
    for (let x = pitch / 2; x < size; x += pitch) for (let y = pitch / 2; y < size; y += pitch) ctx.fillRect(x, y, pitch * 0.35, pitch * 0.35)
    // panel joints every 1.2 m
    ctx.strokeStyle = 'rgba(0,0,0,0.18)'
    ctx.lineWidth = 2
    for (let k = 0; k <= 4; k++) {
      ctx.beginPath()
      ctx.moveTo((k * size) / 4, 0)
      ctx.lineTo((k * size) / 4, size)
      ctx.moveTo(0, (k * size) / 4)
      ctx.lineTo(size, (k * size) / 4)
      ctx.stroke()
    }
    // one square vent grille per 4.8 m tile
    const v = size / 10
    const x0 = size * 0.45
    const y0 = size * 0.45
    ctx.fillStyle = '#c9c7c1'
    ctx.fillRect(x0, y0, v, v)
    ctx.fillStyle = '#55575a'
    for (let k = 1; k < 8; k++) ctx.fillRect(x0 + (k * v) / 8 - 1, y0 + 4, 2, v - 8)
  }, 1024)
}
