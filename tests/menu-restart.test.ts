import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const builderSource = readFileSync(new URL('../apps/desktop/src-tauri/src/desktop/builder.rs', import.meta.url), 'utf8')
const i18nSource = readFileSync(new URL('../apps/desktop/src-tauri/src/config/i18n.rs', import.meta.url), 'utf8')
const menuActionsSource = readFileSync(new URL('../apps/desktop/src/layout/macos-menu-actions.tsx', import.meta.url), 'utf8')

describe('menu restart backend contract', () => {
  it('installs desktop-restart in the Run submenu', () => {
    const runMenu = builderSource.match(/"desktop-run-menu",[\s\S]*?&\[([^\]]+)\]/)
    expect(runMenu).not.toBeNull()
    expect(runMenu![1]).toContain('&restart')
  })

  it('emits macos-menu-action for desktop-restart in on_menu_event', () => {
    expect(builderSource).toContain('desktop-restart')
    expect(builderSource).toContain('desktop-copy-run-logs')
  })

  it('provides menu.restart i18n key with zh/en translations', () => {
    expect(i18nSource).toMatch(
      /"menu\.restart"\s*=>\s*\("重启 Harness",\s*"Restart Harness"/,
    )
  })
})

describe('menu restart frontend contract', () => {
  it('subscribes to the macOS menu event in the shell menu receiver', () => {
    expect(menuActionsSource).toContain('useListen<string>')
    expect(menuActionsSource).toContain('\'macos-menu-action\'')
  })

  it('dispatches every native menu action', () => {
    for (const action of [
      'desktop-config',
      'desktop-about',
      'desktop-copy-run-logs',
      'desktop-check-update',
      'desktop-restart',
      'desktop-keyboard-shortcuts',
    ]) {
      expect(menuActionsSource).toContain(`case '${action}':`)
    }
  })

  it('dispatches desktop-restart to store.harness.restart()', () => {
    expect(menuActionsSource).toMatch(
      /case 'desktop-restart':\s*void store\.harness\.restart\(\)/,
    )
  })
})
