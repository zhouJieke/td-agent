import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const builderSource = readFileSync(new URL('../apps/desktop/src-tauri/src/desktop/builder.rs', import.meta.url), 'utf8')
const i18nSource = readFileSync(new URL('../apps/desktop/src-tauri/src/config/i18n.rs', import.meta.url), 'utf8')
const navbarSource = readFileSync(new URL('../apps/desktop/src/layout/navbar/navbar.tsx', import.meta.url), 'utf8')

function submenuItems(id: string): string[] {
  const match = builderSource.match(new RegExp(`"${id}",\\s*crate::config::i18n::t\\("[^"]+"\\),\\s*true,\\s*&\\[([\\s\\S]*?)\\],?\\s*\\)`))
  expect(match, `${id} must be installed with native menu items`).not.toBeNull()
  return match![1].match(/&\w+(?:\[\d+\])?/g) ?? []
}

describe('企业版原生菜单收敛', () => {
  it('运行子菜单只保留重启，不暴露档案 / 插件 / 核心入口', () => {
    expect(submenuItems('desktop-run-menu')).toEqual(['&restart'])
    for (const action of ['desktop-profiles', 'desktop-plugins', 'desktop-harness'])
      expect(builderSource).not.toContain(`"${action}"`)
    for (const key of ['menu.profiles', 'menu.plugins', 'menu.harness'])
      expect(builderSource).not.toContain(`"${key}"`)
  })

  it('帮助菜单不暴露反馈入口', () => {
    expect(submenuItems('desktop-help-menu')).not.toContain('&desktop_feedback')
    expect(submenuItems('desktop-help-menu')).not.toContain('&harness_feedback')
    for (const action of ['desktop-feedback', 'desktop-harness-feedback'])
      expect(builderSource).not.toContain(`"${action}"`)
    expect(navbarSource).not.toContain('feedback')
  })

  it('保留手动检查更新入口并仅保留设置菜单项', () => {
    expect(builderSource).toContain('"desktop-check-update"')
    expect(builderSource).toContain('&check_update')
    const configItem = new RegExp(`MenuItem::with_id\\(\\s*app,\\s*"desktop-config",\\s*crate::config::i18n::t\\("menu.settings"\\)`)
    expect(builderSource).toMatch(configItem)
    expect(i18nSource).toContain('"menu.settings" =>')
    expect(i18nSource).not.toContain('"menu.profiles" =>')
    expect(i18nSource).not.toContain('"menu.plugins" =>')
    expect(i18nSource).not.toContain('"menu.harness" =>')
  })
})
