import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { pruneDeployment } from '../scripts/build-plugins'

const scratchRoot = resolve('.temp', 'build-plugins-test')
const scratch: string[] = []

afterEach(() => {
  for (const root of scratch.splice(0)) {
    if (dirname(root) !== scratchRoot) {
      throw new Error(`UNSAFE_TEST_CLEANUP: ${root}`)
    }
    rmSync(root, { recursive: true, force: true })
  }
})

function deploymentFixture(): string {
  mkdirSync(scratchRoot, { recursive: true })
  const container = mkdtempSync(join(scratchRoot, 'deployment-'))
  scratch.push(container)
  const root = join(container, 'node_modules')
  const manifests = {
    'plugin': { main: './index.js', dependencies: { 'dsh-h3': '0.2.1' } },
    'dsh-h3': {
      name: 'dsh-h3',
      exports: { '.': './dist/index.mjs', './utils': './dist/utils.mjs', './genapi': './dist/genapi.mjs', './package.json': './package.json' },
      dependencies: { h3: '2.0.1' },
      peerDependencies: { 'typescript': '^5.8.3', '@genapi/shared': '^4.1.4' },
      peerDependenciesMeta: { 'typescript': { optional: true }, '@genapi/shared': { optional: true } },
    },
    'h3': { main: './index.js' },
    'typescript': { main: './index.js' },
    '@genapi/shared': { main: './index.js' },
  }
  for (const [name, manifest] of Object.entries(manifests)) {
    const dir = join(root, name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify(manifest))
    writeFileSync(join(dir, 'index.js'), '')
    writeFileSync(join(dir, 'LICENSE'), 'fixture attribution')
  }
  const dist = join(root, 'dsh-h3', 'dist')
  mkdirSync(dist)
  writeFileSync(join(dist, 'index.mjs'), 'import "h3"; export const server = true')
  writeFileSync(join(dist, 'utils.mjs'), 'export const context = true')
  writeFileSync(join(dist, 'genapi.mjs'), 'import ts from "typescript"; export { ts }')
  writeFileSync(join(root, 'plugin', 'index.js'), 'import "dsh-h3"; import "dsh-h3/utils"')
  return root
}

describe('plugin deployment build-tool pruning', () => {
  it('removes only the generator export and orphan peers while retaining runtime entries and licenses', async () => {
    const root = deploymentFixture()
    pruneDeployment(root, ['plugin'])
    const manifest = JSON.parse(readFileSync(join(root, 'dsh-h3', 'package.json'), 'utf8'))
    expect(manifest.exports).toEqual({ '.': './dist/index.mjs', './utils': './dist/utils.mjs', './package.json': './package.json' })
    expect(manifest.peerDependencies).toEqual({})
    expect(manifest.peerDependenciesMeta).toEqual({})
    expect(existsSync(join(root, 'dsh-h3', 'dist', 'genapi.mjs'))).toBe(false)
    expect(existsSync(join(root, 'typescript'))).toBe(false)
    expect(existsSync(join(root, '@genapi', 'shared'))).toBe(false)
    expect(readFileSync(join(root, 'dsh-h3', 'dist', 'index.mjs'), 'utf8')).toBe('import "h3"; export const server = true')
    expect(readFileSync(join(root, 'dsh-h3', 'dist', 'utils.mjs'), 'utf8')).toBe('export const context = true')
    expect(readFileSync(join(root, 'dsh-h3', 'LICENSE'), 'utf8')).toBe('fixture attribution')
    const require = createRequire(join(root, 'plugin', 'index.js'))
    expect(require.resolve('dsh-h3')).toBe(join(root, 'dsh-h3', 'dist', 'index.mjs'))
    expect(require.resolve('dsh-h3/utils')).toBe(join(root, 'dsh-h3', 'dist', 'utils.mjs'))
    expect(() => require.resolve('dsh-h3/genapi')).toThrow('Package subpath \'./genapi\' is not defined by "exports"')
    expect(await import(pathToFileURL(require.resolve('dsh-h3')).href)).toMatchObject({ server: true })
    expect(await import(pathToFileURL(require.resolve('dsh-h3/utils')).href)).toMatchObject({ context: true })
  })

  it('does not apply the generator policy to a scoped lookalike package', () => {
    const root = deploymentFixture()
    const dir = join(root, '@other', 'dsh-h3')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@other/dsh-h3', main: './index.js' }))
    writeFileSync(join(dir, 'index.js'), 'export const value = 42')
    writeFileSync(join(root, 'plugin', 'package.json'), JSON.stringify({ dependencies: { 'dsh-h3': '0.2.1', '@other/dsh-h3': '1.0.0' } }))
    pruneDeployment(root, ['plugin'])
    expect(readFileSync(join(dir, 'index.js'), 'utf8')).toBe('export const value = 42')
  })

  it.each(['dependencies', 'peerDependencies', 'optionalDependencies'])('retains TypeScript declared by another package through %s', (field) => {
    const root = deploymentFixture()
    writeFileSync(join(root, 'plugin', 'package.json'), JSON.stringify({
      main: './index.js',
      dependencies: { 'dsh-h3': '0.2.1' },
      [field]: { 'dsh-h3': '0.2.1', 'typescript': '^5.8.3' },
      peerDependenciesMeta: { typescript: { optional: true } },
    }))
    pruneDeployment(root, ['plugin'])
    expect(readFileSync(join(root, 'typescript', 'LICENSE'), 'utf8')).toBe('fixture attribution')
    expect(existsSync(join(root, '@genapi', 'shared'))).toBe(false)
  })

  it.each([
    ['index.mjs', 'import "typescript"'],
    ['shared.cjs', 'require("typescript/lib/typescript.js")'],
    ['shared.js', 'export * from "@genapi/shared"'],
    ['shared.mjs', 'import(`@genapi/shared/subpath`)'],
  ])('rejects a runtime reference to a generator peer in %s', (file, source) => {
    const root = deploymentFixture()
    writeFileSync(join(root, 'dsh-h3', 'dist', file), source)
    expect(() => pruneDeployment(root, ['plugin'])).toThrow('PLUGIN_DEPLOY_BUILD_TOOL_REQUIRED:')
  })

  it.each(['dsh-h3/genapi', 'dsh-h3/genapi/subpath'])('rejects a plugin importing %s', (specifier) => {
    const root = deploymentFixture()
    writeFileSync(join(root, 'plugin', 'index.js'), `import "${specifier}"`)
    expect(() => pruneDeployment(root, ['plugin'])).toThrow('PLUGIN_DEPLOY_BUILD_TOOL_REQUIRED:')
  })

  it('rejects an undeclared generator peer imported by another surviving package', () => {
    const root = deploymentFixture()
    writeFileSync(join(root, 'plugin', 'index.js'), 'import "typescript"')
    expect(() => pruneDeployment(root, ['plugin'])).toThrow('PLUGIN_DEPLOY_DEPENDENCY_MISSING:')
  })

  it('rejects a runtime entry importing the pruned generator by relative path', () => {
    const root = deploymentFixture()
    writeFileSync(join(root, 'dsh-h3', 'dist', 'index.mjs'), 'import "./genapi.mjs"')
    expect(() => pruneDeployment(root, ['plugin'])).toThrow('PLUGIN_DEPLOY_RELATIVE_MISSING:')
  })

  it.each(['required-peer', 'regular-dependency', 'optional-dependency', 'changed-export', 'missing-tool'])('rejects upstream changes to the generator contract: %s', (change) => {
    const root = deploymentFixture()
    const file = join(root, 'dsh-h3', 'package.json')
    const manifest = JSON.parse(readFileSync(file, 'utf8'))
    if (change === 'required-peer')
      manifest.peerDependenciesMeta.typescript.optional = false
    if (change === 'regular-dependency')
      manifest.dependencies.typescript = '^5.8.3'
    if (change === 'optional-dependency')
      manifest.optionalDependencies = { typescript: '^5.8.3' }
    if (change === 'changed-export')
      manifest.exports['./genapi'] = { import: './dist/genapi.mjs' }
    if (change === 'missing-tool')
      rmSync(join(root, 'dsh-h3', 'dist', 'genapi.mjs'))
    writeFileSync(file, JSON.stringify(manifest))
    expect(() => pruneDeployment(root, ['plugin'])).toThrow('PLUGIN_DEPLOY_BUILD_TOOL_CONTRACT:')
  })
})

describe('plugin deployment entry closure', () => {
  it('requires every declared main, module and exports target to exist', () => {
    const root = deploymentFixture()
    writeFileSync(join(root, 'plugin', 'package.json'), JSON.stringify({
      main: './missing.js',
      module: './missing.mjs',
      exports: { '.': { import: './index.js', require: './index.js' } },
      dependencies: { 'dsh-h3': '0.2.1' },
    }))
    expect(() => pruneDeployment(root, ['plugin'])).toThrow('PLUGIN_DEPLOY_ENTRY_MISSING:')
  })

  it('rejects a missing exported entry even when main exists', () => {
    const root = deploymentFixture()
    writeFileSync(join(root, 'plugin', 'package.json'), JSON.stringify({
      main: './index.js',
      exports: './missing.js',
      dependencies: { 'dsh-h3': '0.2.1' },
    }))
    expect(() => pruneDeployment(root, ['plugin'])).toThrow('PLUGIN_DEPLOY_ENTRY_MISSING: plugin/missing.js')
  })

  it('resolves runtime entries through Node exports and keeps the closure reachable', () => {
    const root = deploymentFixture()
    writeFileSync(join(root, 'plugin', 'package.json'), JSON.stringify({
      exports: { '.': { import: './index.js', require: './index.js' } },
      dependencies: { 'dsh-h3': '0.2.1' },
    }))
    pruneDeployment(root, ['plugin'])
    const require = createRequire(join(root, 'consumer.cjs'))
    expect(require.resolve('plugin')).toBe(join(root, 'plugin', 'index.js'))
  })

  it('ignores example code in strings and comments when verifying relative specifiers', () => {
    const root = deploymentFixture()
    writeFileSync(join(root, 'plugin', 'index.js'), [
      'console.error("const lazy = () => import(\'./MyComponent\')")',
      'const quoted = \'require("./quoted")\'',
      '// import \'./commented\'',
      '/* require(\'./block-comment\') */',
      'const pattern = /require(\'.\')/',
      'export const server = true',
    ].join('\n'))
    expect(() => pruneDeployment(root, ['plugin'])).not.toThrow()
  })
})

describe('plugin deployment runtime-scope and layout pruning', () => {
  it('drops runtime-provided scopes, dead subtrees and deploy metadata', () => {
    const root = deploymentFixture()
    for (const dir of ['@deepseek-ai/dsh-llm', '@earendil-works/tools', 'unstorage/node_modules/h3']) {
      mkdirSync(join(root, dir), { recursive: true })
      writeFileSync(join(root, dir, 'package.json'), JSON.stringify({ name: dir.split('/').pop() }))
    }
    writeFileSync(join(root, 'unstorage', 'package.json'), JSON.stringify({ name: 'unstorage', main: './index.js', dependencies: { h3: '1.0.0' } }))
    writeFileSync(join(root, 'unstorage', 'index.js'), '')
    writeFileSync(join(root, 'plugin', 'package.json'), JSON.stringify({ main: './index.js', dependencies: { 'dsh-h3': '0.2.1', unstorage: '1.0.0' } }))
    writeFileSync(join(root, 'plugin', 'index.js'), 'import "unstorage"')
    writeFileSync(join(root, '.modules.yaml'), 'lockfile: fixture')
    mkdirSync(join(root, '.bin'), { recursive: true })
    writeFileSync(join(root, '.bin', 'pnpm'), '')

    pruneDeployment(root, ['plugin'])

    expect(existsSync(join(root, '@deepseek-ai'))).toBe(false)
    expect(existsSync(join(root, '@earendil-works'))).toBe(false)
    expect(existsSync(join(root, 'unstorage', 'node_modules'))).toBe(false)
    expect(readFileSync(join(root, 'unstorage', 'index.js'), 'utf8')).toBe('')
    expect(existsSync(join(root, '.modules.yaml'))).toBe(false)
    expect(existsSync(join(root, '.bin'))).toBe(false)
  })
})

describe('plugin deployment documentation pruning', () => {
  it('prunes prose docs, sourcemaps and type declarations while retaining licenses', () => {
    const root = deploymentFixture()
    const plugin = join(root, 'plugin')
    writeFileSync(join(plugin, 'README.md'), 'Development instructions')
    writeFileSync(join(plugin, 'CHANGELOG.md'), 'History')
    mkdirSync(join(plugin, 'dist'), { recursive: true })
    writeFileSync(join(plugin, 'dist', 'index.js.map'), '{}')
    writeFileSync(join(plugin, 'index.d.ts'), 'export declare const value: number')
    writeFileSync(join(plugin, 'NOTICE'), 'fixture notice')

    pruneDeployment(root, ['plugin'])

    expect(existsSync(join(plugin, 'README.md'))).toBe(false)
    expect(existsSync(join(plugin, 'CHANGELOG.md'))).toBe(false)
    expect(existsSync(join(plugin, 'dist', 'index.js.map'))).toBe(false)
    expect(existsSync(join(plugin, 'index.d.ts'))).toBe(false)
    expect(readFileSync(join(plugin, 'LICENSE'), 'utf8')).toBe('fixture attribution')
    expect(readFileSync(join(plugin, 'NOTICE'), 'utf8')).toBe('fixture notice')
  })

  it('retains the whole skills subtree scanned by the skill provider', () => {
    const root = deploymentFixture()
    const plugin = join(root, 'plugin')
    const skill = '---\nname: genui\ndescription: Render interactive UI\n---\nUse the render tool.'
    mkdirSync(join(plugin, 'skills', 'skill-creator', 'references'), { recursive: true })
    mkdirSync(join(plugin, 'skills', 'find-skills'), { recursive: true })
    writeFileSync(join(plugin, 'skills', 'skill-creator', 'SKILL.md'), skill)
    writeFileSync(join(plugin, 'skills', 'skill-creator', 'references', 'schemas.md'), 'schema doc')
    writeFileSync(join(plugin, 'skills', 'find-skills', 'LICENSE'), 'skill license')

    pruneDeployment(root, ['plugin'])

    expect(readFileSync(join(plugin, 'skills', 'skill-creator', 'SKILL.md'), 'utf8')).toBe(skill)
    expect(readFileSync(join(plugin, 'skills', 'skill-creator', 'references', 'schemas.md'), 'utf8')).toBe('schema doc')
    expect(readFileSync(join(plugin, 'skills', 'find-skills', 'LICENSE'), 'utf8')).toBe('skill license')
  })

  it('does not treat a lookalike segment as a skills directory', () => {
    const root = deploymentFixture()
    const plugin = join(root, 'plugin')
    mkdirSync(join(plugin, 'skills-extra'), { recursive: true })
    writeFileSync(join(plugin, 'skills-extra', 'GUIDE.md'), 'not a skill')

    pruneDeployment(root, ['plugin'])

    expect(existsSync(join(plugin, 'skills-extra', 'GUIDE.md'))).toBe(false)
  })

  it('retains skill hub assets and attribution in a pruned deployment', () => {
    const source = resolve('packages', 'dsh-tauri-skill-hub')
    const manifest = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8')) as { files: string[] }
    expect(manifest.files).toEqual(expect.arrayContaining(['NOTICE', 'skills']))
    const root = deploymentFixture()
    const plugin = join(root, 'plugin')
    const paths = [
      'NOTICE',
      join('skills', 'skill-creator', 'SKILL.md'),
      join('skills', 'skill-creator', 'LICENSE.txt'),
      join('skills', 'find-skills', 'SKILL.md'),
      join('skills', 'find-skills', 'LICENSE'),
    ]
    for (const rel of paths) {
      const target = join(plugin, rel)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, readFileSync(join(source, rel)))
    }

    pruneDeployment(root, ['plugin'])

    for (const rel of paths)
      expect(readFileSync(join(plugin, rel))).toEqual(readFileSync(join(source, rel)))
  })
})
