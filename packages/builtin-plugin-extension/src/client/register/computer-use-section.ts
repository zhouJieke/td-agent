import type { ClientContext } from 'dsh-tauri/client'
import { defineRegister } from 'dsh-tauri/client'
import { ComputerUseSection } from '../components/computer-use-section'
import { PLUGIN_ID } from '../constants'
import { locale } from '../locales'

const COMPUTER_USE_SECTION_ORDER = 1
const SETTINGS_SECTION_SLOT = 'settings.section'

export const computerUseSectionFeature = defineRegister<ClientContext>((controller, ctx) => {
  controller.add(ctx.slots.inject(SETTINGS_SECTION_SLOT as never, () => ctx.slots.register({
    name: SETTINGS_SECTION_SLOT,
    id: `${PLUGIN_ID}.computer-use`,
    order: COMPUTER_USE_SECTION_ORDER,
    registrant: PLUGIN_ID,
    label: () => locale.text('computerUse'),
  } as never, ComputerUseSection)))
})
