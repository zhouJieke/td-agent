import { describe, expect, it } from 'vitest'
import { readLocale, readSource } from './setup/read-source'

const navbarSource = readSource('apps/desktop/src/layout/navbar/navbar.tsx')

const zhCN = readLocale('zh-CN')
const enUS = readLocale('en-US')

describe('「运行」菜单标签', () => {
  it('菜单按钮改用 menu.run，不再复用 app.config（对话框标题仍归 app.config）', () => {
    // 断言键→渲染位置的关系：只改语言包不改按钮（或改错按钮）都判红。
    expect(navbarSource).toMatch(/aria-label=\{t\('menu\.run'\)\}/)
    expect(navbarSource).toMatch(/\{t\('menu\.run'\)\}/)
    expect(navbarSource).not.toContain('t(\'app.config\')')
  })

  it('zh/en 两个语言包都提供 menu.run', () => {
    // 断言键→值：token 出现在无关位置（如注释）不算通过。
    expect(zhCN['menu.run']).toBe('运行')
    expect(enUS['menu.run']).toBe('Run')
  })
})
