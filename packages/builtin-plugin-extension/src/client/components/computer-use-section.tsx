import type { ReactElement } from 'react'
import { SlotOutlet } from 'dsh-tauri-ui/client'
import { locale } from '../locales'

export function ComputerUseSection(): ReactElement {
  locale.useLocale()
  return (
    <section data-dsh-computer-use-settings>
      <header className="flex items-center justify-between gap-4 mb-6">
        <h1 className="text-xl font-medium">{locale.text('computerUse')}</h1>
        <SlotOutlet slotKey="plugins.item.control" opts={{ entryKey: 'ui-cua' }} />
      </header>
      <SlotOutlet slotKey="plugins.item" ownerProps={{ view: 'page' }} opts={{ only: 'ui-cua' }} />
    </section>
  )
}
