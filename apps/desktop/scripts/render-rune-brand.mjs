/** Render the Rune Harness artwork for Electron, the installer and the web shell. */
import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'

const write = (path, data) => writeFile(new URL(path, import.meta.url), data)
const svg = (width, height, content) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">\n${content}\n</svg>\n`
const png = (source, width) => sharp(Buffer.from(source), { density: 288 }).resize(width).png().toBuffer()

// The two rounded strokes also appear on the sign-in page. Keep the mark independent of the text.
const mark = `<rect x="7" y="4" width="9.5" height="28" rx="4.75" transform="rotate(22 11.75 18)" fill="#00D8F5"/>
<rect x="20" y="10" width="9.5" height="19" rx="4.75" transform="rotate(22 24.75 19.5)" fill="#5548F9"/>`
const glyph = (cx, cy, scale) => `<g transform="translate(${cx} ${cy}) scale(${scale}) translate(-18 -18)">${mark}</g>`
const icon = (padding, radius) => svg(1024, 1024,
  `<rect x="${padding}" y="${padding}" width="${1024 - padding * 2}" height="${1024 - padding * 2}" rx="${radius}" fill="#fff"/>
<g id="tray-glyph">${glyph(512, 512, 23)}</g>`)

// Outlines keep lettering identical on CI and on machines without the design font.
const letters = {
  R: [41, 'M0 50V0h21c23 0 25 25 9 32l12 18H29L18 34h-7v16ZM11 10v14h10c10 0 10-14 0-14Z'],
  u: [36, 'M0 13h10v20c0 11 16 11 16-1V13h10v37H26v-4C17 56 0 51 0 35Z'],
  n: [36, 'M0 50V13h10v4C19 7 36 12 36 28v22H26V30c0-11-16-11-16 1v19Z'],
  e: [38, 'M38 35H10c2 8 12 10 18 4l8 5C25 58 0 51 0 32 0 5 41 4 38 35ZM10 28h18c-2-10-16-10-18 0Z'],
  H: [43, 'M0 0h11v20h21V0h11v50H32V30H11v20H0Z'],
  a: [35, 'M2 18C12 8 35 9 35 27v23H25v-4C16 56 0 51 0 40 0 30 8 27 25 27c0-8-11-8-18-2Zm23 16C13 34 10 36 10 39c0 7 15 4 15-5Z'],
  r: [24, 'M0 50V13h10v6c3-5 7-7 14-7v11c-9-1-14 3-14 11v16Z'],
  s: [33, 'M32 17l-5 7C21 19 11 19 11 23c0 5 22 2 22 16 0 13-20 16-33 7l5-7c7 5 18 6 18 1 0-5-22-2-22-16 0-12 17-16 31-7Z'],
}
function word(text, x, y, scale, color) {
  let offset = 0
  const paths = [...text].map(letter => {
    if (letter === ' ') { offset += 14; return '' }
    const [width, path] = letters[letter]
    const shape = `<path transform="translate(${offset} 0)" d="${path}"/>`
    offset += width + 5
    return shape
  })
  return `<g transform="translate(${x} ${y}) scale(${scale})" fill="${color}" fill-rule="evenodd">${paths.join('\n')}</g>`
}
const ink = '#0F172A'
const lockup = color => glyph(39, 42, 2.8) + word('Rune Harness', 88, 17, 1, color)
const logo = svg(550, 84, lockup(ink))
const badge = svg(36, 36, mark)
for (const [name, vector] of [['icon', icon(0, 230)], ['icon-windows', icon(32, 212)], ['icon-macos', icon(96, 185)]]) {
  await write(`../resources/${name}.svg`, vector)
  await write(`../resources/${name}.png`, await png(vector, 1024))
}
await write('../renderer/assets/welcome-brand.svg', logo)
for (const [theme, color] of [['', ink], ['-dark', '#FFFFFF']]) {
  const banner = svg(600, 196, `<g transform="translate(52 60) scale(.9)">${lockup(color)}</g>`)
  for (const [suffix, width] of [['', 600], ['-2x', 1200]]) {
    await write(`../installer/assets/brand${theme}${suffix}.png`, await png(banner, width))
  }
}
const sidebar = svg(164, 314, '<rect width="164" height="314" fill="#F0F3FF"/>' +
  glyph(82, 115, 3.6) + word('Rune', 41, 179, 0.5, ink) + word('Harness', 14, 211, 0.5, ink))
await write('../installer/assets/uninstaller-sidebar.png', await png(sidebar, 164))
const web = '../../web/public'
const brand = '../../../packages/xiaoshi/brand/assets'
for (const dir of [web, brand, '../renderer/assets']) await write(`${dir}/xiaoshi-mark.png`, await png(badge, 512))
for (const dir of [web, brand, '../../../packages/xiaoshi/iam-auth/assets']) {
  await write(`${dir}/xiaoshi-logo.png`, await png(logo, 1100))
}
await write(`${brand}/rune-logo.png`, await png(logo, 1100))
for (const suffix of ['', '-dark']) await write(`${web}/favicon${suffix}.svg`, badge)

// The development bundle is copied directly from Electron without electron-builder.
// Store PNG representations for standard and Retina display sizes in its ICNS container.
function chunk(tag, data) {
  const header = Buffer.alloc(8)
  header.write(tag, 'ascii')
  header.writeUInt32BE(data.length + 8, 4)
  return Buffer.concat([header, data])
}
const representations = {
  icp4: 16, icp5: 32, icp6: 64, ic07: 128, ic08: 256, ic09: 512,
  ic11: 32, ic12: 64, ic13: 256, ic14: 512, ic10: 1024,
}
const entries = []
for (const [tag, size] of Object.entries(representations)) {
  entries.push(chunk(tag, await png(icon(96, 185), size)))
}
await write('../resources/rune.icns', chunk('icns', Buffer.concat(entries)))
