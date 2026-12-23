import type { DesktopUpdateStatus } from '../../../../builtin-plugin-tauri/src/shared/desktop-update'
import { defineRegister, emit, isTauri, listen } from 'dsh-tauri/client'
import { DESKTOP_UPDATE_READY_EVENT, DESKTOP_UPDATE_STATE_EVENT } from '../../../../builtin-plugin-tauri/src/shared/constants'
import { store } from '../store'

export const registerDesktopUpdate = defineRegister((controller) => {
  if (!isTauri())
    return
  controller.add(() => store.desktopUpdate.setStatus(null))
  void listen<DesktopUpdateStatus | null>(DESKTOP_UPDATE_STATE_EVENT, ({ payload }) => {
    if (!controller.isDisposed())
      store.desktopUpdate.setStatus(payload)
  }).then((off) => {
    if (controller.isDisposed()) {
      off()
      return
    }
    controller.add(off)
    return emit(DESKTOP_UPDATE_READY_EVENT)
  }).catch(error => console.warn('[DesktopUpdater] failed to subscribe to update state:', error))
})
