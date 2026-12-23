import type { ClientContext, SlotRegistry, StoredEntry, Translate } from 'dsh-tauri/client'
import type { ComponentType } from 'react'
import { defineRegister } from 'dsh-tauri/client'
import { createElement } from 'react'
import { PLUGIN_ID } from '../../shared/constants'
import { SETTINGS_ONBOARDING_SLOT, SETTINGS_SECTION_SLOT } from '../constants'
import { locale } from '../locales'
import { loadOnboardingSteps, loadSections } from '../service/sections'
import { ApplicationVersion } from '../ui/application-version'

export const registerSettingsSections = defineRegister<ClientContext>((controller, ctx) => {
  const sync = (): void => {
    void loadSections(ctx.slots)
    void loadOnboardingSteps(ctx.slots)
  }

  sync()
  controller.add(ctx.slots.subscribe(SETTINGS_SECTION_SLOT as never, sync))
  controller.add(ctx.slots.subscribe(SETTINGS_ONBOARDING_SLOT as never, sync))
  controller.add(ctx.locale.subscribe(sync))

  const slot = 'settings.general.group.updates.item' as Parameters<SlotRegistry['inject']>[0]
  controller.add(ctx.slots.inject(slot, function* () {
    if (ctx.slots.spec(slot)?.kind !== 'list')
      return
    let original: StoredEntry | undefined
    let wrapper: unknown
    let unregister: (() => void) | undefined
    function syncVersion(): void {
      const next = ctx.slots.entries(slot).find(entry => entry.options.id === 'current-version' && entry.component !== wrapper)
      if (next === original)
        return
      unregister?.()
      unregister = undefined
      original = next
      if (!next || typeof next.component !== 'function' || Object.keys(next.children ?? {}).length > 0)
        return
      const priority = (next.options.priority ?? 0) - 1
      if (!Number.isFinite(priority) || priority >= (next.options.priority ?? 0))
        return
      const source = next
      const Original = next.component as ComponentType<Record<string, unknown>>
      function CoreVersion(props: Record<string, unknown> & { t: Translate }) {
        if (!ctx.slots.entries(slot).includes(source))
          return null
        const t: Translate = (key, params) => key === 'general.currentVersion'
          ? locale.text('coreVersion', params)
          : props.t(key, params)
        return createElement(Original, { ...props, t })
      }
      wrapper = CoreVersion
      const unregisterCore = ctx.slots.register({
        ...next.options,
        name: slot,
        priority,
        registrant: PLUGIN_ID,
        locale: next.locale,
        inject: next.inject,
        store: next.store,
      } as never, CoreVersion as never)
      const unregisterApplication = ctx.slots.register({
        name: slot,
        id: 'application-version',
        order: (next.options.order ?? 0) - 0.5,
        registrant: PLUGIN_ID,
      } as never, ApplicationVersion as never)
      unregister = () => {
        unregisterApplication()
        unregisterCore()
      }
    }
    yield () => unregister?.()
    yield ctx.slots.subscribe(slot, syncVersion)
    syncVersion()
  }))
})
