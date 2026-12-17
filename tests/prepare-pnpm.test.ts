import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readBuildConstants, readManifest } from '../scripts/bundle-metadata.mjs'
import { prepareBundledPnpm } from '../scripts/prepare-pnpm.mjs'

const roots: string[] = []
const REPO_ROOT = path.resolve(import.meta.dirname, '..')

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true })
})

function fixture(version = '11.7.0') {
  const repo = mkdtempSync(path.join(tmpdir(), 'bundled-pnpm-'))
  roots.push(repo)
  const apps = path.join(repo, 'apps/desktop/src-tauri')
  const resources = path.join(repo, 'src-tauri/resources')
  const legacyConfig = path.join(repo, 'src-tauri/src/config')
  mkdirSync(path.join(apps, 'src/config'), { recursive: true })
  mkdirSync(path.join(apps, 'resources'), { recursive: true })
  mkdirSync(legacyConfig, { recursive: true })
  mkdirSync(resources, { recursive: true })

  const packed = path.join(repo, 'package')
  mkdirSync(path.join(packed, 'bin'), { recursive: true })
  writeFileSync(path.join(packed, 'bin/pnpm.cjs'), `console.log(${JSON.stringify(version)})`)
  writeFileSync(path.join(packed, 'LICENSE'), 'test package license')
  writeFileSync(path.join(packed, 'package.json'), JSON.stringify({ name: 'pnpm', version }))
  const file = path.join(repo, 'pnpm.tgz')
  execFileSync('tar', ['-czf', file, '-C', repo, 'package'], { timeout: 10_000 })
  const archive = readFileSync(file)

  const constants = [
    "pub const NPM_VERSION: &str = '10.9.4';",
    "pub const NPM_BASE_URL: &str = 'https://registry.npmjs.org/npm/-/';",
    `pub const NPM_SHA256: &str = "${'0'.repeat(64)}";`,
    "pub const PNPM_VERSION: &str = '11.7.0';",
    "pub const PNPM_BASE_URL: &str = 'https://registry.npmjs.org/pnpm/-/';",
    `pub const PNPM_SHA256: &str = "${createHash('sha256').update(archive).digest('hex')}";`,
    "pub const MINGIT_VERSION: &str = '2.53.0.2';",
    "pub const MINGIT_BASE_URL: &str = 'https://github.com/git-for-windows/git/releases/download/';",
    `pub const MINGIT_X64_SHA256: &str = "${'1'.repeat(64)}";`,
    `pub const MINGIT_ARM64_SHA256: &str = "${'2'.repeat(64)}";`,
    `pub const DSH_CORE_URL: &str = "https://github.com/dsh-example/deepseek-harness-pkg/releases/latest/download/";`,
  ].join('\n')
  writeFileSync(path.join(apps, 'src/config/constants.rs'), constants)
  writeFileSync(path.join(legacyConfig, 'constants.rs'), 'pub const RUNTIME_DOWNLOAD_BASE_URL: &str = "https://tdcunchu.oss-cn-beijing.aliyuncs.com/td-agent";\n')

  const manifest = {
    engines: { dsh: { minimum: '0.3.0-alpha.1' } },
    dependencies: {
      pnpm: { entry: 'bin/pnpm.cjs', managedRoot: '$AppData/dependencies/pnpm', overridable: true },
      node: { managedRoot: '$AppData/runtime', overridable: true },
      dsh: { managedRoot: '$AppData/dependencies/dsh', overridable: true },
    },
  }
  writeFileSync(path.join(apps, 'resources/manifest.jsonc'), JSON.stringify(manifest))
  mkdirSync(path.join(resources, 'pnpm'))
  writeFileSync(path.join(resources, 'pnpm/previous'), 'existing installation')
  return { repo, apps, resources, archive, manifest }
}

describe('bundled pnpm preparation', () => {
  it('ships a runnable pnpm and overrides the packaged runtime mapping in the deployment resources tree', async () => {
    const { repo, resources, archive, manifest } = fixture()
    const urls: string[] = []
    const result = await prepareBundledPnpm({ repo, fetchArchive: async (url) => {
      urls.push(url)
      return archive
    } })
    expect(urls).toEqual(['https://tdcunchu.oss-cn-beijing.aliyuncs.com/td-agent/runtime/pnpm/11.7.0/pnpm-11.7.0.tgz'])
    expect(result).toEqual({ version: '11.7.0', root: path.join(resources, 'pnpm') })
    expect(execFileSync(process.execPath, [path.join(result.root, 'bin/pnpm.cjs'), '--version'], { encoding: 'utf8', timeout: 10_000 }).trim()).toBe('11.7.0')
    expect(readFileSync(path.join(result.root, 'LICENSE'), 'utf8')).toBe('test package license')
    expect(existsSync(path.join(result.root, 'previous'))).toBe(false)
    const written = JSON.parse(readFileSync(path.join(resources, 'manifest.jsonc'), 'utf8'))
    expect(written).toEqual({
      ...manifest,
      dependencies: { ...manifest.dependencies, pnpm: { entry: 'bin/pnpm.cjs', managedRoot: '$Resources/pnpm', overridable: false } },
    })
    // 当前脚本把结果写回 `src-tauri/resources`（旧树），新树 `apps/desktop/src-tauri` 的清单只读不改。
    expect(readManifest(repo)).toEqual(manifest)
  })

  it.each(['corrupt', 'wrong-version', 'download-failure'])('preserves existing resources and manifest when preparation fails: %s', async (failure) => {
    const { repo, resources, archive, manifest } = fixture(failure === 'wrong-version' ? '10.0.0' : '11.7.0')
    const expected = {
      'corrupt': 'PNPM_BUNDLE_INTEGRITY_FAILED:',
      'wrong-version': 'PNPM_BUNDLE_VERSION_INVALID:',
      'download-failure': 'network unavailable',
    }[failure]
    await expect(prepareBundledPnpm({ repo, fetchArchive: async () => {
      if (failure === 'download-failure')
        throw new Error('network unavailable')
      return failure === 'corrupt' ? Buffer.from('corrupted archive') : archive
    } })).rejects.toThrow(expected)
    expect(existsSync(path.join(resources, 'manifest.jsonc'))).toBe(false)
    expect(readManifest(repo)).toEqual(manifest)
    expect(readFileSync(path.join(resources, 'pnpm/previous'), 'utf8')).toBe('existing installation')
  })

  it('rejects a repository without an OSS runtime download base URL before touching resources', async () => {
    const { repo, resources } = fixture()
    writeFileSync(path.join(repo, 'apps/desktop/src-tauri/src/config/constants.rs'), 'pub const NPM_VERSION: &str = "10.9.4";\n')
    await expect(prepareBundledPnpm({ repo, fetchArchive: async () => Buffer.from('unused') }))
      .rejects.toThrow('PNPM_BUNDLE_CONFIG_INVALID: missing runtime download base URL')
    expect(existsSync(path.join(resources, 'manifest.jsonc'))).toBe(false)
  })

  it('rejects a manifest without a pnpm dependency', async () => {
    const { repo, apps, archive } = fixture()
    writeFileSync(path.join(apps, 'resources/manifest.jsonc'), JSON.stringify({ dependencies: { node: {} } }))
    await expect(prepareBundledPnpm({ repo, fetchArchive: async () => archive }))
      .rejects.toThrow('PNPM_BUNDLE_CONFIG_INVALID: missing pnpm dependency')
  })
})

describe('repository runtime distribution facts', () => {
  it('pins the bundled toolchain and routes runtime downloads through the OSS agent host', () => {
    const constants = readBuildConstants(REPO_ROOT)
    expect(constants.npmVersion).toBe('10.9.4')
    expect(constants.pnpmVersion).toBe('11.7.0')
    expect(constants.pnpmSha256).toMatch(/^[a-f0-9]{64}$/)
    expect(constants.mingitVersion).toBe('2.53.0.2')
    const source = readFileSync(path.join(REPO_ROOT, 'apps/desktop/src-tauri/src/config/constants.rs'), 'utf8')
    expect(source).toMatch(/pub const RUNTIME_DOWNLOAD_BASE_URL:\s*&str\s*=\s*"https:\/\/tdcunchu\.oss-cn-beijing\.aliyuncs\.com\/[^"]+"/)
  })
})
