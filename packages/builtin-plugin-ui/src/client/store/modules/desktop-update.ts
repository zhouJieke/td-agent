import type { DesktopUpdateStatus } from '../../../../../builtin-plugin-tauri/src/shared/desktop-update'
import { defineStore } from 'dsh-tauri/client'

export const desktopUpdate = defineStore({
  state: () => ({ status: null as DesktopUpdateStatus | null }),
  actions: {
    setStatus(status: DesktopUpdateStatus | null) {
      this.status = status
    },
  },
})
