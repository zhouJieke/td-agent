import type { ComponentType } from 'react'
import { SlotCore } from '@deepseek-ai/dsh-client-ui-slots/src/client/index.ts'
import { createElement, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { registerSettingsSections } from './sections'

const mocks = vi.hoisted(() => ({ useInvoke: vi.fn() }))

vi.mock('dsh-tauri/client', async () => ({
  ...await import('../../../../builtin-plugin-tauri/src/client/register'),
  ...await import('../../../../builtin-plugin-tauri/src/client/locale'),
  useInvoke: mocks.useInvoke,
}))
vi.mock('../service/sections', () => ({ loadSections: vi.fn(), loadOnboardingSteps: vi.fn() }))

const cleanups: Array<() => void> = []
const SLOT = 'settings.general.group.updates.item'

afterEach(() => {
  for (const dispose of cleanups.splice(0).reverse())
    dispose()
  vi.restoreAllMocks()
})

it.each(['1.0.2', '2.5.0'])('shows runtime app version %s in a separate settings item above the core version', async (appVersion) => {
  mocks.useInvoke.mockReturnValue({ data: { app_version: appVersion } })
  const core = new SlotCore()
  cleanups.push(core.register({ name: 'root', children: { [SLOT]: { kind: 'list', scope: 'root' } } } as never, (() => null) as never))
  const inject = () => ({ unlock: 'original action' })
  function Original({ t }: { t: (key: string, params?: Record<string, unknown>) => string }) {
    const [version] = useState('0.3.0-rc.3')
    return createElement('div', {}, `${t('general.currentVersion', { version })} | ${t('checkUpdates')}`)
  }
  cleanups.push(core.register({ name: SLOT, id: 'current-version', order: 101, locale: 'settings', inject } as never, Original as never))
  const slots = {
    spec: core.spec.bind(core),
    entries: core.entries.bind(core),
    register: core.register.bind(core),
    subscribe: core.subscribe.bind(core),
    inject(_slot: string, setup: () => Iterable<() => void>) {
      const disposers = [...setup()]
      return () => disposers.reverse().forEach(dispose => dispose())
    },
  }
  const dispose = registerSettingsSections.call({ slots, locale: { subscribe: () => () => {} } })
  cleanups.push(dispose)
  await Promise.resolve()
  const entries = [...core.entriesOfSlot(SLOT)].sort((a, b) => (a.options.order ?? 0) - (b.options.order ?? 0))
  expect(entries.map(entry => entry.options.id)).toEqual(['application-version', 'current-version'])
  const [applicationEntry, entry] = entries
  expect(entry.options).toMatchObject({ id: 'current-version', order: 101, priority: -1 })
  expect(entry.locale).toBe('settings')
  expect(entry.inject).toBe(inject)
  const applicationHtml = renderToStaticMarkup(createElement(applicationEntry.component as ComponentType))
  expect(applicationHtml).toBe(`<div class="py-[16px] text-[14px] leading-[22px] text-primary">Current app version: ${appVersion}</div>`)
  const html = renderToStaticMarkup(createElement(entry.component as ComponentType<{ t: (key: string) => string }>, { t: key => `official:${key}` }))
  expect(html).toBe('<div>Core version: 0.3.0-rc.3 | official:checkUpdates</div>')
  expect(mocks.useInvoke).toHaveBeenCalledWith('get_runtime_info')
  dispose()
  expect(core.entriesOfSlot(SLOT)).toHaveLength(1)
  expect(core.entriesOfSlot(SLOT)[0].component).toBe(Original)
})
