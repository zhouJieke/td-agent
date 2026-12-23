// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { store } from '@/store'
import { App } from './index'

const mocks = vi.hoisted(() => ({
  label: 'main',
  check: vi.fn(),
  emitTo: vi.fn(),
  open: vi.fn(),
  listeners: new Map<string, (event: { payload: unknown }) => void>(),
}))

vi.mock('@/store', async () => {
  const { defineStore } = await import('valtio-define')
  return { store: {
    setting: defineStore({ state: () => ({ hydrated: false, auto_update: false, installed: true }) }),
    desktopUpdater: defineStore({
      state: () => ({ updateInfo: null, downloading: false, downloadProgress: 0, downloadError: null }),
      actions: { check: () => mocks.check(), notify: vi.fn() },
    }),
    harness: defineStore({ state: () => ({ status: 'ready' }), actions: { startup: vi.fn() } }),
    harnessUpdater: defineStore({ state: () => ({ updateInfo: null, updating: false }), actions: { checkForUpdate: vi.fn() } }),
  } }
})
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ setQueryData: vi.fn() }) }))
vi.mock('@overlastic/react', () => ({ useOverlay: () => mocks.open }))
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ label: mocks.label }) }))
vi.mock('@tauri-apps/api/event', () => ({
  emitTo: mocks.emitTo,
  listen: (event: string, handler: (event: { payload: unknown }) => void) => {
    mocks.listeners.set(event, handler)
    return Promise.resolve(() => mocks.listeners.delete(event))
  },
}))
vi.mock('@/hooks/use-listen', () => ({ useListen: (event: string, handler: (event: { payload: unknown }) => void) => mocks.listeners.set(event, handler) }))
vi.mock('@/hooks/use-restart-settlement', () => ({ useRestartSettlement: vi.fn() }))
vi.mock('@/hooks/use-theme-adaptive', () => ({ useThemeAdaptive: vi.fn() }))
vi.mock('@/hooks/use-wakelock-release', () => ({ useWakelockRelease: vi.fn() }))
vi.mock('@/hooks/use-window-chrome', () => ({ useFrameChrome: vi.fn() }))
vi.mock('@/ui/dialog/update', () => ({ DesktopUpdateDialog: () => null }))
vi.mock('@/ui/plugin/recovery', () => ({ Recovery: () => null }))
vi.mock('./shell', () => ({ Shell: () => null }))
vi.mock('../i18n', () => ({}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

beforeEach(() => {
  mocks.label = 'main'
  mocks.check.mockReset().mockResolvedValue(null)
  mocks.open.mockReset().mockResolvedValue(undefined)
  mocks.emitTo.mockReset().mockResolvedValue(undefined)
  mocks.listeners.clear()
  store.setting.$patch({ hydrated: false, auto_update: false })
  store.desktopUpdater.$patch({ updateInfo: null, downloading: false, downloadProgress: 0, downloadError: null })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it.each([false, true])('checks once after settings hydration with automatic updates=%s', async (autoUpdate) => {
  store.setting.auto_update = autoUpdate
  const view = render(<App />)
  expect(mocks.check).not.toHaveBeenCalled()
  await act(async () => {
    store.setting.hydrated = true
  })
  await waitFor(() => expect(mocks.check).toHaveBeenCalledTimes(1))
  view.rerender(<App />)
  expect(mocks.check).toHaveBeenCalledTimes(1)
  await act(async () => {
    store.setting.auto_update = !autoUpdate
    store.setting.hydrated = false
  })
  await act(async () => {
    store.setting.hydrated = true
  })
  expect(mocks.check).toHaveBeenCalledTimes(1)
})

it('does not check from a secondary window', async () => {
  mocks.label = 'window-2'
  store.setting.hydrated = true
  render(<App />)
  await act(async () => {})
  expect(mocks.check).not.toHaveBeenCalled()
})

it('waits for the hosted service document instead of checking in the bootstrap document', async () => {
  vi.stubGlobal('__DSH_HOSTED__', true)
  store.setting.hydrated = true
  const boot = render(<App />)
  await act(async () => {})
  expect(mocks.check).not.toHaveBeenCalled()
  boot.unmount()
  vi.stubGlobal('__DSH_BOOT__', { entries: [] })
  render(<App />)
  await waitFor(() => expect(mocks.check).toHaveBeenCalledTimes(1))
})

it('keeps the application usable when the startup check fails', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
  mocks.check.mockRejectedValue(new Error('offline'))
  store.setting.hydrated = true
  const view = render(<App />)
  await waitFor(() => expect(mocks.check).toHaveBeenCalledTimes(1))
  view.rerender(<App />)
  expect(view.getByTestId('dsh-shell-root')).not.toBeNull()
  expect(mocks.check).toHaveBeenCalledTimes(1)
  expect(warning).toHaveBeenCalledWith('[DesktopUpdater] startup update check failed:', expect.any(Error))
})

it('publishes current update state on plugin readiness and opens the requested update dialog', async () => {
  render(<App />)
  await act(async () => {})
  expect(mocks.listeners.has('dsh://desktop-update:ready')).toBe(true)
  mocks.emitTo.mockClear()
  act(() => mocks.listeners.get('dsh://desktop-update:ready')!({ payload: undefined }))
  expect(mocks.emitTo).toHaveBeenCalledExactlyOnceWith({ kind: 'Window', label: 'main' }, 'dsh://desktop-update:state', null)
  await act(async () => {
    store.desktopUpdater.updateInfo = { version: '0.39.0', currentVersion: '0.38.0', tag: 'v0.39.0', publishedAt: '', url: '', assetName: '', path: '', downloaded: false }
  })
  expect(mocks.emitTo).toHaveBeenLastCalledWith({ kind: 'Window', label: 'main' }, 'dsh://desktop-update:state', { version: '0.39.0', downloaded: false, downloading: false, progress: 0 })
  act(() => mocks.listeners.get('dsh://desktop-update:open')!({ payload: undefined }))
  expect(mocks.open).toHaveBeenCalledExactlyOnceWith()
})
