import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { satisfies } from 'semver'
import { describe, expect, it } from 'vitest'

interface WorkspaceManifest {
  name: string
  dsh?: object
  engines?: { dsh?: string }
}

const CORE_BASELINE = '0.3.0-alpha.1'
const packagesUrl = new URL('../packages/', import.meta.url)
const packages = readdirSync(packagesUrl, { withFileTypes: true })
  .filter(entry => entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'archive')
  .filter(entry => existsSync(new URL(`${entry.name}/package.json`, packagesUrl)))
  .map((entry) => {
    const manifest = JSON.parse(readFileSync(new URL(`${entry.name}/package.json`, packagesUrl), 'utf8') as WorkspaceManifest)
    return { directory: entry.name, manifest }
  })
const plugins = packages.filter(({ manifest }) => manifest.dsh !== undefined)
const desktopPlugins = plugins.filter(({ manifest }) => manifest.name !== 'dsh-univer-office')

const expectedPlugins = [
  'builtin-plugin-archive',
  'builtin-plugin-extension',
  'builtin-plugin-model',
  'builtin-plugin-notification',
  'builtin-plugin-tauri',
  'builtin-plugin-ui',
  'builtin-plugin-univer-office',
  'dsh-tauri-experimental',
  'dsh-tauri-rightclick',
  'dsh-tauri-scheduler',
  'dsh-tauri-skill-hub',
  'dsh-tauri-turn-report',
  'dsh-tauri-ui-playground',
  'dsh-tauri-worktree',
]

describe('运行插件最低内核声明', () => {
  it('覆盖全部内置与企业插件而不包含聚合与构建包', () => {
    expect(plugins.map(({ directory }) => directory).sort()).toEqual(expectedPlugins)
  })

  it.each(desktopPlugins)('$directory 的声明可被内核基线加载', ({ manifest }) => {
    const range = manifest.engines?.dsh
    if (typeof range !== 'string')
      throw new TypeError(`${manifest.name}: 缺少 engines.dsh 声明`)
    expect(satisfies(CORE_BASELINE, range, { includePrerelease: true })).toBe(true)
  })

  it.each(desktopPlugins.filter(({ directory }) => directory.startsWith('builtin-')))('$directory 内置插件统一对齐内核基线', ({ manifest }) => {
    expect(manifest.engines?.dsh).toBe(`>=${CORE_BASELINE}`)
  })

  describe.each(desktopPlugins.filter(({ directory }) => directory.startsWith('builtin-')))('$directory 的内置内核准入', ({ manifest }) => {
    it.each([
      ['0.3.0-alpha.1', true],
      ['0.3.0', true],
      ['0.3.1', true],
      ['0.2.3-alpha.4', false],
      ['0.2.2', false],
    ] as const)('%s 的准入结果为 %s', (version, expected) => {
      const range = manifest.engines?.dsh
      if (typeof range !== 'string')
        throw new TypeError(`${manifest.name}: 缺少 engines.dsh 声明`)
      expect(satisfies(version, range, { includePrerelease: true })).toBe(expected)
    })
  })

  it.each([
    ['0.3.0-alpha.1', false],
    ['0.3.0-rc.1', true],
    ['0.3.0-rc.3', true],
    ['0.3.1', true],
    ['0.4.0', false],
  ] as const)('Univer Office 对内核 %s 的准入结果为 %s', (version, expected) => {
    const range = plugins.find(({ manifest }) => manifest.name === 'dsh-univer-office')?.manifest.engines?.dsh
    if (typeof range !== 'string')
      throw new TypeError('dsh-univer-office 缺少 engines.dsh 声明')
    expect(satisfies(version, range, { includePrerelease: true })).toBe(expected)
  })
})
