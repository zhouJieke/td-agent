import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { store } from '../store'
import { registerDesktopUpdate } from './desktop-update'

const mocks = vi.hoisted(() => ({
  native: true,
  listen: vi.fn(),
  emit: vi.fn(),
}))

vi.mock('dsh-tauri/client', async () => ({
  ...await import('../../../../builtin-plugin-tauri/src/client/register'),
  ...await import('../../../../builtin-plugin-tauri/src/client/modules/valtio-define'),
  isTauri: () => mocks.native,
  listen: mocks.listen,
  emit: mocks.emit,
}))

let dispose: (() => void) | undefined

beforeEach(() => {
  mocks.native = true
  mocks.listen.mockReset().mockResolvedValue(vi.fn())
  mocks.emit.mockReset().mockResolvedValue(undefined)
  store.desktopUpdate.setStatus(null)
})

afterEach(() => {
  dispose?.()
  dispose = undefined
  vi.restoreAllMocks()
})

it('requests the current state after subscribing and follows subsequent update changes', async () => {
  dispose = registerDesktopUpdate.call({})
  expect(mocks.emit).not.toHaveBeenCalled()
  await Promise.resolve()
  expect(mocks.listen).toHaveBeenCalledWith('dsh://desktop-update:state', expect.any(Function))
  expect(mocks.emit).toHaveBeenCalledExactlyOnceWith('dsh://desktop-update:ready')
  const receive = mocks.listen.mock.calls[0][1]
  const status = { version: '0.39.0', downloaded: false, downloading: false, progress: 0 }
  receive({ payload: status })
  expect(store.desktopUpdate.status).toEqual(status)
  receive({ payload: { ...status, downloading: true, progress: 42 } })
  expect(store.desktopUpdate.status).toEqual({ ...status, downloading: true, progress: 42 })
  receive({ payload: null })
  expect(store.desktopUpdate.status).toBeNull()
  receive({ payload: status })
  dispose()
  expect(store.desktopUpdate.status).toBeNull()
  expect(await mocks.listen.mock.results[0].value).toHaveBeenCalledTimes(1)
})

it('releases a subscription that finishes after the plugin was unloaded', async () => {
  const pending = Promise.withResolvers<() => void>()
  mocks.listen.mockReturnValue(pending.promise)
  dispose = registerDesktopUpdate.call({})
  dispose()
  const off = vi.fn()
  pending.resolve(off)
  await Promise.resolve()
  expect(off).toHaveBeenCalledTimes(1)
  expect(mocks.emit).not.toHaveBeenCalled()
  mocks.listen.mock.calls[0][1]({ payload: { version: 'stale' } })
  expect(store.desktopUpdate.status).toBeNull()
})

it('leaves browser-only clients without a desktop download entry', () => {
  mocks.native = false
  dispose = registerDesktopUpdate.call({})
  expect(mocks.listen).not.toHaveBeenCalled()
  expect(store.desktopUpdate.status).toBeNull()
})
