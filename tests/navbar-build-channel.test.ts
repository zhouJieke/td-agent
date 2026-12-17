// @vitest-environment jsdom
import type { i18n as I18n } from 'i18next'
import { OverlaysProvider } from '@overlastic/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { getIdentifier } from '../apps/desktop/node_modules/@tauri-apps/api/app'
import { clearMocks, mockIPC, mockWindows } from '../apps/desktop/node_modules/@tauri-apps/api/mocks'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createInstance } from 'i18next'
import { createElement } from 'react'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import enUS from '@/i18n/locales/en-US.json'
import zhCN from '@/i18n/locales/zh-CN.json'
import { queryKeys } from '@/config/query-keys'
import { Navbar } from '@/layout/navbar/navbar'
import { desktopUpdater } from '@/store/modules/desktop-updater'

vi.mock('@/store', async () => ({
  store: {
    desktopUpdater: (await import('@/store/modules/desktop-updater')).desktopUpdater,
    harness: { restart: vi.fn(), reloadWebview: vi.fn() },
    setting: { zoom: vi.fn(), auto_update: false },
  },
}))
vi.mock('@/ui/dialog/config', () => ({
  ConfigDialog: function ConfigDialog() { return null },
}))
vi.mock('@/ui/dialog/task-manager', () => ({
  TaskManagerDialog: function TaskManagerDialog() { return null },
}))
vi.mock('@/ui/dialog/about', () => ({
  DesktopAboutDialog: function DesktopAboutDialog() { return null },
}))
vi.mock('@/ui/dialog/update', () => ({
  DesktopUpdateDialog: function DesktopUpdateDialog() {
    return createElement('div', { 'data-testid': 'navbar-test-update-dialog' })
  },
}))

const NIGHTLY_RELEASE_URL = 'https://github.com/dsh-tauri/deepseek-harness-desktop/releases/tag/nightly'
const UPDATE_INFO = {
  version: '0.23.0',
  currentVersion: '0.22.4',
  tag: 'v0.23.0',
  publishedAt: '2026-10-08T00:00:00Z',
  url: 'https://example.invalid/update.exe',
  assetName: 'update.exe',
  path: '',
  downloaded: false,
}
const getAppIdentifier = vi.fn<() => Promise<string>>()
const openExternalUrl = vi.fn()
const checkDesktopUpdate = vi.fn()
let client: QueryClient
let i18n: I18n

function renderNavbar() {
  return render(createElement(
    QueryClientProvider,
    { client },
    createElement(
      I18nextProvider,
      { i18n },
      createElement(OverlaysProvider, null, createElement(Navbar)),
    ),
  ))
}

beforeEach(async () => {
  vi.stubGlobal('CSS', { escape: (value: string) => value.replace(/[^\w-]/g, character => `\\${character}`) })
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  i18n = createInstance()
  await i18n.init({
    lng: 'zh-CN',
    fallbackLng: false,
    resources: { 'zh-CN': { translation: zhCN }, 'en-US': { translation: enUS } },
    interpolation: { escapeValue: false },
  })
  desktopUpdater.updateInfo = null
  desktopUpdater.downloading = false
  desktopUpdater.downloadProgress = 0
  getAppIdentifier.mockReset().mockResolvedValue('dsh-tauri')
  openExternalUrl.mockReset()
  checkDesktopUpdate.mockReset().mockResolvedValue(null)
  mockWindows('main')
  mockIPC((command, args) => {
    if (command === 'plugin:app|identifier')
      return getAppIdentifier()
    if (command === 'open_external_url')
      return openExternalUrl(args)
    if (command === 'check_desktop_update')
      return checkDesktopUpdate()
    if (command === 'is_desktop_distro_managed')
      return false
    if (command === 'get_dsh_plugins')
      return []
    if (command === 'plugin:window|is_maximized')
      return false
    return undefined
  }, { shouldMockEvents: true })
})

afterEach(async () => {
  await act(async () => {
    cleanup()
  })
  client.clear()
  desktopUpdater.updateInfo = null
  desktopUpdater.downloading = false
  desktopUpdater.downloadProgress = 0
  clearMocks()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('navbar build channel', () => {
  it.each([
    { language: 'zh-CN', label: '夜间构建版本', updateLabel: '更新可用', updateInfo: null },
    { language: 'zh-CN', label: '夜间构建版本', updateLabel: '更新可用', updateInfo: UPDATE_INFO },
    { language: 'en-US', label: 'Nightly build', updateLabel: 'Update available', updateInfo: UPDATE_INFO },
  ])('nightly renders an inert accent chip in $language with updateInfo=$updateInfo', async ({ language, label, updateLabel, updateInfo }) => {
    getAppIdentifier.mockResolvedValue('dsh-tauri-nightly')
    desktopUpdater.updateInfo = updateInfo
    await i18n.changeLanguage(language)
    await client.prefetchQuery({ queryKey: queryKeys.appIdentifier, queryFn: getIdentifier })
    renderNavbar()

    const chip = await screen.findByText(label)
    expect(chip.closest('button')).toBeNull()
    expect(chip.hasAttribute('tabindex')).toBe(false)
    expect(screen.queryByText(updateLabel)).toBeNull()
    fireEvent.click(chip)
    expect(screen.queryByTestId('navbar-test-update-dialog')).toBeNull()
  })

  it('opens the update flow from the stable Help menu', async () => {
    checkDesktopUpdate.mockResolvedValue(UPDATE_INFO)
    await client.prefetchQuery({ queryKey: queryKeys.appIdentifier, queryFn: getIdentifier })
    renderNavbar()
    fireEvent.click(screen.getByTestId('dsh-navbar-menu-help'))
    fireEvent.click(await screen.findByTestId('dsh-navbar-item-check-update'))
    expect(await screen.findByTestId('navbar-test-update-dialog')).not.toBeNull()
  })

  it('routes manual update checks of nightly builds to the nightly release page', async () => {
    getAppIdentifier.mockResolvedValue('dsh-tauri-nightly')
    await client.prefetchQuery({ queryKey: queryKeys.appIdentifier, queryFn: getIdentifier })
    renderNavbar()
    fireEvent.click(screen.getByTestId('dsh-navbar-menu-help'))
    fireEvent.click(await screen.findByTestId('dsh-navbar-item-check-update'))
    await waitFor(() => expect(openExternalUrl).toHaveBeenCalledWith(expect.objectContaining({ url: NIGHTLY_RELEASE_URL })))
    expect(checkDesktopUpdate).not.toHaveBeenCalled()
    expect(screen.queryByTestId('navbar-test-update-dialog')).toBeNull()
  })

  it('shows and opens an available update after the store changes', async () => {
    renderNavbar()
    await waitFor(() => expect(client.getQueryState(queryKeys.appIdentifier)?.status).toBe('success'))
    expect(screen.queryByTestId('dsh-navbar-update')).toBeNull()
    await act(async () => {
      desktopUpdater.updateInfo = UPDATE_INFO
    })
    expect(await screen.findByText('更新可用')).not.toBeNull()
    fireEvent.click(screen.getByTestId('dsh-navbar-update'))
    expect(await screen.findByTestId('navbar-test-update-dialog')).not.toBeNull()
  })

  it.each([
    ['available', false, '更新可用'],
    ['ready', true, '可安装更新'],
  ])('renders the %s badge for a finished download=$downloaded', async (_state, downloaded, badge) => {
    await client.prefetchQuery({ queryKey: queryKeys.appIdentifier, queryFn: getIdentifier })
    renderNavbar()
    await act(async () => {
      desktopUpdater.updateInfo = { ...UPDATE_INFO, downloaded }
    })
    expect(await screen.findByText(badge)).not.toBeNull()
  })

  it('shows the live download percentage instead of the action badge', async () => {
    await client.prefetchQuery({ queryKey: queryKeys.appIdentifier, queryFn: getIdentifier })
    renderNavbar()
    await act(async () => {
      desktopUpdater.updateInfo = UPDATE_INFO
      desktopUpdater.downloading = true
      desktopUpdater.downloadProgress = 42
    })
    expect(await screen.findByText('下载更新 42%')).not.toBeNull()
    expect(screen.queryByText('更新可用')).toBeNull()
  })

  it('waits for the identifier before exposing stable update controls', async () => {
    const pending = Promise.withResolvers<string>()
    getAppIdentifier.mockReturnValue(pending.promise)
    desktopUpdater.updateInfo = UPDATE_INFO
    renderNavbar()
    expect(screen.queryByTestId('dsh-navbar-update')).toBeNull()
    await act(async () => {
      pending.resolve('dsh-tauri')
    })
    expect(await screen.findByTestId('dsh-navbar-update')).not.toBeNull()
  })

  it('failed identifier lookup does not expose an update chip or guess the channel', async () => {
    getAppIdentifier.mockRejectedValue(new Error('IDENTIFIER_FAILED'))
    desktopUpdater.updateInfo = UPDATE_INFO
    renderNavbar()
    await waitFor(() => expect(client.getQueryState(queryKeys.appIdentifier)?.status).toBe('error'))
    expect(screen.queryByText('更新可用')).toBeNull()
    expect(screen.queryByText('夜间构建版本')).toBeNull()
    expect(getAppIdentifier).toHaveBeenCalledTimes(1)
  })
})
