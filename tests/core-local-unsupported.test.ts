import { describe, expect, it } from 'vitest'
import { compareVersions, isCoreUnsupported, MIN_SUPPORTED_CORE_SERIES, MIN_SUPPORTED_CORE_VERSION } from '@/utils/core-version'
import { readSource } from './setup/read-source'

const coreSource = readSource('apps/desktop/src/ui/config/core.tsx')
const manifest = JSON.parse(
  readSource('apps/desktop/src-tauri/resources/manifest.jsonc').replace(/^\s*\/\/.*$/gm, ''),
) as {
  engines: { dsh: { minimum: string } }
  dependencies: { dsh: { engine: { minimum: string } } }
}

const minimum = manifest.engines.dsh.minimum

function localPredicateSource(): string {
  const start = coreSource.indexOf('function isUnsupportedLocal')
  expect(start).toBeGreaterThan(-1)
  const end = coreSource.indexOf('\n}', start)
  expect(end).toBeGreaterThan(start)
  return coreSource.slice(start, end + 2)
}

describe('local core compatibility baseline', () => {
  it('前端最低支持版本与系列来自资源清单，且与依赖声明一致', () => {
    expect(MIN_SUPPORTED_CORE_VERSION).toBe(minimum)
    expect(MIN_SUPPORTED_CORE_SERIES).toBe(minimum.split('.').slice(0, 2).join('.'))
    expect(manifest.dependencies.dsh.engine.minimum).toBe(minimum)
  })

  it('清单不再声明推荐版本，最低支持版本即唯一门槛', () => {
    expect('recommend' in manifest.engines.dsh).toBe(false)
    expect(compareVersions(minimum, minimum)).toBe(0)
    expect(isCoreUnsupported(minimum)).toBe(false)
  })

  it.each(['0.3.0-alpha.1', '0.3.0-beta.1', '0.3.0-rc.1', '0.3.0', '0.3.1', 'dsh-0.3.0-2'])('不低于下限的同系列核心 %s 受支持', (version) => {
    expect(isCoreUnsupported(version)).toBe(false)
  })

  it.each(['0.2.1-rc.2', '0.3.0-alpha.0', '0.4.0-alpha.1', 'dsh-0.2.1-2', ''])('低于下限或跨系列的核心 %s 判为不兼容', (version) => {
    expect(isCoreUnsupported(version)).toBe(true)
  })
})

describe('config core panel local compatibility predicate', () => {
  it('仅对存在的本地核心复用最低支持版本判据，不复用推荐版本', () => {
    const predicate = localPredicateSource()
    expect(predicate).toContain('return core.source === \'local\' && core.present && isUnsupportedCore(core)')
    expect(predicate).not.toContain('recommendedVersion')
    expect(coreSource).toContain('return isCoreUnsupported(core.version || core.tag)')
  })

  it('「不兼容」提示引用最低支持版本，而不是推荐版本', () => {
    expect(coreSource).toContain('t(\'core.local_unsupported_hint\', { series: MIN_SUPPORTED_CORE_SERIES, version: MIN_SUPPORTED_CORE_VERSION })')
  })
})
