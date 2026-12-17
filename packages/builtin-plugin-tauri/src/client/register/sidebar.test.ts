/**
 * register/sidebar.test.ts — 侧边栏桥（壳层 ↔ 插件帧）的回归测试。
 *
 * 锁住的契约（`apps/desktop/src/layout/shell.tsx` 是发送方）：
 * `dsh://sidebar:toggle` → `ctx.layout.toggleSidebar()`；布局状态
 * `data-sidebar-collapsed` → `dsh://sidebar:collapsed` 回报；布局服务抛错上报
 * `report_plugin_error` 且不影响后续命令。仓库未装 jsdom，DOM 用 vi.stubGlobal 提供。
 */
import type { ClientContext } from '../types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sidebarFeature } from './sidebar'

// 协议字面量按宿主侧 `apps/desktop/src/layout/shell.tsx` 逐字写死，锁住线协议。
const CMD_TOGGLE = 'dsh://sidebar:toggle'
const EVENT_SIDEBAR_COLLAPSED = 'dsh://sidebar:collapsed'
const SIDEBAR_COLLAPSED_ATTRIBUTE = 'data-sidebar-collapsed'
const MOBILE_SIDEBAR_ATTRIBUTE = 'data-dsh-mobile-sidebar'

const bridge = vi.hoisted(() => ({
  emit: vi.fn(async () => {}),
  invoke: vi.fn(async () => {}),
  handlers: new Map<string, Set<(event: unknown) => void>>(),
}))

vi.mock('../service/tauri', () => ({
  emit: bridge.emit,
  invoke: bridge.invoke,
  listen: vi.fn(async (event: string, handler: (event: unknown) => void) => {
    const handlers = bridge.handlers.get(event) ?? new Set()
    bridge.handlers.set(event, handlers)
    handlers.add(handler)
    return () => handlers.delete(handler)
  }),
}))

/** 假 MutationObserver：记录回调，供测试手动触发 DOM 变化。 */
class FakeMutationObserver {
  static latest: FakeMutationObserver | undefined

  disconnects = 0

  constructor(readonly callback: MutationCallback) {
    FakeMutationObserver.latest = this
  }

  observe(): void {}

  disconnect(): void {
    this.disconnects++
  }

  takeRecords(): MutationRecord[] {
    return []
  }
}

interface Host {
  dispatch: (message: { type: string }) => void
  listenerCount: () => number
}

/** 壳层事件桥假实现：dispatch 模拟宿主按事件名投递命令。 */
function stubHost(): Host {
  return {
    dispatch: ({ type }: { type: string }) => {
      for (const handler of [...(bridge.handlers.get(type) ?? [])])
        handler({ event: type, payload: {} })
    },
    listenerCount: () => [...bridge.handlers.values()].reduce((total, handlers) => total + handlers.size, 0),
  }
}

/** 假 document：`[data-shell-overlay]` 的父节点即 AppFrame。 */
function stubDocument(collapsed: boolean): { setCollapsed: (value: boolean) => void, setMobileOwned: (value: boolean) => void } {
  let state = collapsed
  let mobileOwned = false
  const frame = { hasAttribute: (name: string) => name === SIDEBAR_COLLAPSED_ATTRIBUTE && state }
  const documentElement = {
    hasAttribute: (name: string) => name === MOBILE_SIDEBAR_ATTRIBUTE && mobileOwned,
  }
  vi.stubGlobal('document', {
    body: {},
    documentElement,
    querySelector: () => ({ parentElement: frame }),
    addEventListener: () => {},
    removeEventListener: () => {},
  })
  return {
    setCollapsed(value: boolean) {
      state = value
    },
    setMobileOwned(value: boolean) {
      mobileOwned = value
    },
  }
}

/** 最小 ctx：只用 layout 服务，其余按需补。 */
function fakeCtx(): { ctx: ClientContext, toggleSidebar: ReturnType<typeof vi.fn> } {
  const toggleSidebar = vi.fn()
  return { ctx: { layout: { toggleSidebar } } as unknown as ClientContext, toggleSidebar }
}

function collapsedReports(): boolean[] {
  return bridge.emit.mock.calls
    .filter(([event]) => event === EVENT_SIDEBAR_COLLAPSED)
    .map(([, payload]) => (payload as { collapsed: boolean }).collapsed)
}

function errorReports(): Array<Record<string, unknown>> {
  return bridge.invoke.mock.calls
    .filter(([cmd]) => cmd === 'report_plugin_error')
    .map(([, args]) => args as Record<string, unknown>)
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  bridge.handlers.clear()
  FakeMutationObserver.latest = undefined
})

describe('sidebarFeature', () => {
  it('挂载即回报折叠状态，并把 toggle 命令交给布局服务', () => {
    const host = stubHost()
    stubDocument(true)
    vi.stubGlobal('MutationObserver', FakeMutationObserver)
    const { ctx, toggleSidebar } = fakeCtx()

    const dispose = sidebarFeature.call(ctx)

    // 首次回报：应用早于插件挂载时不会产生属性变化事件。
    expect(collapsedReports()).toEqual([true])

    host.dispatch({ type: 'dsh://other' })
    expect(toggleSidebar).not.toHaveBeenCalled()

    host.dispatch({ type: CMD_TOGGLE })
    expect(toggleSidebar).toHaveBeenCalledTimes(1)
    // 正常路径不产生错误上报。
    expect(errorReports()).toEqual([])

    dispose()
  })

  it('布局服务抛错时上报插件错误，且不影响后续命令', () => {
    const host = stubHost()
    stubDocument(false)
    vi.stubGlobal('MutationObserver', FakeMutationObserver)
    const { ctx, toggleSidebar } = fakeCtx()
    toggleSidebar.mockImplementationOnce(() => {
      throw new Error('layout unavailable')
    })

    const dispose = sidebarFeature.call(ctx)
    host.dispatch({ type: CMD_TOGGLE })

    const errors = errorReports()
    expect(errors).toHaveLength(1)
    expect(errors[0]?.id).toBe('dsh-tauri')
    expect(errors[0]?.error).toContain('layout unavailable')
    expect(errors[0]?.action).toBe('runtime')

    // 抛错不摘监听：后续命令照常执行。
    host.dispatch({ type: CMD_TOGGLE })
    expect(toggleSidebar).toHaveBeenCalledTimes(2)

    dispose()
  })

  it('折叠属性变化会回报一次，dispose 后停止', async () => {
    const host = stubHost()
    const frame = stubDocument(false)
    vi.stubGlobal('MutationObserver', FakeMutationObserver)
    const { ctx, toggleSidebar } = fakeCtx()

    const dispose = sidebarFeature.call(ctx)
    expect(collapsedReports()).toEqual([false])

    frame.setCollapsed(true)
    FakeMutationObserver.latest?.callback([], FakeMutationObserver.latest as unknown as MutationObserver)
    expect(collapsedReports()).toEqual([false, true])

    dispose()
    await vi.waitFor(() => expect(host.listenerCount()).toBe(0))
    expect(FakeMutationObserver.latest?.disconnects).toBe(1)

    frame.setCollapsed(false)
    host.dispatch({ type: CMD_TOGGLE })
    expect(collapsedReports()).toEqual([false, true])
    expect(toggleSidebar).not.toHaveBeenCalled()
  })

  /** 已退役的移动端抽屉所有权：移动 UI 删除后此契约不再由实现提供。 */
  it('defers bridge ownership to the mobile drawer and resumes after handoff', () => {
    const host = stubHost()
    const frame = stubDocument(false)
    vi.stubGlobal('MutationObserver', FakeMutationObserver)
    const { ctx, toggleSidebar } = fakeCtx()

    const dispose = sidebarFeature.call(ctx)
    frame.setMobileOwned(true)
    host.dispatch({ type: CMD_TOGGLE })
    FakeMutationObserver.latest?.callback([], FakeMutationObserver.latest as unknown as MutationObserver)
    expect(toggleSidebar).not.toHaveBeenCalled()
    expect(collapsedReports()).toEqual([false])

    frame.setMobileOwned(false)
    FakeMutationObserver.latest?.callback([], FakeMutationObserver.latest as unknown as MutationObserver)
    expect(collapsedReports()).toEqual([false, false])
    host.dispatch({ type: CMD_TOGGLE })
    expect(toggleSidebar).toHaveBeenCalledTimes(1)

    dispose()
  })
})
