// Makes the page's icons and link preview from the logo and the start menu background.
// Run once by hand when the logo changes: node scripts/make-icons.mjs
// (sharp is not a dependency of the game: it comes with wrangler, or npx -p sharp)
//   public/icons/icon.svg           favicon: the logo without its tagline on a dark square
//   public/icons/icon-32.png        favicon for browsers without SVG favicons
//   public/icons/apple-touch-icon.png  180, iPhone home screen
//   public/icons/icon-192.png, icon-512.png    Android, install
//   public/icons/icon-maskable-512.png         Android, cut to any shape: the logo in the safe circle
//   public/og-image.jpg             1200×630 link preview (WhatsApp, Discord, X…)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'

const BG = ['#243246', '#10161f']
const logo = readFileSync('public/ui/logo.svg', 'utf8')
// The logo's lines: everything but the tagline (the <text> line) and the closing tag
const art = logo
  .split('\n')
  .filter((l) => !l.startsWith('<text') && !l.startsWith('<svg') && !l.startsWith('</svg'))
  .join('\n')
// What is drawn (without the tagline) spans x 57..422 and y -1..201: its centre
const CX = 239.5
const CY = 100

/** The logo on a square of `size` logo units (bigger: more margin), rounded by `round` of it */
function square(size, round) {
  const x = CX - size / 2
  const y = CY - size / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${size} ${size}">
<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${BG[0]}"/><stop offset="1" stop-color="${BG[1]}"/></linearGradient></defs>
<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${size * round}" fill="url(#bg)"/>
${art}
</svg>
`
}

mkdirSync('public/icons', { recursive: true })
const icon = square(410, 0.18)
const full = square(410, 0) // phones round the corners themselves
const maskable = square(540, 0) // the drawing fits in the middle 80% circle
writeFileSync('public/icons/icon.svg', icon)
const png = (svg, px, file) => sharp(Buffer.from(svg), { density: (72 * px) / 410 }).resize(px, px).png({ compressionLevel: 9 }).toFile(`public/icons/${file}`)
await png(icon, 32, 'icon-32.png')
await png(full, 180, 'apple-touch-icon.png')
await png(full, 192, 'icon-192.png')
await png(full, 512, 'icon-512.png')
await png(maskable, 512, 'icon-maskable-512.png')

// Link preview: the menu background, darker towards the logo, the logo in the middle
const W = 1200
const H = 630
const shade = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><radialGradient id="s" cx=".5" cy=".5" r=".7"><stop offset="0" stop-color="#0a0e16" stop-opacity=".55"/><stop offset="1" stop-color="#0a0e16" stop-opacity=".2"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#s)"/></svg>`
const logoPng = await sharp(Buffer.from(logo), { density: 200 }).resize({ width: 820 }).png().toBuffer()
const { height: lh } = await sharp(logoPng).metadata()
await sharp('public/ui/menu-background.webp')
  .resize(W, H, { fit: 'cover' })
  .composite([
    { input: Buffer.from(shade), top: 0, left: 0 },
    { input: logoPng, top: Math.round((H - lh) / 2), left: (W - 820) / 2 },
  ])
  .jpeg({ quality: 84, mozjpeg: true })
  .toFile('public/og-image.jpg')
console.log('icons and og-image written')
