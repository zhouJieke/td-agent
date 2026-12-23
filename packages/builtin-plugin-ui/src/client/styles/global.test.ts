// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { mountStyle } from '../utils/style'
import globalStyle, { GLOBAL_STYLE_ID } from './global.cssr'

it('任务、目标和队列共存时，全局样式保留输入框上方的原生间距和栏高', () => {
  const dock = document.createElement('div')
  dock.dataset.slot = 'conversation.input.dock'
  const entries = ['todo', 'goal', 'queue'].map(id => Object.assign(document.createElement('div'), { id }))
  dock.append(...entries)
  document.body.append(dock)

  function layout() {
    const { display, rowGap } = getComputedStyle(dock)
    const bars = entries.map((entry) => {
      const { height, marginBlock, overflow, transform, transition } = getComputedStyle(entry)
      return { height, marginBlock, overflow, transform, transition }
    })
    return { display, rowGap, bars }
  }

  const native = layout()
  const unmount = mountStyle(globalStyle, GLOBAL_STYLE_ID)
  try {
    expect(layout()).toEqual(native)
  }
  finally {
    unmount()
    dock.remove()
  }
})

it('推荐模块保留挂载时隐藏设置入口和推荐卡片，并保留授权卡片', () => {
  const fixture = document.createElement('div')
  fixture.innerHTML = `
    <div data-slot="settings.general.group.display.item">
      <div data-slot-item data-plugin="@deepseek-ai/dsh-client-ui-action-cards" style="display:contents"><button>推荐开关</button></div>
      <div data-slot-item data-plugin="dsh-tauri-notification" style="display:contents"><button>通知开关</button></div>
    </div>
    <div data-slot="conversation.chat.turnTail">
      <section data-action-card="page" data-action="create_personalized_page"></section>
      <section data-action-card="plugin" data-action="enable_official_plugin"></section>
      <section data-action-card="permission" data-action="authorize_application"></section>
    </div>`
  document.body.append(fixture)
  const settings = fixture.querySelector('[data-plugin="@deepseek-ai/dsh-client-ui-action-cards"]')!
  const notification = fixture.querySelector('[data-plugin="dsh-tauri-notification"]')!
  const page = fixture.querySelector('[data-action-card="page"]')!
  const plugin = fixture.querySelector('[data-action-card="plugin"]')!
  const permission = fixture.querySelector('[data-action-card="permission"]')!
  const unmount = mountStyle(globalStyle, GLOBAL_STYLE_ID)
  try {
    expect(getComputedStyle(settings.firstElementChild!).display).toBe('none')
    expect(getComputedStyle(page).display).toBe('none')
    expect(getComputedStyle(plugin).display).toBe('none')
    expect(getComputedStyle(notification).display).toBe('contents')
    expect(getComputedStyle(permission).display).not.toBe('none')
    expect(settings.querySelector('button')?.textContent).toBe('推荐开关')
    unmount()
    expect(getComputedStyle(settings).display).toBe('contents')
    expect(getComputedStyle(settings.firstElementChild!).display).not.toBe('none')
    expect(getComputedStyle(page).display).not.toBe('none')
    expect(getComputedStyle(plugin).display).not.toBe('none')
  }
  finally {
    if (document.querySelector(`style[cssr-id="${GLOBAL_STYLE_ID}"]`))
      unmount()
    fixture.remove()
  }
})
