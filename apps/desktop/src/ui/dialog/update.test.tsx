// @vitest-environment jsdom
import { OverlaysProvider, useOverlay } from '@overlastic/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DesktopUpdateDialog } from './update'

const { platform, desktopUpdater } = vi.hoisted(() => ({
  platform: { isMac: false },
  desktopUpdater: {
    updateInfo: null as null | { currentVersion: string, version: string, tag: string, downloaded: boolean, path: string },
    downloading: false,
    downloadProgress: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    downloadAndOpen: vi.fn(),
    download: vi.fn(),
    check: vi.fn(),
    checking: false,
    downloadError: null as string | null,
    installStage: null as string | null,
  },
}))

vi.mock('@/store', () => ({ store: { desktopUpdater } }))
vi.mock('@/utils/window-frame', () => ({
  get IS_MACOS() {
    return platform.isMac
  },
}))
vi.mock('valtio-define', () => ({ useStore: (value: unknown) => value }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

function Launcher({ checkOnOpen = false }: { checkOnOpen?: boolean }) {
  const open = useOverlay(DesktopUpdateDialog)
  function handleOpen() {
    void open({ checkOnOpen }).catch(() => {})
  }
  return <button onClick={handleOpen}>Open update</button>
}

let client: QueryClient

function openDialog(checkOnOpen = false) {
  render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <OverlaysProvider><Launcher checkOnOpen={checkOnOpen} /></OverlaysProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
  fireEvent.click(screen.getByText('Open update'))
}

beforeEach(() => {
  platform.isMac = false
  vi.useFakeTimers({ shouldAdvanceTime: true })
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  desktopUpdater.updateInfo = {
    currentVersion: '0.21.1',
    version: '0.21.2',
    tag: 'v0.21.2',
    downloaded: false,
    path: 'C:/installer.exe',
  }
  desktopUpdater.downloading = false
  desktopUpdater.downloadProgress = 0
  desktopUpdater.downloadAndOpen.mockReset()
  desktopUpdater.download.mockReset().mockResolvedValue(undefined)
  desktopUpdater.check.mockReset().mockResolvedValue(null)
  desktopUpdater.checking = false
  desktopUpdater.downloadError = null
  desktopUpdater.installStage = null
  desktopUpdater.downloadedBytes = 0
  desktopUpdater.totalBytes = 0
})

afterEach(async () => {
  await act(async () => {
    await vi.runOnlyPendingTimersAsync()
  })
  cleanup()
  client.clear()
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('desktop update dialog', () => {
  it('allows deferring the update while keeping download progress visible', async () => {
    desktopUpdater.downloading = true
    desktopUpdater.downloadProgress = 42
    desktopUpdater.downloadedBytes = 42 * 1024 * 1024
    desktopUpdater.totalBytes = 100 * 1024 * 1024
    openDialog()
    const progress = await screen.findByRole('progressbar', { name: 'update.desktop_downloading' })
    expect(progress.getAttribute('aria-valuenow')).toBe('42')
    expect(screen.getByText('42.0 MB / 100.0 MB')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'update.later' })).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'update.download' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'update.open_installer' })).toBeNull()
  })

  it('shows transferred bytes without a fictitious percentage when size is unknown', async () => {
    desktopUpdater.downloading = true
    desktopUpdater.downloadedBytes = 1024 * 1024
    openDialog()
    const progress = await screen.findByRole('progressbar', { name: 'update.desktop_downloading' })
    expect(progress.hasAttribute('aria-valuenow')).toBe(false)
    expect(screen.getByText('1.0 MB')).toBeTruthy()
    expect(screen.queryByText('0%')).toBeNull()
  })

  it.each([
    [true, 'signature', 'update.install_signature', 3, 6],
    [false, 'handoff', 'update.install_handoff', 3, 3],
  ] as const)('shows active step %s %s without claiming completion', async (mac, stage, label, step, total) => {
    platform.isMac = mac
    desktopUpdater.updateInfo!.downloaded = true
    desktopUpdater.installStage = stage
    openDialog()
    const progress = await screen.findByRole('progressbar', { name: label })
    expect(progress.getAttribute('aria-valuenow')).toBe(String(step - 1))
    expect(progress.getAttribute('aria-valuemax')).toBe(String(total))
    expect(screen.getByText(`${step} / ${total}`)).toBeTruthy()
    expect(screen.queryByText('update.desktop_downloaded')).toBeNull()
    expect(screen.getByRole('button', { name: 'update.later' })).toHaveProperty('disabled', true)
  })

  it('offers the download action once no download is in flight', async () => {
    openDialog()
    expect((await screen.findByRole('button', { name: 'update.download' })).textContent).toBe('update.download')
    expect(screen.queryByRole('button', { name: 'update.later' })).not.toBeNull()
  })

  it('offers the installer action once the package is downloaded', async () => {
    desktopUpdater.updateInfo!.downloaded = true
    openDialog()
    expect(await screen.findByRole('button', { name: 'update.open_installer' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'update.download' })).toBeNull()
  })

  it('offers installation and restart for a downloaded macOS update', async () => {
    platform.isMac = true
    desktopUpdater.updateInfo!.downloaded = true
    desktopUpdater.downloadAndOpen.mockResolvedValue(true)
    openDialog()
    expect(await screen.findByText('update.macos_install_hint')).not.toBeNull()
    expect(screen.queryByRole('button', { name: 'update.open_installer' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'update.install_restart' }))
    await vi.waitFor(() => expect(desktopUpdater.downloadAndOpen).toHaveBeenCalledExactlyOnceWith())
    await vi.waitFor(() => expect(screen.queryByTestId('dsh-desktop-update-dialog')).toBeNull())
  })

  it('closes after an existing installer is opened successfully', async () => {
    desktopUpdater.updateInfo!.downloaded = true
    desktopUpdater.downloadAndOpen.mockResolvedValue(true)
    openDialog()
    fireEvent.click(await screen.findByRole('button', { name: 'update.open_installer' }))
    await vi.waitFor(() => {
      expect(screen.queryByRole('button', { name: 'update.open_installer' })).toBeNull()
    })
    expect(desktopUpdater.downloadAndOpen).toHaveBeenCalledOnce()
  })

  it('keeps the dialog open when the installer cannot be opened', async () => {
    desktopUpdater.updateInfo!.downloaded = true
    desktopUpdater.downloadAndOpen.mockResolvedValue(false)
    openDialog()
    fireEvent.click(await screen.findByRole('button', { name: 'update.open_installer' }))
    await vi.waitFor(() => {
      expect(desktopUpdater.downloadAndOpen).toHaveBeenCalledOnce()
    })
    expect(screen.queryByRole('button', { name: 'update.open_installer' })).not.toBeNull()
  })

  it('disables the primary action while installer handoff is pending', async () => {
    let finish!: (opened: boolean) => void
    const pending = new Promise<boolean>((resolve) => {
      finish = resolve
    })
    desktopUpdater.updateInfo!.downloaded = true
    desktopUpdater.downloadAndOpen.mockReturnValue(pending)
    openDialog()
    const primary = await screen.findByRole<HTMLButtonElement>('button', { name: 'update.open_installer' })
    fireEvent.click(primary)
    await vi.waitFor(() => {
      expect(primary.disabled).toBe(true)
    })
    finish(false)
    await vi.waitFor(() => {
      expect(primary.disabled).toBe(false)
    })
  })

  it('checks exactly once on opening even under StrictMode and shows the latest-version result', async () => {
    desktopUpdater.updateInfo = null
    openDialog(true)
    expect(await screen.findByText('update.up_to_date')).not.toBeNull()
    expect(desktopUpdater.check).toHaveBeenCalledExactlyOnceWith()
    expect(screen.queryByRole('button', { name: 'update.download' })).toBeNull()
  })

  it('shows a failed check and lets the user retry without claiming the app is current', async () => {
    desktopUpdater.updateInfo = null
    desktopUpdater.check.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(null)
    openDialog(true)
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'update.check_failed')
    expect(screen.queryByText('update.up_to_date')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'update.retry' }))
    expect(await screen.findByText('update.up_to_date')).not.toBeNull()
    expect(desktopUpdater.check).toHaveBeenCalledTimes(2)
  })

  it('shows an integrity failure and preserves the retry action', async () => {
    desktopUpdater.downloadError = 'INTEGRITY_CHECK_FAILED'
    openDialog()
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'update.integrity_failed')
    expect(screen.getByRole('button', { name: 'update.retry' })).not.toBeNull()
  })

  it('downloads without opening the installer until the user explicitly chooses installation', async () => {
    openDialog()
    fireEvent.click(await screen.findByRole('button', { name: 'update.download' }))
    await vi.waitFor(() => expect(desktopUpdater.download).toHaveBeenCalledExactlyOnceWith())
    expect(desktopUpdater.downloadAndOpen).not.toHaveBeenCalled()
    expect(screen.getByTestId('dsh-desktop-update-dialog')).not.toBeNull()
  })

  it('shows the unsupported channel instead of claiming the application is up to date', async () => {
    desktopUpdater.updateInfo = null
    desktopUpdater.check.mockRejectedValue(new Error('UPDATE_CHANNEL_UNSUPPORTED: nightly'))
    openDialog(true)
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'update.unsupported')
    expect(screen.queryByText('update.up_to_date')).toBeNull()
  })
})
