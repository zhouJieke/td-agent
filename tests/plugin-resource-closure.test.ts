import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { readManifest } from '../scripts/bundle-metadata.mjs'

const BUNDLE_MANIFEST = new URL('../packages/builtin-plugin-bundle/package.json', import.meta.url)
const RESOURCE_NODE_MODULES = new URL(process.env.DSH_PLUGIN_RESOURCES_URL ?? '../apps/desktop/src-tauri/resources/node_modules/', import.meta.url)
const DSH_STATIC_IMPORT = /\b(?:from|import)\s*['"]@deepseek-ai\/[^'"]+['"]|\brequire\s*\(\s*['"]@deepseek-ai\/[^'"]+['"]\s*\)/

interface PluginManifest {
  name?: unknown
  dependencies?: Record<string, unknown>
  dsh?: unknown
  main?: unknown
}

function readJson(url: URL | string): PluginManifest {
  return JSON.parse(readFileSync(url, 'utf8')) as PluginManifest
}

function bundledPluginNames(): string[] {
  return Object.keys(readJson(BUNDLE_MANIFEST).dependencies ?? {})
}

function packageJsonFiles(root: URL): string[] {
  const files: string[] = []
  for (const entry of readdirSync(root, { withFileTypes: true, recursive: true })) {
    if (entry.isFile() && entry.name === 'package.json')
      files.push(join(entry.parentPath, entry.name))
  }
  return files
}

it('registers every shipped desktop plugin in the startup manifest', () => {
  const manifest = readManifest(fileURLToPath(new URL('../', import.meta.url)))
  const plugins = manifest.plugins as { 'built-in': Array<{ id: string }> }
  expect(plugins['built-in'].map(plugin => plugin.id).sort()).toEqual(bundledPluginNames().sort())
})

describe('bundled plugin resource closure', () => {
  it('contains every bundled plugin with a valid entry', () => {
    for (const name of bundledPluginNames()) {
      const manifestUrl = new URL(`${name}/package.json`, RESOURCE_NODE_MODULES)
      expect(() => readJson(manifestUrl)).not.toThrow()
      const manifest = readJson(manifestUrl)
      expect(typeof manifest.dsh === 'object' && manifest.dsh !== null && !Array.isArray(manifest.dsh)).toBe(true)
      if (typeof manifest.main === 'string')
        expect(statSync(new URL(`${name}/${manifest.main}`, RESOURCE_NODE_MODULES)).isFile()).toBe(true)
    }
  })

  it('does not ship build tools in any nested package', () => {
    const excludedPackages = packageJsonFiles(RESOURCE_NODE_MODULES)
      .filter(file => ['date-fns', 'typescript', '@genapi/shared'].includes(String(readJson(pathToFileURL(file)).name)))

    expect(excludedPackages).toEqual([])
  })

  it('keeps workspace-owned host modules loader-resolved', () => {
    const dependencies = readJson(BUNDLE_MANIFEST).dependencies ?? {}
    const names = Object.keys(dependencies).filter(name => String(dependencies[name]).startsWith('workspace:'))
    for (const name of names) {
      const manifestUrl = new URL(`${name}/package.json`, RESOURCE_NODE_MODULES)
      const manifest = readJson(manifestUrl)
      if (typeof manifest.main !== 'string')
        continue

      const entryUrl = new URL(`${name}/${manifest.main}`, RESOURCE_NODE_MODULES)
      expect(statSync(entryUrl).isFile()).toBe(true)
      expect(readFileSync(entryUrl, 'utf8')).not.toMatch(DSH_STATIC_IMPORT)
    }
  })
})
