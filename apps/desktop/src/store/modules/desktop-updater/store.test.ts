import type { DesktopUpdateInfo } from './types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  isMac: false,
  invoke: vi.fn(),
  listen: vi.fn(),
  toast: Object.assign(vi.fn(), { close: vi.fn(), update: vi.fn() }),
}))

vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }))
vi.mock('@tauri-apps/api/event', () => ({ listen: mocks.listen }))
vi.mock('i18next', () => ({ default: { t: (key: string) => key } }))
vi.mock('@/utils/toast', () => ({ toast: mocks.toast }))
vi.mock('@/utils/window-frame', () => ({
  get IS_MACOS() {
    return mocks.isMac
  },
}))

const UPDATE: DesktopUpdateInfo = {
  version: '0.22.4',
  currentVersion: '0.22.3',
  tag: 'v0.22.4',
  publishedAt: '2026-10-08T00:00:00Z',
  url: 'https://example.test/v0.22.4',
  assetName: 'desktop-installer.exe',
  path: 'C:/desktop-installer.exe',
  downloaded: true,
}

let desktopUpdater: (typeof import('./store'))['desktopUpdater']

beforeEach(async () => {
  mocks.isMac = false
  vi.resetModules()
  mocks.invoke.mockReset()
  mocks.listen.mockReset().mockResolvedValue(() => {})
  mocks.toast.mockReset().mockReturnValue('update-toast')
  mocks.toast.close.mockReset()
  mocks.toast.update.mockReset()
  ;({ desktopUpdater } = await import('./store'))
})

afterEach(() => {
  vi.restoreAllMocks()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((done, fail) => {
    resolve = done
    reject = fail
  })
  return { promise, resolve, reject }
}

describe('desktop updater operation coordination', () => {
  it('only accepts installation stages while actively opening an installer and resets on retry', async () => {
    mocks.isMac = true
    desktopUpdater.updateInfo = UPDATE
    const pending = deferred<void>()
    mocks.invoke.mockReturnValueOnce(pending.promise).mockResolvedValueOnce(undefined)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const report = mocks.listen.mock.calls.find(([event]) => event === 'desktop-install-progress')![1]
    const run = desktopUpdater.downloadAndOpen()
    expect(desktopUpdater.installStage).toBe('verify')
    report({ payload: 'mount' })
    expect(desktopUpdater.installStage).toBe('mount')
    pending.reject('UPDATE_INSTALL_START: failed')
    await expect(run).resolves.toBe(false)
    report({ payload: 'stop' })
    expect(desktopUpdater.installStage).toBeNull()
    const retry = desktopUpdater.downloadAndOpen()
    expect(desktopUpdater.installStage).toBe('verify')
    await expect(retry).resolves.toBe(true)
    expect(desktopUpdater.installStage).toBeNull()
  })

  it('reports macOS installation handoff without claiming the update has finished', async () => {
    mocks.isMac = true
    desktopUpdater.updateInfo = UPDATE
    mocks.invoke.mockResolvedValue(undefined)
    await expect(desktopUpdater.downloadAndOpen()).resolves.toBe(true)
    expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith('open_desktop_installer', { path: UPDATE.path })
    expect(mocks.toast).toHaveBeenCalledExactlyOnceWith('update.macos_installing', {
      variant: 'default',
      placement: 'bottom end',
    })
  })

  it.each([
    ['UPDATE_INSTALL_PERMISSION: read-only parent', 'update.macos_install_location'],
    ['UPDATE_INSTALL_LOCATION: translocated', 'update.macos_install_location'],
    ['UPDATE_SIGNATURE_INVALID: wrong signer', 'update.signature_failed'],
    ['UPDATE_NOTARIZATION_INVALID: rejected', 'update.signature_failed'],
    ['UPDATE_INSTALL_START: helper exited', 'update.macos_install_failed'],
  ])('keeps the macOS update retryable after %s', async (error, message) => {
    mocks.isMac = true
    desktopUpdater.updateInfo = UPDATE
    mocks.invoke.mockRejectedValue(error)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(desktopUpdater.downloadAndOpen()).resolves.toBe(false)
    expect(desktopUpdater.updateInfo).toEqual(UPDATE)
    expect(mocks.toast).toHaveBeenCalledExactlyOnceWith(message, {
      variant: 'danger',
      placement: 'bottom end',
    })
  })

  it('shares the final update result while a check is already in flight', async () => {
    const pending = deferred<DesktopUpdateInfo | null>()
    const stale = { ...UPDATE, version: '0.22.2', tag: 'v0.22.2' }
    desktopUpdater.updateInfo = stale
    mocks.invoke.mockImplementation((command: string) => {
      if (command === 'check_desktop_update')
        return pending.promise
      throw new Error(`Unexpected command: ${command}`)
    })

    const first = desktopUpdater.check()
    const second = desktopUpdater.check()

    expect(second).toBe(first)
    expect(desktopUpdater.checking).toBe(true)
    expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith('check_desktop_update')
    pending.resolve(UPDATE)
    await expect(Promise.all([first, second])).resolves.toEqual([UPDATE, UPDATE])
    expect(desktopUpdater.updateInfo).toEqual(UPDATE)
    expect(desktopUpdater.checking).toBe(false)
  })

  it('shares a check failure with every caller and allows a later retry', async () => {
    const pending = deferred<DesktopUpdateInfo | null>()
    const failure = new Error('release service unavailable')
    mocks.invoke.mockImplementationOnce(() => pending.promise).mockResolvedValueOnce(null)

    const first = desktopUpdater.check()
    const second = desktopUpdater.check()
    const outcomes = Promise.allSettled([first, second])
    pending.reject(failure)

    await expect(outcomes).resolves.toEqual([
      { status: 'rejected', reason: failure },
      { status: 'rejected', reason: failure },
    ])
    expect(desktopUpdater.checking).toBe(false)
    await expect(desktopUpdater.check()).resolves.toBeNull()
    expect(mocks.invoke).toHaveBeenCalledTimes(2)
  })

  it('refreshes native installer state when the release tag is unchanged', async () => {
    const { setting } = await import('../setting')
    setting.$patch({ auto_update: true })
    const download = deferred<DesktopUpdateInfo>()
    const refreshed = { ...UPDATE, path: 'C:/replacement-installer.exe', downloaded: false }
    desktopUpdater.updateInfo = { ...UPDATE, path: 'C:/removed-installer.exe' }
    mocks.invoke.mockImplementation((command: string) => {
      if (command === 'check_desktop_update')
        return Promise.resolve(refreshed)
      if (command === 'download_desktop_update')
        return download.promise
      throw new Error(`Unexpected command: ${command}`)
    })

    await expect(desktopUpdater.check()).resolves.toEqual(refreshed)
    expect(desktopUpdater.updateInfo).toEqual(refreshed)
    expect(mocks.invoke).toHaveBeenCalledWith('download_desktop_update')
    download.resolve({ ...refreshed, downloaded: true })
    await vi.waitFor(() => {
      expect(desktopUpdater.updateInfo).toEqual({ ...refreshed, downloaded: true })
    })
  })

  it('stays silent while automatic updates are off but still honors an explicit install', async () => {
    const { setting } = await import('../setting')
    setting.$patch({ auto_update: false })
    const found = { ...UPDATE, downloaded: false }
    mocks.invoke.mockImplementation((command: string) => {
      if (command === 'check_desktop_update')
        return Promise.resolve(found)
      throw new Error(`Unexpected command: ${command}`)
    })

    await expect(desktopUpdater.check()).resolves.toEqual(found)
    expect(mocks.invoke).not.toHaveBeenCalledWith('download_desktop_update')

    mocks.invoke.mockImplementation((command: string) => {
      if (command === 'download_desktop_update')
        return Promise.resolve({ ...found, downloaded: true })
      if (command === 'open_desktop_installer')
        return Promise.resolve()
      throw new Error(`Unexpected command: ${command}`)
    })
    await expect(desktopUpdater.downloadAndOpen()).resolves.toBe(true)
    expect(mocks.invoke).toHaveBeenCalledWith('download_desktop_update')
  })

  it('downloads and opens an installer only once for simultaneous actions', async () => {
    const download = deferred<DesktopUpdateInfo>()
    const open = deferred<void>()
    desktopUpdater.updateInfo = { ...UPDATE, downloaded: false }
    mocks.invoke.mockImplementation((command: string) => {
      if (command === 'download_desktop_update')
        return download.promise
      if (command === 'open_desktop_installer')
        return open.promise
      throw new Error(`Unexpected command: ${command}`)
    })

    const first = desktopUpdater.downloadAndOpen()
    const second = desktopUpdater.downloadAndOpen()

    expect(second).toBe(first)
    expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith('download_desktop_update')
    download.resolve(UPDATE)
    await vi.waitFor(() => {
      expect(mocks.invoke).toHaveBeenCalledWith('open_desktop_installer', { path: UPDATE.path })
    })
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'open_desktop_installer')).toHaveLength(1)
    open.resolve()
    await expect(Promise.all([first, second])).resolves.toEqual([true, true])
    expect(mocks.toast).toHaveBeenCalledExactlyOnceWith('update.desktop_opened', {
      variant: 'default',
      placement: 'bottom end',
    })
  })

  it('reuses a background download before opening the installer', async () => {
    const download = deferred<DesktopUpdateInfo>()
    const open = deferred<void>()
    desktopUpdater.updateInfo = { ...UPDATE, downloaded: false }
    mocks.invoke.mockImplementation((command: string) => {
      if (command === 'download_desktop_update')
        return download.promise
      if (command === 'open_desktop_installer')
        return open.promise
      throw new Error(`Unexpected command: ${command}`)
    })

    const background = desktopUpdater.download()
    const first = desktopUpdater.downloadAndOpen()
    const second = desktopUpdater.downloadAndOpen()

    expect(second).toBe(first)
    expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith('download_desktop_update')
    download.resolve(UPDATE)
    await vi.waitFor(() => {
      expect(mocks.invoke).toHaveBeenCalledWith('open_desktop_installer', { path: UPDATE.path })
    })
    open.resolve()
    await expect(Promise.all([background, first, second])).resolves.toEqual([undefined, true, true])
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'download_desktop_update')).toHaveLength(1)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'open_desktop_installer')).toHaveLength(1)
  })

  it('opens an existing installer only once for simultaneous actions', async () => {
    const open = deferred<void>()
    desktopUpdater.updateInfo = UPDATE
    mocks.invoke.mockImplementation((command: string) => {
      if (command === 'open_desktop_installer')
        return open.promise
      throw new Error(`Unexpected command: ${command}`)
    })

    const first = desktopUpdater.downloadAndOpen()
    const second = desktopUpdater.downloadAndOpen()

    expect(second).toBe(first)
    expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith('open_desktop_installer', { path: UPDATE.path })
    open.resolve()
    await expect(Promise.all([first, second])).resolves.toEqual([true, true])
  })

  it('reports an installer launch failure and permits a retry', async () => {
    const failure = new Error('shell rejected installer')
    desktopUpdater.updateInfo = UPDATE
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.invoke.mockRejectedValueOnce(failure).mockResolvedValueOnce(undefined)

    await expect(desktopUpdater.downloadAndOpen()).resolves.toBe(false)
    expect(mocks.toast).toHaveBeenCalledWith('update.desktop_open_failed', {
      variant: 'danger',
      placement: 'bottom end',
    })
    await expect(desktopUpdater.downloadAndOpen()).resolves.toBe(true)
    expect(mocks.invoke).toHaveBeenCalledTimes(2)
  })

  it('downloads a replacement after a cached installer fails integrity validation', async () => {
    desktopUpdater.updateInfo = { ...UPDATE }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.invoke
      .mockRejectedValueOnce('UPDATE_CACHE_UNVERIFIED: SHA-256 mismatch')
      .mockResolvedValueOnce(UPDATE)
      .mockResolvedValueOnce(undefined)

    await expect(desktopUpdater.downloadAndOpen()).resolves.toBe(false)
    expect(desktopUpdater.updateInfo?.downloaded).toBe(false)
    await expect(desktopUpdater.downloadAndOpen()).resolves.toBe(true)
    expect(mocks.invoke.mock.calls).toEqual([
      ['open_desktop_installer', { path: UPDATE.path }],
      ['download_desktop_update'],
      ['open_desktop_installer', { path: UPDATE.path }],
    ])
  })

  it('does not invoke native update actions when no update is available', async () => {
    desktopUpdater.updateInfo = null

    await expect(desktopUpdater.downloadAndOpen()).resolves.toBe(false)
    expect(mocks.invoke).not.toHaveBeenCalled()
    expect(mocks.toast).not.toHaveBeenCalled()
  })

  it('does not open an installer after a failed download', async () => {
    desktopUpdater.updateInfo = { ...UPDATE, downloaded: false }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.invoke.mockRejectedValueOnce(new Error('download interrupted'))

    await expect(desktopUpdater.downloadAndOpen()).resolves.toBe(false)
    expect(mocks.invoke).toHaveBeenCalledExactlyOnceWith('download_desktop_update')
    expect(mocks.toast).toHaveBeenCalledExactlyOnceWith('update.desktop_download_failed', {
      variant: 'danger',
      placement: 'bottom end',
    })
  })

  it('retries a failed download before opening the installer', async () => {
    desktopUpdater.updateInfo = { ...UPDATE, downloaded: false }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.invoke
      .mockRejectedValueOnce(new Error('download interrupted'))
      .mockResolvedValueOnce(UPDATE)
      .mockResolvedValueOnce(undefined)

    await expect(desktopUpdater.downloadAndOpen()).resolves.toBe(false)
    await expect(desktopUpdater.downloadAndOpen()).resolves.toBe(true)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'download_desktop_update')).toHaveLength(2)
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'open_desktop_installer')).toEqual([
      ['open_desktop_installer', { path: UPDATE.path }],
    ])
  })

  it('notifies once per version and updates the same notification when the download completes', async () => {
    const { setting } = await import('../setting')
    setting.$patch({ auto_update: true })
    const open = vi.fn()
    desktopUpdater.updateInfo = { ...UPDATE, downloaded: false }
    desktopUpdater.notify(open)
    desktopUpdater.notify(open)
    desktopUpdater.updateInfo = UPDATE
    desktopUpdater.notify(open)
    expect(mocks.toast).toHaveBeenCalledTimes(1)
    expect(mocks.toast.update).toHaveBeenLastCalledWith('update-toast', expect.objectContaining({ title: 'update.desktop_ready' }))
    mocks.toast.mock.calls[0][1].actionProps.onPress()
    expect(open).toHaveBeenCalledOnce()
    expect(mocks.toast.close).toHaveBeenCalledWith('update-toast')
    desktopUpdater.notify(open)
    expect(mocks.toast).toHaveBeenCalledTimes(1)
  })

  it('does not notify while automatic updates are disabled', async () => {
    const { setting } = await import('../setting')
    setting.$patch({ auto_update: false })
    desktopUpdater.updateInfo = UPDATE
    desktopUpdater.notify(vi.fn())
    expect(mocks.toast).not.toHaveBeenCalled()
  })

  it('clears a stale notification when there is no longer an available update', async () => {
    const { setting } = await import('../setting')
    setting.$patch({ auto_update: true })
    desktopUpdater.updateInfo = UPDATE
    desktopUpdater.notify(vi.fn())
    desktopUpdater.updateInfo = null
    desktopUpdater.notify(vi.fn())
    expect(mocks.toast.close).toHaveBeenCalledExactlyOnceWith('update-toast')
  })

  it('retains a download failure for retry and clears it when the retry starts', async () => {
    desktopUpdater.updateInfo = { ...UPDATE, downloaded: false }
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.invoke.mockRejectedValueOnce('INTEGRITY_CHECK_FAILED: bad digest').mockResolvedValueOnce(UPDATE)
    await desktopUpdater.download()
    expect(desktopUpdater.downloadError).toBe('INTEGRITY_CHECK_FAILED: bad digest')
    expect(desktopUpdater.downloading).toBe(false)
    const retry = desktopUpdater.download()
    expect(desktopUpdater.downloadError).toBeNull()
    await retry
    expect(desktopUpdater.updateInfo?.downloaded).toBe(true)
  })
})
