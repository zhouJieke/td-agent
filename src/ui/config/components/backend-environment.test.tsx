// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { queryKeys } from '@/config/query-keys'
import { BackendEnvironmentSwitch } from './backend-environment'

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), toast: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: mocks.invoke, isTauri: () => true }))
vi.mock('@/utils/toast', () => ({ toast: mocks.toast }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, options?: { url?: string }) => options?.url ?? key }) }))

const clients: QueryClient[] = []

beforeEach(() => {
  vi.stubGlobal('CSS', { escape: (value: string) => value })
  mocks.invoke.mockImplementation(async (command: string) => {
    if (command === 'is_dev_build')
      return true
    if (command === 'desktop_backend_environment')
      return { environment: 'production', url: 'https://ai-center.jinmit.com' }
    if (command === 'desktop_switch_backend_environment')
      return null
    throw new Error(`Unexpected command: ${command}`)
  })
})

afterEach(() => {
  cleanup()
  clients.splice(0).forEach(client => client.clear())
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

function renderSwitch(login = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  clients.push(client)
  render(<QueryClientProvider client={client}><BackendEnvironmentSwitch login={login} /></QueryClientProvider>)
  return client
}

async function selectTestEnvironment() {
  await screen.findByText('https://ai-center.jinmit.com')
  fireEvent.click(screen.getByRole('button', { name: 'network.environment_production network.environment' }))
  fireEvent.click(await screen.findByRole('option', { name: 'network.environment_test' }))
}

describe('后端环境切换入口', () => {
  it.each([false, null])('非开发版或构建信息未确认时不显示切换入口：%s', async (development) => {
    mocks.invoke.mockResolvedValue(development)
    const client = renderSwitch()
    await waitFor(() => expect(client.getQueryState(queryKeys.devBuild)?.status).toBe('success'))
    expect(screen.queryByTestId('dsh-backend-environment')).toBeNull()
    expect(mocks.invoke).not.toHaveBeenCalledWith('desktop_backend_environment')
  })

  it('构建信息读取失败时保持隐藏', async () => {
    mocks.invoke.mockRejectedValue(new Error('unavailable'))
    const client = renderSwitch()
    await waitFor(() => expect(client.getQueryState(queryKeys.devBuild)?.status).toBe('error'))
    expect(screen.queryByTestId('dsh-backend-environment')).toBeNull()
    expect(mocks.invoke).not.toHaveBeenCalledWith('desktop_backend_environment')
  })

  it('正式版登录页不显示环境菜单', async () => {
    mocks.invoke.mockResolvedValue(false)
    const client = renderSwitch(true)
    await waitFor(() => expect(client.getQueryState(queryKeys.devBuild)?.status).toBe('success'))
    expect(screen.queryByText('network.environment')).toBeNull()
    expect(mocks.invoke.mock.calls).toEqual([['is_dev_build']])
  })

  it('开发版登录页展开菜单后才读取当前环境', async () => {
    renderSwitch(true)
    fireEvent.click(await screen.findByText('network.environment'))
    await screen.findByText('https://ai-center.jinmit.com')
    expect(mocks.invoke).toHaveBeenCalledWith('desktop_backend_environment')
  })

  it('显示实际后端且没有选择其他环境时禁止重启', async () => {
    renderSwitch()
    await screen.findByText('https://ai-center.jinmit.com')
    expect(screen.getByRole('button', { name: 'network.environment_switch' }).hasAttribute('disabled')).toBe(true)
    expect(mocks.invoke).not.toHaveBeenCalledWith('desktop_switch_backend_environment', expect.anything())
  })

  it('先选择环境再点击切换并重启才提交原生命令', async () => {
    renderSwitch()
    await selectTestEnvironment()
    expect(mocks.invoke).not.toHaveBeenCalledWith('desktop_switch_backend_environment', expect.anything())
    fireEvent.click(screen.getByRole('button', { name: 'network.environment_switch' }))
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledWith('desktop_switch_backend_environment', { environment: 'test' }))
  })

  it('保存失败时显示错误并保留当前实际地址', async () => {
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === 'is_dev_build')
        return true
      if (command === 'desktop_backend_environment')
        return { environment: 'production', url: 'https://ai-center.jinmit.com' }
      throw new Error('SETTING_SAVE_FAILED')
    })
    renderSwitch()
    await selectTestEnvironment()
    fireEvent.click(screen.getByRole('button', { name: 'network.environment_switch' }))
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith('network.environment_switch_failed', { variant: 'danger' }))
    expect(screen.getByText('https://ai-center.jinmit.com')).not.toBeNull()
  })

  it('读取失败时禁止切换且允许重新获取当前环境', async () => {
    mocks.invoke.mockImplementation(async (command: string) => {
      if (command === 'is_dev_build')
        return true
      if (mocks.invoke.mock.calls.filter(([name]) => name === 'desktop_backend_environment').length === 1)
        throw new Error('read failed')
      return { environment: 'production', url: 'https://ai-center.jinmit.com' }
    })
    renderSwitch()
    fireEvent.click(await screen.findByRole('button', { name: 'network.environment_retry' }))
    await screen.findByText('https://ai-center.jinmit.com')
    expect(mocks.invoke.mock.calls.filter(([command]) => command === 'desktop_backend_environment')).toHaveLength(2)
  })
})
