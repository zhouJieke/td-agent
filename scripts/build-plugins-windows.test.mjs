import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { pruneDeployment } from './build-plugins.ts'

vi.mock('node:path', async (importOriginal) => {
  const path = await importOriginal()
  return {
    ...path,
    sep: '\\',
    relative: (...args) => path.relative(...args).split(path.sep).join('\\'),
  }
})

const roots = []

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true })
})

function fixture(name, browserFile) {
  const root = mkdtempSync(join(tmpdir(), 'plugin-deploy-windows-'))
  roots.push(root)
  const dir = join(root, name)
  mkdirSync(dirname(join(dir, browserFile)), { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, main: 'index.js' }))
  writeFileSync(join(dir, 'index.js'), 'module.exports = 42')
  writeFileSync(join(dir, browserFile), 'require("./browser-only-missing.js")')
  return { root, dir }
}

it.each([
  ['pngjs', 'browser.js'],
  ['encoding-japanese', 'encoding.js'],
  ['puppeteer-core', 'lib/es5-iife/puppeteer-core-browser.js'],
  ['dingtalk-stream', 'vite-node.mjs'],
])('在 Windows 部署校验中跳过 %s 的浏览器入口并保留可加载的宿主入口', (name, browserFile) => {
  const { root, dir } = fixture(name, browserFile)
  pruneDeployment(root, [name])
  expect(createRequire(join(root, 'consumer.cjs'))(dir)).toBe(42)
  expect(readFileSync(join(dir, browserFile), 'utf8')).toBe('require("./browser-only-missing.js")')
})

it('在 Windows 部署校验中仍拒绝宿主入口缺失的相对依赖', () => {
  const { root, dir } = fixture('pngjs', 'browser.js')
  writeFileSync(join(dir, 'index.js'), 'require("./runtime-missing.js")')
  expect(() => pruneDeployment(root, ['pngjs'])).toThrow('pngjs\\index.js -> ./runtime-missing.js')
})
