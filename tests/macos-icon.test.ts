import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { expect, it } from 'vitest'

it.each(['icon.icns', 'nightly/icon.icns'])('%s preserves the navy brand background and transparent canvas padding at every macOS icon resolution', (name) => {
  const icon = readFileSync(new URL(`../apps/desktop/src-tauri/icons/${name}`, import.meta.url))
  const images: Buffer[] = []
  expect(icon.toString('ascii', 0, 4)).toBe('icns')
  for (let offset = 8; offset < icon.length;) {
    const length = icon.readUInt32BE(offset + 4)
    const image = icon.subarray(offset + 8, offset + length)
    if (image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
      images.push(image)
    offset += length
  }
  expect(images.length).toBeGreaterThan(0)
  for (const image of images) {
    expect(image[24]).toBe(8)
    expect(image[25]).toBe(6)
    const chunks: Buffer[] = []
    for (let offset = 8; offset < image.length;) {
      const length = image.readUInt32BE(offset)
      if (image.toString('ascii', offset + 4, offset + 8) === 'IDAT')
        chunks.push(image.subarray(offset + 8, offset + 8 + length))
      offset += length + 12
    }
    const width = image.readUInt32BE(16)
    const raw = inflateSync(Buffer.concat(chunks))
    const stride = width * 4
    const pixels = Buffer.alloc(width * stride)
    for (let y = 0; y < width; y++) {
      const filter = raw[y * (stride + 1)]
      expect(filter).toBeLessThanOrEqual(4)
      for (let x = 0; x < stride; x++) {
        const left = x >= 4 ? pixels[y * stride + x - 4] : 0
        const above = y > 0 ? pixels[(y - 1) * stride + x] : 0
        const upperLeft = y > 0 && x >= 4 ? pixels[(y - 1) * stride + x - 4] : 0
        let predictor = 0
        if (filter === 1)
          predictor = left
        if (filter === 2)
          predictor = above
        if (filter === 3)
          predictor = Math.floor((left + above) / 2)
        if (filter === 4) {
          const value = left + above - upperLeft
          const distances = [Math.abs(value - left), Math.abs(value - above), Math.abs(value - upperLeft)]
          predictor = [left, above, upperLeft][distances.indexOf(Math.min(...distances))]
        }
        pixels[y * stride + x] = (raw[y * (stride + 1) + x + 1] + predictor) & 255
      }
    }
    expect(pixels[3], `${name}: ${width}px canvas alpha`).toBe(0)
    const background = (Math.floor(width / 2) * width + Math.floor(width / 8)) * 4
    expect(pixels[background + 3], `${name}: ${width}px background opacity`).toBe(255)
    for (const [channel, expected] of [13, 27, 50].entries())
      expect(Math.abs(pixels[background + channel] - expected), `${name}: ${width}px background channel ${channel}`).toBeLessThanOrEqual(3)
  }
})
