import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

function read(path: string): string {
  return readFileSync(new URL(`../apps/desktop/${path}`, import.meta.url), 'utf8')
}

describe('automatic update opt-out contract', () => {
  it('persists auto_update in the native setting with a backward-compatible default', () => {
    const source = read('apps/desktop/src-tauri/src/config/setting.rs')

    expect(source).toContain('pub auto_update: bool')
    expect(source).toContain('#[serde(default = "default_auto_update")]')
    expect(source).toMatch(/fn default_auto_update\(\) -> bool \{\s*false\s*\}/)
    expect(source).toContain('replacement.auto_update = current.auto_update;')
  })

  it('writes the switch through the native config command', () => {
    const source = read('apps/desktop/src-tauri/src/bridge/config.rs')

    expect(source).toContain('auto_update: Option<bool>')
    expect(source).toContain('attempted.auto_update = auto_update;')
  })

  it('never hands the pending installer over on exit while automatic updates are off', () => {
    const source = read('apps/desktop/src-tauri/src/service/update/pending.rs')

    expect(source).toContain('super::auto_update_enabled(app_handle)')
  })

  it('drops the pending installer as soon as the switch is turned off', () => {
    const bridge = read('apps/desktop/src-tauri/src/bridge/config.rs')
    const update = read('apps/desktop/src-tauri/src/service/update/mod.rs')

    expect(update).toContain('pub fn clear_pending_installer')
    expect(bridge).toContain('if auto_update == Some(false)')
    expect(bridge).toContain('update::clear_pending_installer(&app_handle)')
  })

  it('suppresses the silent download no matter who asks for a check', () => {
    const source = read('apps/desktop/src/store/modules/desktop-updater/store.ts')

    expect(source).toContain('if (setting.auto_update)')
    expect(source).toContain('void this.download()')
  })

  it('stops polling and silent downloads until the switch is on and settings are hydrated', () => {
    const source = read('apps/desktop/src/layout/index.tsx')

    expect(source).toContain('store.setting.hydrated')
    expect(source).toContain('store.setting.auto_update')
    expect(source).toContain('void store.desktopUpdater.check()')
  })
})
