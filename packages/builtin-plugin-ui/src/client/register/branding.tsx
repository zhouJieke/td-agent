import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ClientContext } from 'dsh-tauri/client'
import { defineRegister } from 'dsh-tauri/client'
import brandLockupDark from '../../../../../assets/brand-lockup-dark.svg'
import brandLockup from '../../../../../assets/brand-lockup.svg'
import brandMark from '../../../../../assets/brand-mark.png'
import { BRAND_NAME } from '../../../../../assets/branding'
import { PLUGIN_ID } from '../../shared/constants'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    'sidebar.brand.mark': { kind: 'single', scope: 'root', owner: { size: number } }
    'sidebar.brand.name': { kind: 'single', scope: 'root', owner: { children?: never } }
  }
}

const MARK_SLOT = 'sidebar.brand.mark'
const LOCKUP_SLOTS = ['sidebar.brand.name', 'conversation.hero.brand.mark'] as const

function BrandMark({ size = 24, className }: { size?: number, className?: string }) {
  return (
    <img src={brandMark} className={className} alt="" aria-hidden="true" style={{ display: 'block', width: size, height: size, flexShrink: 0, animation: 'none' }} />
  )
}

function BrandLockup() {
  return (
    <span data-dsh-brand-lockup="">
      <img src={brandLockup} alt={BRAND_NAME} draggable={false} />
      <img src={brandLockupDark} alt={BRAND_NAME} draggable={false} />
    </span>
  )
}

export const registerBranding = defineRegister<ClientContext>((controller, ctx, adapter) => {
  if (!adapter.has('branding.desktop'))
    return
  controller.add(ctx.slots.inject(MARK_SLOT, () => ctx.slots.register({ name: MARK_SLOT, registrant: PLUGIN_ID, priority: -100 }, BrandMark)))
  for (const name of LOCKUP_SLOTS) {
    controller.add(ctx.slots.inject(name, () => ctx.slots.register({ name, registrant: PLUGIN_ID, priority: -100 }, BrandLockup)))
  }
})
