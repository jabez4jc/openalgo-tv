// The brand images app.config.ts points at (assets/brand/README.md): sizes, colour types and the
// Android TV banner's opaque black background.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { inflateSync } from 'node:zlib'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** IHDR fields and, for non-interlaced 8-bit PNGs, the decoded RGBA pixels. */
function readPng(file) {
  const buf = readFileSync(join(root, file))
  assert.equal(buf.subarray(1, 4).toString(), 'PNG', `${file} is not a PNG`)
  const width = buf.readUInt32BE(16)
  const height = buf.readUInt32BE(20)
  const bitDepth = buf[24]
  const colorType = buf[25]
  const idat = []
  for (let p = 8; p < buf.length; ) {
    const len = buf.readUInt32BE(p)
    if (buf.subarray(p + 4, p + 8).toString() === 'IDAT')
      idat.push(buf.subarray(p + 8, p + 8 + len))
    p += 12 + len
  }
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0
  let rows
  const decode = () => {
    assert.ok(channels > 0 && bitDepth === 8, `${file}: unsupported PNG format`)
    const raw = inflateSync(Buffer.concat(idat))
    const stride = width * channels
    rows = []
    for (let r = 0; r < height; r++) {
      const filter = raw[r * (stride + 1)]
      const line = Buffer.from(raw.subarray(r * (stride + 1) + 1, (r + 1) * (stride + 1)))
      const prev = rows[r - 1] ?? Buffer.alloc(stride)
      for (let i = 0; i < stride; i++) {
        const a = i >= channels ? line[i - channels] : 0
        const b = prev[i]
        const c = i >= channels ? prev[i - channels] : 0
        let add = 0
        if (filter === 1) add = a
        else if (filter === 2) add = b
        else if (filter === 3) add = (a + b) >> 1
        else if (filter === 4) {
          const pa = Math.abs(b - c)
          const pb = Math.abs(a - c)
          const pc = Math.abs(a + b - 2 * c)
          add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c
        }
        line[i] = (line[i] + add) & 255
      }
      rows.push(line)
    }
  }
  const pixel = (x, y) => {
    if (!rows) decode()
    const o = x * channels
    const row = rows[y]
    return [row[o], row[o + 1], row[o + 2], channels === 4 ? row[o + 3] : 255]
  }
  return { width, height, colorType, pixel }
}

test('every image app.config.ts points at exists with its documented size', () => {
  const sizes = {
    'assets/images/icon.png': [1024, 1024],
    'assets/images/android-icon-foreground.png': [1024, 1024],
    'assets/images/android-icon-monochrome.png': [1024, 1024],
    'assets/images/splash-icon.png': [1024, 1024],
    'assets/images/tv-banner.png': [640, 360],
  }
  for (const [file, [w, h]] of Object.entries(sizes)) {
    const png = readPng(file)
    assert.deepEqual([png.width, png.height], [w, h], file)
  }
})

test('the app icon is opaque RGB (no alpha channel)', () => {
  assert.equal(readPng('assets/images/icon.png').colorType, 2)
})

test('the TV banner is opaque black in every corner and draws the white logo in the middle', () => {
  const banner = readPng('assets/images/tv-banner.png')
  assert.equal(banner.colorType, 2, 'the banner has no alpha channel')
  for (const [x, y] of [
    [0, 0],
    [banner.width - 1, 0],
    [0, banner.height - 1],
    [banner.width - 1, banner.height - 1],
  ]) {
    assert.deepEqual(banner.pixel(x, y), [0, 0, 0, 255], `corner ${x},${y}`)
  }
  let bright = 0
  for (let y = 0; y < banner.height; y += 2) {
    for (let x = 0; x < banner.width; x += 2) if (banner.pixel(x, y)[0] > 200) bright++
  }
  assert.ok(bright > 200, 'the logo is drawn')
})
