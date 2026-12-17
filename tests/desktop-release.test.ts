import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { prepareDesktopRelease } from '../scripts/prepare-desktop-release.mjs'

const directories: string[] = []

async function workspace() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'desktop-release-'))
  directories.push(directory)
  return directory
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

it('prepares the OSS manifest with platform mapping and the installer checksum', async () => {
  const source = await workspace()
  const output = await workspace()
  await writeFile(path.join(source, '问小达_1.0.1_aarch64.dmg'), 'abc')
  const manifest = await prepareDesktopRelease(source, output, '1.0.1', '2026-11-30T04:00:00Z')
  expect(manifest).toEqual({
    schemaVersion: 1,
    version: '1.0.1',
    publishedAt: '2026-11-30T04:00:00Z',
    assets: [{
      platform: 'macos',
      arch: 'arm64',
      name: '问小达_1.0.1_aarch64.dmg',
      sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    }],
  })
  expect(await readFile(path.join(output, '1.0.1', '问小达_1.0.1_aarch64.dmg'), 'utf8')).toBe('abc')
  expect(JSON.parse(await readFile(path.join(output, 'latest.json'), 'utf8'))).toEqual(manifest)
  expect(JSON.parse(await readFile(path.join(output, '1.0.1', 'manifest.json'), 'utf8'))).toEqual(manifest)
})

it('rejects installers from a different version before writing a manifest', async () => {
  const source = await workspace()
  const output = await workspace()
  await writeFile(path.join(source, '问小达_1.0.0_x64-setup.exe'), 'abc')
  await expect(prepareDesktopRelease(source, output, '1.0.1')).rejects.toThrow('DESKTOP_RELEASE_ASSET:')
  await expect(readFile(path.join(output, 'latest.json'))).rejects.toMatchObject({ code: 'ENOENT' })
})

it('rejects prereleases and empty directories', async () => {
  const source = await workspace()
  const output = await workspace()
  await expect(prepareDesktopRelease(source, output, '1.0.1-rc.1')).rejects.toThrow('DESKTOP_RELEASE_VERSION:')
  await expect(prepareDesktopRelease(source, output, '1.0.1')).rejects.toThrow('DESKTOP_RELEASE_EMPTY:')
})

it('does not overwrite an already prepared release', async () => {
  const source = await workspace()
  const output = await workspace()
  await writeFile(path.join(source, '问小达_1.0.1_x64-setup.exe'), 'abc')
  await prepareDesktopRelease(source, output, '1.0.1')
  await writeFile(path.join(source, '问小达_1.0.1_x64-setup.exe'), 'changed')
  await expect(prepareDesktopRelease(source, output, '1.0.1')).rejects.toMatchObject({ code: 'EEXIST' })
  expect(await readFile(path.join(output, '1.0.1', '问小达_1.0.1_x64-setup.exe'), 'utf8')).toBe('abc')
})
