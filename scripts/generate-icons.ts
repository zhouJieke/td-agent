import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'

const root = resolve(import.meta.dirname, '..')
const app = join(root, 'apps/desktop')
const cli = join(root, 'node_modules/@tauri-apps/cli/tauri.js')
const work = join(root, '.temp/desktop-icons')
const source = join(root, 'assets/brand-logo.png')
const nativeSource = join(root, 'assets/notification-logo.svg')
const image = `data:image/png;base64,${readFileSync(source).toString('base64')}`
const logo = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1024 1024"><image width="1024" height="1024" xlink:href="${image}"/></svg>\n`
const macos = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1024 1024"><image x="64" y="64" width="896" height="896" xlink:href="${image}"/></svg>\n`
const tray = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><rect x="220" y="290" width="92" height="588" rx="46"/><path d="M378 192H666Q758 192 758 284V740Q758 832 666 832H574" fill="none" stroke="black" stroke-width="92" stroke-linecap="round"/><rect x="412" y="400" width="200" height="200" rx="54"/></svg>\n'

function generate(input: string, output: string, sizes: number[] = []) {
  mkdirSync(output, { recursive: true })
  const args = [cli, 'icon', input, '--output', output]
  for (const size of sizes)
    args.push('--png', String(size))
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' })
  if (result.error)
    throw result.error
  if (result.status !== 0)
    throw new Error(`ICON_GENERATION_FAILED: exit ${result.status}`)
}

for (const path of [
  'assets/brand-logo.svg',
  'apps/desktop/assets/brand-logo.svg',
  'public/logo.svg',
  'public/logo-square.svg',
  'public/logo-nightly.svg',
  'apps/desktop/public/favicon.svg',
  'apps/desktop/public/deepseek-harness-desktop-tauri.svg',
  'apps/desktop/public/deepseek-harness-desktop-tauri-square.svg',
  'apps/desktop/public/deepseek-harness-desktop-tauri-nightly.svg',
])
  writeFileSync(join(root, path), logo)

for (const base of ['assets', 'apps/desktop/assets']) {
  writeFileSync(join(root, base, 'macos.svg'), macos)
  writeFileSync(join(root, base, 'macos-tray.svg'), tray)
}

const desktop = join(work, 'desktop')
const mac = join(work, 'macos')
const ui = join(work, 'ui')
const monochrome = join(work, 'tray')
generate(nativeSource, desktop)
generate(join(root, 'assets/macos.svg'), mac)
generate(source, ui, [96, 256, 432, 512, 1024])
generate(join(root, 'assets/macos-tray.svg'), monochrome, [96, 256])

for (const variant of ['', 'nightly']) {
  const destination = join(app, 'src-tauri/icons', variant)
  mkdirSync(destination, { recursive: true })
  for (const entry of readdirSync(desktop, { withFileTypes: true })) {
    if (entry.isFile() && /\.(?:png|ico)$/.test(entry.name))
      copyFileSync(join(desktop, entry.name), join(destination, entry.name))
  }
  copyFileSync(join(mac, 'icon.icns'), join(destination, 'icon.icns'))
}

for (const destination of ['assets/brand-mark.png', 'apps/desktop/assets/brand-mark.png'])
  copyFileSync(join(ui, '512x512.png'), join(root, destination))

for (const [name, size] of [['icon', 1024], ['adaptive-icon', 432], ['splash-icon', 256]] as const)
  copyFileSync(join(ui, `${size}x${size}.png`), join(root, 'assets/native', `${name}.png`))

copyFileSync(join(monochrome, '96x96.png'), join(root, 'assets/native/notification-icon.png'))
copyFileSync(join(monochrome, '256x256.png'), join(app, 'src-tauri/icons/macos-tray.png'))
