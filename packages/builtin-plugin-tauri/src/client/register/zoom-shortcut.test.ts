/**
 * register/zoom-shortcut.test.ts — 文档内缩放快捷键上报的回归测试。
 *
 * 锁住的契约（`apps/desktop/src/layout/shell.tsx` 的 `dsh://zoom-shortcut` 监听是接收方）：
 * 命中快捷键 → `preventDefault` + 经壳层事件上报动作；未命中不打扰页面。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { zoomShortcutFeature } from './zoom-shortcut'

// 协议字面量按宿主侧 `apps/desktop/src/layout/shell.tsx` 的 `dsh://zoom-shortcut` 监听写死。
const TYPE_ZOOM_SHORTCUT = 'dsh://zoom-shortcut'

const { emit } = vi.hoisted(() => ({ emit: vi.fn(async () => {}) }))
vi.mock('../service/tauri', () => ({ emit }))

interface Dom {
  sent: Array<{ type: string, action: string }>
  keydown: (event: Record<string, unknown>) => void
  listenerCount: () => number
  captured: () => boolean
}

/** 假 document：keydown 监听表 + 捕获标记；壳层事件收 emit。 */
function stubDom(): Dom {
  const listeners = new Set<(event: unknown) => void>()
  let captured = false
  vi.stubGlobal('document', {
    addEventListener: (_type: string, handler: (event: unknown) => void, options?: AddEventListenerOptions) => {
      captured = options?.capture === true
      listeners.add(handler)
    },
    removeEventListener: (_type: string, handler: (event: unknown) => void) => listeners.delete(handler),
  })
  return {
    get sent() {
      return emit.mock.calls.map(([type, payload]) => ({ type, ...payload as { action: string } }))
    },
    keydown: (event) => {
      for (const handler of [...listeners])
        handler(event)
    },
    listenerCount: () => listeners.size,
    captured: () => captured,
  }
}

/** 构造命中/未命中的快捷键事件（含 preventDefault 记录）。 */
function keyEvent(key: string, modifiers: { ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean } = {}) {
  const preventDefault = vi.fn()
  return { preventDefault, event: { key, ctrlKey: false, metaKey: false, altKey: false, preventDefault, ...modifiers } }
}

afterEach(() => {
  emit.mockClear()
  vi.unstubAllGlobals()
})

describe('zoomShortcutFeature', () => {
  it('命中 Ctrl+/-/0 时上报动作并 preventDefault，捕获阶段监听', () => {
    const dom = stubDom()
    const dispose = zoomShortcutFeature()
    expect(dom.captured()).toBe(true)

    const increase = keyEvent('+', { ctrlKey: true })
    const reset = keyEvent('0', { metaKey: true })
    dom.keydown(increase.event)
    dom.keydown(reset.event)

    expect(dom.sent).toEqual([
      { type: TYPE_ZOOM_SHORTCUT, action: 'increase' },
      { type: TYPE_ZOOM_SHORTCUT, action: 'reset' },
    ])
    expect(increase.preventDefault).toHaveBeenCalledTimes(1)
    expect(reset.preventDefault).toHaveBeenCalledTimes(1)

    dispose()
  })

  it('无关按键不上报也不拦截；dispose 后注销监听', () => {
    const dom = stubDom()
    const dispose = zoomShortcutFeature()

    const plain = keyEvent('a')
    const zoomWithoutModifier = keyEvent('+')
    dom.keydown(plain.event)
    dom.keydown(zoomWithoutModifier.event)
    expect(dom.sent).toEqual([])
    expect(plain.preventDefault).not.toHaveBeenCalled()

    dispose()
    expect(dom.listenerCount()).toBe(0)
    dom.keydown(keyEvent('+', { ctrlKey: true }).event)
    expect(dom.sent).toEqual([])
  })
})
