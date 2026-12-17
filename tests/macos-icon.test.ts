import { Buffer } from 'node:buffer'
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { expect, it } from 'vitest'

it.each(['icon.icns', 'nightly/icon.icns'])('%s keeps the canvas corner opaque at every macOS icon resolution', (name) => {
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
    expect(inflateSync(Buffer.concat(chunks))[4], `${name}: ${width}px canvas alpha`).toBe(255)
  }
})
