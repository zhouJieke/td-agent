// @vitest-environment jsdom
import type { ConfigTab } from './config'
import { OverlaysProvider, useOverlay } from '@overlastic/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import enUS from '@/i18n/locales/en-US.json'
import { ConfigDialog } from './config'

const mocks = vi.hoisted(() => ({
  invoke: vi.fn(),
}))

vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke }))
vi.mock('@/ui/config/appearance', () => ({ ConfigAppearance: () => <div data-testid="config-appearance" /> }))
vi.mock('@/ui/config/core', () => ({ ConfigCore: () => <div data-testid="config-core-local" /> }))
vi.mock('@/ui/config/data-dir', () => ({ ConfigDataDir: () => <div data-testid="config-data-dir" /> }))
vi.mock('@/ui/config/debug', () => ({ ConfigDebug: () => <div data-testid="config-debug" /> }))
vi.mock('@/ui/config/plugin', () => ({ ConfigPlugin: () => <div data-testid="config-plugin" /> }))
vi.mock('@/ui/config/profile', () => ({ ConfigProfile: () => <div data-testid="config-profile" /> }))
vi.mock('@/ui/config/environment', () => ({ ConfigEnvironment: () => <div data-testid="config-environment" /> }))

let client: QueryClient
let translations = createInstance()

function Launcher({ tab }: { tab: ConfigTab }) {
  const open = useOverlay(ConfigDialog)
  return (
    <button onClick={() => { void open({ tab }).catch(() => {}) }}>
      open config
    </button>
  )
}

async function openConfig(tab: ConfigTab) {
  render(
    <I18nextProvider i18n={translations}>
      <QueryClientProvider client={client}>
        <OverlaysProvider>
          <Launcher tab={tab} />
        </OverlaysProvider>
      </QueryClientProvider>
    </I18nextProvider>,
  )
  fireEvent.click(screen.getByText('open config'))
  await screen.findByTestId('dsh-config-dialog')
}

beforeEach(async () => {
  vi.clearAllMocks()
  mocks.invoke.mockResolvedValue([])
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  translations = createInstance()
  await translations.init({
    lng: 'en-US',
    fallbackLng: 'en-US',
    resources: { 'en-US': { translation: enUS } },
    interpolation: { escapeValue: false },
  })
})

afterEach(() => {
  cleanup()
  client.clear()
  vi.restoreAllMocks()
})

describe('配置面板的核心页', () => {
  it('renders the local core panel', async () => {
    await openConfig('harness')

    expect(await screen.findByTestId('config-core-local')).toBeTruthy()
  })

  it('opens the environment tab after the data directory entry', async () => {
    await openConfig('application')

    const dataDir = screen.getByTestId('dsh-config-nav-dataDir')
    const environment = screen.getByTestId('dsh-config-nav-environment')
    expect(dataDir.compareDocumentPosition(environment) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(environment.textContent).toBe('Environment')

    fireEvent.click(environment)
    expect(await screen.findByTestId('config-environment')).toBeTruthy()
    expect(screen.queryByTestId('config-debug')).toBeNull()
  })
})
