// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { invoke } from './invoke'

interface FakeMessage {
  source: unknown
  data: unknown
}

const parentWindow = vi.hoisted(() => ({ postMessage: vi.fn() }))

let messageListener: ((event: FakeMessage) => void) | undefined
let removals = 0

beforeEach(() => {
  vi.useFakeTimers()
  messageListener = undefined
  removals = 0
  parentWindow.postMessage.mockReset()
  Object.defineProperty(window, 'parent', { configurable: true, value: parentWindow })
  vi.spyOn(window, 'addEventListener').mockImplementation((type, handler) => {
    if (type === 'message')
      messageListener = handler as (event: FakeMessage) => void
  })
  vi.spyOn(window, 'removeEventListener').mockImplementation((type) => {
    if (type === 'message')
      removals += 1
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  delete (window as { parent?: unknown }).parent
})

describe('iframe invoke timeout', () => {
  it('默认调用在 15 秒后超时', async () => {
    const pending = invoke('test-command')
    const result = expect(pending).rejects.toThrow('NODE_NOT_ANSWERED: invoke test-command timed out')

    await vi.advanceTimersByTimeAsync(15_000)

    await result
    expect(removals).toBe(1)
  })

  it('自定义超时允许耗时操作在默认时限后完成', async () => {
    const pending = invoke<string>('install', { name: 'demo' }, { timeoutMs: 90_000 })
    const settled = vi.fn()
    void pending.then(settled, settled)
    await vi.advanceTimersByTimeAsync(15_001)
    expect(settled).not.toHaveBeenCalled()

    const request = parentWindow.postMessage.mock.calls[0][0]
    expect(request.type).toBe('dsh://tauri:invoke')
    messageListener?.({ source: window.parent, data: { type: 'dsh://tauri:reply', nonce: request.nonce, ok: true, value: 'ready' } })

    await expect(pending).resolves.toBe('ready')
    expect(removals).toBe(1)
  })
})
