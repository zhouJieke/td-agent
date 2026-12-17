// @vitest-environment jsdom
import postcss from 'postcss'
import { describe, expect, it } from 'vitest'
import globalStyle from './global.cssr'

it.each([['模型', 'div'], ['Agent 预设', 'section'], ['第三方插件', 'main']])('桌面设置解除%s页面宽度限制但保留嵌套插槽宽度', (_, tag) => {
  const fixture = document.createElement('div')
  fixture.innerHTML = `
    <style>.page { width: 720px; max-width: 720px } .field { max-width: 240px } ${globalStyle.render()}</style>
    <div data-slot-sidebar="dsh-tauri-ui">
      <div data-slot="settings.section" style="display:contents">
        <div data-slot-item style="display:contents">
          <${tag} class="page">
            <div data-slot="settings.general.group" style="display:contents">
              <div data-slot-item style="display:contents"><div class="field"></div></div>
            </div>
          </${tag}>
        </div>
      </div>
    </div>`
  document.body.append(fixture)
  try {
    const page = fixture.querySelector('.page')!
    expect(getComputedStyle(page).width).toBe('100%')
    expect(getComputedStyle(page).boxSizing).toBe('border-box')
    expect(getComputedStyle(page).maxWidth).toBe('none')
    expect(getComputedStyle(page.querySelector('.field')!).maxWidth).toBe('240px')
    page.closest('[data-slot-sidebar]')!.removeAttribute('data-slot-sidebar')
    expect(getComputedStyle(page).width).toBe('720px')
    expect(getComputedStyle(page).maxWidth).toBe('720px')
  }
  finally {
    fixture.remove()
  }
})

describe('conversation input dock stack', () => {
  const rules: Record<string, Record<string, string>> = {}
  postcss.parse(globalStyle.render()).walkRules((rule) => {
    if (rule.selector.includes('conversation.input.dock')) {
      rules[rule.selector] = {}
      rule.walkDecls((decl) => {
        rules[rule.selector][decl.prop] = decl.value
      })
    }
  })

  const dock = '[data-slot="conversation.input.dock"]:has(> :nth-child(3 of :not([data-dsh-tauri-worktree-mode-anchor])))'

  it.each([
    [2, 'scale(0.98)'],
    [3, 'scale(0.96)'],
    [4, 'scale(0.94)'],
  ])('reduces the real height of non-anchor child %s when collapsed', (index, transform) => {
    expect(rules[`${dock}:not(:has(> :not([data-dsh-tauri-worktree-mode-anchor]):hover)):not(:focus-within) > :nth-last-child(${index} of :not([data-dsh-tauri-worktree-mode-anchor]))`]).toEqual({ height: '12px', transform })
  })

  it.each([2, 3, 4])('restores non-anchor child %s on hover or focus', (index) => {
    expect(rules[`${dock}:is(:has(> :not([data-dsh-tauri-worktree-mode-anchor]):hover), :focus-within) > :nth-last-child(${index} of :not([data-dsh-tauri-worktree-mode-anchor]))`]).toEqual({ 'transform': 'scale(1)', 'margin-bottom': '6px', 'overflow': 'visible' })
    expect(rules[`${dock} > :nth-last-child(${index} of :not([data-dsh-tauri-worktree-mode-anchor]))`]).toEqual({
      'position': 'relative',
      'height': 'auto',
      'min-height': '0',
      'margin-block': '0',
      'box-sizing': 'border-box',
      'overflow': 'clip',
      'transform-origin': 'top center',
      'interpolate-size': 'allow-keywords',
      'transition': 'height 220ms ease, transform 220ms ease, margin-bottom 220ms ease',
    })
  })

  it('adds no stack declarations to the last child or children earlier than the fourth last', () => {
    expect(Object.keys(rules).filter(selector => selector.includes(':nth-last-child(') && !selector.endsWith('::after'))).toHaveLength(9)
    expect(Object.keys(rules).some(selector => selector.includes(':nth-last-child(1 '))).toBe(false)
    expect(Object.keys(rules).some(selector => selector.includes(':nth-last-child(5 '))).toBe(false)
  })
})
