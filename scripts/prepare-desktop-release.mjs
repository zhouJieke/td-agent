import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { parseSemver, readReleaseIdentity } from './release-identity.mjs'

function assetTarget(name) {
  const extension = path.extname(name)
  const platform = { '.dmg': 'macos', '.exe': 'windows', '.msi': 'windows', '.AppImage': 'linux', '.deb': 'linux', '.rpm': 'linux' }[extension]
  if (!platform)
    return null
  const marker = /_(aarch64|arm64|x86_64|amd64|x64|universal)(?:[_.-]|$)/.exec(name)?.[1]
  const arch = { aarch64: 'arm64', arm64: 'arm64', x86_64: 'x64', amd64: 'x64', x64: 'x64', universal: 'universal' }[marker]
  if (!arch || (arch === 'universal' && platform !== 'macos'))
    throw new Error(`DESKTOP_RELEASE_ASSET: unsupported architecture in ${name}`)
  return { platform, arch }
}

export async function prepareDesktopRelease(source, output, version, publishedAt = new Date().toISOString()) {
  const semver = parseSemver(version, 'desktop release version')
  if (semver.prerelease || version.includes('+'))
    throw new Error('DESKTOP_RELEASE_VERSION: only stable versions can be published')
  if (!Number.isFinite(Date.parse(publishedAt)))
    throw new Error('DESKTOP_RELEASE_DATE: invalid publication date')
  const assets = []
  const files = []
  const names = new Set()
  const entries = await readdir(source, { recursive: true, withFileTypes: true })
  entries.sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    if (!entry.isFile())
      continue
    const target = assetTarget(entry.name)
    if (!target)
      continue
    const unsafeName = /[\\/:?#%]/.test(entry.name) || [...entry.name].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
    if (!entry.name.startsWith(`问小达_${version}_`) || unsafeName || entry.name.includes('..') || names.has(entry.name))
      throw new Error(`DESKTOP_RELEASE_ASSET: wrong version, unsafe or duplicate name ${entry.name}`)
    names.add(entry.name)
    const file = path.join(entry.parentPath, entry.name)
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(file))
      hash.update(chunk)
    assets.push({ ...target, name: entry.name, sha256: hash.digest('hex') })
    files.push(file)
  }
  if (!assets.length)
    throw new Error('DESKTOP_RELEASE_EMPTY: no installers found')
  const manifest = { schemaVersion: 1, version, publishedAt, assets }
  const destination = path.join(output, version)
  await mkdir(output, { recursive: true })
  await mkdir(destination)
  for (const file of files)
    await copyFile(file, path.join(destination, path.basename(file)))
  const json = `${JSON.stringify(manifest, null, 2)}\n`
  await writeFile(path.join(destination, 'manifest.json'), json)
  await writeFile(path.join(output, 'latest.json'), json)
  return manifest
}

async function main() {
  const [source, output] = process.argv.slice(2)
  if (!source || !output)
    throw new Error('DESKTOP_RELEASE_USAGE: node scripts/prepare-desktop-release.mjs <assets-directory> <output-directory>')
  const { version } = readReleaseIdentity(process.cwd())
  const manifest = await prepareDesktopRelease(path.resolve(source), path.resolve(output), version)
  console.log(`Prepared desktop ${manifest.version}: ${manifest.assets.length} installers in ${path.resolve(output)}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
