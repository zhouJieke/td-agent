import { beforeEach, describe, expect, it, vi } from 'vitest'
import { registerSettingsOpen, SETTINGS_OPEN_MESSAGE } from './settings-open'

const mocks = vi.hoisted(() => ({
  openAt: vi.fn(),
}))

vi.mock('dsh-tauri/client', () => ({
  defineRegister: (feature: (...args: never[]) => void) => feature,
}))

vi.mock('../store/modules/settings', () => ({
  settings: { openAt: mocks.openAt },
}))

describe('registerSettingsOpen', () => {
  beforeEach(() => {
    mocks.openAt.mockClear()
  })

  it('opens the settings overlay at the requested section on the host message', () => {
    const listenEvent = vi.fn((_event: string, handler: (event: unknown) => void) => {
      handler({ payload: { section: 'dsh-tauri-model-sync' } })
      return () => {}
    })
    const controller = { add: vi.fn(), listenEvent }
    ;(registerSettingsOpen as (controller: unknown) => void)(controller)
    expect(listenEvent).toHaveBeenCalledOnce()
    expect(listenEvent.mock.calls[0]?.[0]).toBe(SETTINGS_OPEN_MESSAGE)
    expect(mocks.openAt).toHaveBeenCalledWith('dsh-tauri-model-sync')
  })

  it('ignores non-string sections and opens without a target', () => {
    const listenEvent = vi.fn((_event: string, handler: (event: unknown) => void) => {
      handler({ payload: { section: 42 } })
      handler({ payload: {} })
      handler({ section: 'dsh-tauri-model' })
      return () => {}
    })
    ;(registerSettingsOpen as (controller: unknown) => void)({ add: vi.fn(), listenEvent })
    expect(mocks.openAt).toHaveBeenNthCalledWith(1, undefined)
    expect(mocks.openAt).toHaveBeenNthCalledWith(2, undefined)
    expect(mocks.openAt).toHaveBeenNthCalledWith(3, undefined)
  })
})
