import type { ButtonProps } from '../components/button'
// @vitest-environment jsdom
import type { SessionListStateLike } from './settings-trigger'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { store } from '../store'
import { SettingsTrigger } from './settings-trigger'

const mocks = vi.hoisted(() => ({ emit: vi.fn(), listeners: new Map<string, (event: { payload: number }) => void>() }))

vi.mock('dsh-tauri/client', async () => ({
  emit: mocks.emit,
  useListen: (event: string, handler: (event: { payload: number }) => void) => mocks.listeners.set(event, handler),
  ...await import('../../../../builtin-plugin-tauri/src/client/modules/reause'),
  ...await import('../../../../builtin-plugin-tauri/src/client/modules/valtio-define'),
  ...await import('../../../../builtin-plugin-tauri/src/client/modules/lodash-es'),
  ...await import('../../../../builtin-plugin-tauri/src/client/modules/tailwind-variants'),
}))
vi.mock('../locales', () => ({ locale: { useLocale: () => 'zh', text: (key: string) => key } }))
vi.mock('../store', async () => {
  const { defineStore } = await import('../../../../builtin-plugin-tauri/src/client/modules/valtio-define')
  return { store: {
    settings: defineStore({ state: () => ({ open: false, launcherShortcut: undefined }), actions: { openAt() { this.open = true } } }),
    desktopUpdate: defineStore({ state: () => ({ status: null }), actions: { setStatus(status: unknown) { this.status = status as null } } }),
    sections: defineStore({ state: () => ({ onboarding: [] }) }),
  } }
})
vi.mock('../components/official', () => ({
  SlotOutlet: ({ slotKey }: { slotKey: string }) => createElement('span', null, slotKey),
}))
vi.mock('../components/button', () => ({
  Button: ({ children, variant: _variant, size: _size, ...props }: ButtonProps) => createElement('button', props, children),
}))

const employee = { employeeNumber: 'TD000001', employeeName: '张三' }

function selectSessions<T>(select: (state: SessionListStateLike) => T): T {
  return select({ phase: 'ready', byId: {}, ids: [] } as unknown as SessionListStateLike)
}

beforeEach(() => {
  store.settings.open = false
  store.desktopUpdate.setStatus(null)
  mocks.emit.mockReset().mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  mocks.listeners.clear()
  vi.restoreAllMocks()
})

describe('侧栏账号与快捷操作', () => {
  it('退出后不重载工作台，重新扫码时显示新账号的员工姓名', async () => {
    const getEmployee = vi.fn().mockResolvedValueOnce(employee).mockResolvedValueOnce({ employeeNumber: 'TD000002', employeeName: '李四' })
    const signOut = vi.fn().mockResolvedValue(undefined)
    render(createElement(SettingsTrigger, { wide: true, useSessions: selectSessions, getEmployee, signOut }))
    const account = await screen.findByRole('group', { name: '张三' })
    expect(account.querySelector('[data-dsh-sidebar-avatar]')?.getAttribute('data-initial')).toBe('张')
    fireEvent.click(screen.getByRole('button', { name: 'logout' }))
    const signedOut = await screen.findByRole('group', { name: 'account' })
    expect(signedOut.querySelector('[data-dsh-sidebar-avatar] svg')).not.toBeNull()
    act(() => mocks.listeners.get('desktop-auth-logged-in')?.({ payload: 3 }))
    const next = await screen.findByRole('group', { name: '李四' })
    expect(next.querySelector('[data-dsh-sidebar-avatar]')?.getAttribute('data-initial')).toBe('李')
    expect(screen.queryByText('张三')).toBeNull()
    expect(getEmployee).toHaveBeenCalledTimes(2)
  })

  it('自动退出后忽略旧员工请求和延迟到达的退出事件', async () => {
    const previous = Promise.withResolvers<typeof employee>()
    const getEmployee = vi.fn().mockReturnValueOnce(previous.promise).mockResolvedValueOnce({ employeeNumber: 'TD000002', employeeName: '李四' })
    render(createElement(SettingsTrigger, { wide: true, useSessions: selectSessions, getEmployee }))
    await waitFor(() => expect(getEmployee).toHaveBeenCalledTimes(1))
    act(() => mocks.listeners.get('desktop-auth-logged-out')!({ payload: 2 }))
    act(() => mocks.listeners.get('desktop-auth-logged-in')!({ payload: 3 }))
    await screen.findByRole('group', { name: '李四' })
    await act(async () => previous.resolve(employee))
    act(() => mocks.listeners.get('desktop-auth-logged-out')!({ payload: 2 }))
    expect(screen.getByRole('group', { name: '李四' }).textContent).toContain('李四')
    expect(getEmployee).toHaveBeenCalledTimes(2)
  })

  it.each([true, false])('新版本下载图标在宽侧栏=%s 时位于设置入口之前，点击打开更新窗口', async (wide) => {
    render(createElement(SettingsTrigger, { wide, useSessions: selectSessions }))
    expect(screen.queryByRole('button', { name: 'downloadApplicationUpdate' })).toBeNull()
    await act(async () => {
      store.desktopUpdate.setStatus({ version: '0.39.0', downloaded: false, downloading: false, progress: 0 })
    })
    const buttons = screen.getAllByRole('button')
    expect(buttons.map(button => button.getAttribute('aria-label'))).toEqual(['downloadApplicationUpdate', 'settings', 'logout'])
    const update = screen.getByRole('button', { name: 'downloadApplicationUpdate' })
    expect(update.querySelector('svg')).not.toBeNull()
    expect(update.textContent).toBe('')
    fireEvent.click(update)
    expect(mocks.emit).toHaveBeenCalledExactlyOnceWith('dsh://desktop-update:open')
    await act(async () => store.desktopUpdate.setStatus(null))
    expect(screen.queryByRole('button', { name: 'downloadApplicationUpdate' })).toBeNull()
  })

  it('下载中和下载完成后更新图标提示', async () => {
    store.desktopUpdate.setStatus({ version: '0.39.0', downloaded: false, downloading: true, progress: 42 })
    render(createElement(SettingsTrigger, { wide: true, useSessions: selectSessions }))
    expect(screen.getByRole('button', { name: 'downloadingApplicationUpdate' }).title).toBe('downloadingApplicationUpdate')
    await act(async () => {
      store.desktopUpdate.setStatus({ version: '0.39.0', downloaded: true, downloading: false, progress: 0 })
    })
    expect(screen.getByRole('button', { name: 'installApplicationUpdate' }).title).toBe('installApplicationUpdate')
    expect(screen.queryByRole('button', { name: 'downloadingApplicationUpdate' })).toBeNull()
  })

  it('进入主页即展示姓名，设置和退出图标按顺序放在同一行', async () => {
    const getEmployee = vi.fn().mockResolvedValue(employee)
    render(createElement(SettingsTrigger, { wide: true, useSessions: selectSessions, getEmployee, signOut: vi.fn() }))
    const row = await screen.findByRole('group', { name: '张三' })
    expect(row.textContent).toBe('张三')
    const buttons = within(row).getAllByRole('button')
    expect(buttons.map(button => button.getAttribute('aria-label'))).toEqual(['settings', 'logout'])
    expect(buttons.map(button => button.textContent)).toEqual(['', ''])
    expect(screen.queryByRole('button', { name: '张三' })).toBeNull()
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.queryByText('TD000001')).toBeNull()
    expect(screen.queryByText('more')).toBeNull()
    expect(getEmployee).toHaveBeenCalledTimes(1)
  })

  it('窄侧栏隐藏姓名文字，设置和退出图标仍可操作', async () => {
    const signOut = vi.fn().mockResolvedValue(undefined)
    render(createElement(SettingsTrigger, { wide: false, useSessions: selectSessions, getEmployee: vi.fn().mockResolvedValue(employee), signOut }))
    const row = await screen.findByRole('group', { name: '张三' })
    expect(row.textContent).toBe('')
    expect(row.querySelector('[title="张三"] svg')).not.toBeNull()
    expect(within(row).getByRole('button', { name: 'logout' }).hasAttribute('disabled')).toBe(false)
    fireEvent.click(within(row).getByRole('button', { name: 'settings' }))
    expect(store.settings.open).toBe(true)
    expect(signOut).not.toHaveBeenCalled()
  })

  it('个人信息失败可重试且仍允许退出登录', async () => {
    const getEmployee = vi.fn().mockRejectedValueOnce(new Error('DESKTOP_AUTH_NETWORK')).mockResolvedValue(employee)
    const signOut = vi.fn().mockResolvedValue(undefined)
    render(createElement(SettingsTrigger, { wide: true, useSessions: selectSessions, getEmployee, signOut }))
    await screen.findByRole('alert')
    expect(screen.getByRole('button', { name: 'logout' }).hasAttribute('disabled')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'retry' }))
    const row = await screen.findByRole('group', { name: '张三' })
    expect(row.textContent).toBe('张三')
    expect(screen.queryByText('TD000001')).toBeNull()
    expect(getEmployee).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('点击退出图标调用退出，失败保留姓名供重试，成功清除姓名', async () => {
    const getEmployee = vi.fn().mockResolvedValue(employee)
    const signOut = vi.fn().mockRejectedValueOnce(new Error('DESKTOP_AUTH_VAULT_UNAVAILABLE')).mockResolvedValue(undefined)
    render(createElement(SettingsTrigger, { wide: true, useSessions: selectSessions, getEmployee, signOut }))
    await screen.findByRole('group', { name: '张三' })
    fireEvent.click(screen.getByRole('button', { name: 'logout' }))
    await screen.findByText('logoutFailed')
    expect(screen.getByRole('group', { name: '张三' }).textContent).toContain('张三')
    expect(store.settings.open).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'logout' }))
    await screen.findByRole('group', { name: 'account' })
    expect(screen.queryByText('张三')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(signOut).toHaveBeenCalledTimes(2)
  })

  it('退出请求进行中禁用退出图标，避免重复提交', async () => {
    let finishSignOut!: () => void
    const pending = new Promise<void>((resolve) => {
      finishSignOut = resolve
    })
    const signOut = vi.fn().mockReturnValue(pending)
    render(createElement(SettingsTrigger, { wide: true, useSessions: selectSessions, getEmployee: vi.fn().mockResolvedValue(employee), signOut }))
    await screen.findByRole('group', { name: '张三' })
    const logout = screen.getByRole('button', { name: 'logout' })
    fireEvent.click(logout)
    await waitFor(() => expect(logout.hasAttribute('disabled')).toBe(true))
    fireEvent.click(logout)
    expect(signOut).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'settings' }).hasAttribute('disabled')).toBe(false)
    await act(async () => finishSignOut())
    await screen.findByRole('group', { name: 'account' })
    expect(logout.hasAttribute('disabled')).toBe(false)
  })

  it('点击设置图标直接打开设置内容，不弹出菜单', async () => {
    render(createElement(SettingsTrigger, { wide: true, useSessions: selectSessions }))
    const settings = screen.getByRole('button', { name: 'settings' })
    expect(settings.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(settings)
    expect(store.settings.open).toBe(true)
    await waitFor(() => expect(settings.getAttribute('aria-expanded')).toBe('true'))
    expect(settings.getAttribute('data-settings-trigger')).toBe('dsh-tauri-ui')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('未提供退出能力时禁用退出图标', () => {
    render(createElement(SettingsTrigger, { wide: true, useSessions: selectSessions }))
    expect(screen.getByRole('button', { name: 'logout' }).hasAttribute('disabled')).toBe(true)
  })
})
