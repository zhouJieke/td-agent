import type { DesktopUpdateStatus } from '../../../../packages/builtin-plugin-tauri/src/shared/desktop-update'
import type { DshPlugin } from '@/types'
import { useOverlay } from '@overlastic/react'
import { useEventListener, useIntervalFn, useMount, useUnmount, useWatch } from '@reause/core'
import { useQueryClient } from '@tanstack/react-query'
import { invoke } from '@tauri-apps/api/core'
import { emitTo, listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { If } from 'react-if-lite'
import { useStore } from 'valtio-define'
import { queryKeys } from '@/config/query-keys'
import { useListen } from '@/hooks/use-listen'
import { useRestartSettlement } from '@/hooks/use-restart-settlement'
import { useThemeAdaptive } from '@/hooks/use-theme-adaptive'
import { useWakelockRelease } from '@/hooks/use-wakelock-release'
import { useFrameChrome } from '@/hooks/use-window-chrome'
import { DesktopUpdateDialog } from '@/ui/dialog/update'
import { toast } from '@/utils/toast'
import { isHostedDocument, isHostedServiceDocument } from '@/utils/window-presentation'
import { DESKTOP_UPDATE_OPEN_EVENT, DESKTOP_UPDATE_READY_EVENT, DESKTOP_UPDATE_STATE_EVENT } from '../../../../packages/builtin-plugin-tauri/src/shared/constants'
import { store } from '../store'
import { Recovery } from '../ui/plugin/recovery'
import { Shell } from './shell'
import '../i18n'

/** 核心更新复查间隔：只在启动时查一次，长期运行的窗口会一直错过上游新发布 */
const CORE_UPDATE_POLL_INTERVAL = 30 * 60_000

interface DownloadFinishedPayload {
  url: string
  path: string | null
  success: boolean
}

export function App() {
  const queryClient = useQueryClient()
  useListen<DshPlugin[]>('dsh-plugins-updated', ({ payload }) => {
    queryClient.setQueryData(queryKeys.plugins, payload)
  })

  const { t } = useTranslation()
  const { status } = useStore(store.harness)
  const { hydrated: settingReady, auto_update: autoUpdate } = useStore(store.setting)
  const { updateInfo, updating } = useStore(store.harnessUpdater)
  const { updateInfo: desktopUpdate, downloadError, downloading, downloadProgress } = useStore(store.desktopUpdater)
  const openDesktopUpdate = useOverlay(DesktopUpdateDialog)
  const startupUpdateCheckedRef = useRef(false)
  const updateBridgeRef = useRef<{ disposed: boolean, unlisten?: () => void }>({ disposed: false })

  useWakelockRelease()
  useRestartSettlement()
  useThemeAdaptive()
  useFrameChrome()

  useEventListener('keydown', (event: KeyboardEvent) => {
    if (!import.meta.env.DEV)
      return
    if (!event.ctrlKey || !event.shiftKey)
      return
    if (event.code === 'Digit1') {
      event.preventDefault()
      store.recovery.setRuntimeRecovery({
        plugins: ['dsh-better-sidebar'],
        reason: 'slot_conflict',
        detail: 'sidebar',
        rawError: 'Preview: dsh-better-sidebar reported a UI slot conflict.',
      })
    }
    else if (event.code === 'Digit2') {
      event.preventDefault()
      store.harness.fail('Preview: plugin startup failure')
      store.recovery.setRuntimeRecovery({
        plugins: ['dsh-better-sidebar'],
        reason: 'duplicate_loader_entry',
        detail: 'dshSidebarApi',
        rawError: 'Preview: duplicate loader entry id: dshSidebarApi',
      })
    }
  })

  useMount(() => {
    store.harness.startup()
  })

  useWatch([settingReady], () => {
    if (!settingReady || startupUpdateCheckedRef.current || getCurrentWindow().label !== 'main')
      return
    if (isHostedDocument() && !isHostedServiceDocument())
      return
    startupUpdateCheckedRef.current = true
    void store.desktopUpdater.check().catch(error => console.warn('[DesktopUpdater] startup update check failed:', error))
  }, { immediate: true })

  function publishDesktopUpdate() {
    const updater = store.desktopUpdater
    const info = updater.updateInfo
    let payload: DesktopUpdateStatus | null = null
    if (info) {
      payload = {
        version: info.version,
        downloaded: info.downloaded,
        downloading: updater.downloading,
        progress: updater.downloadProgress,
      }
    }
    void emitTo({ kind: 'Window', label: getCurrentWindow().label }, DESKTOP_UPDATE_STATE_EVENT, payload)
      .catch(error => console.warn('[DesktopUpdater] failed to publish update state:', error))
  }

  useMount(() => {
    const bridge: typeof updateBridgeRef.current = { disposed: false }
    updateBridgeRef.current = bridge
    void listen(DESKTOP_UPDATE_READY_EVENT, publishDesktopUpdate, { target: { kind: 'Window', label: getCurrentWindow().label } })
      .then((off) => {
        if (bridge.disposed) {
          off()
          return
        }
        bridge.unlisten = off
        publishDesktopUpdate()
      })
      .catch(error => console.warn('[DesktopUpdater] failed to listen for update readiness:', error))
  })
  useUnmount(() => {
    updateBridgeRef.current.disposed = true
    updateBridgeRef.current.unlisten?.()
  })
  useWatch([desktopUpdate?.version, desktopUpdate?.downloaded, downloading, downloadProgress], publishDesktopUpdate)
  useListen(DESKTOP_UPDATE_OPEN_EVENT, () => {
    if (store.desktopUpdater.updateInfo)
      void openDesktopUpdate().catch(() => {})
  })

  useWatch([desktopUpdate?.version, desktopUpdate?.downloaded, downloadError, downloading, autoUpdate, status], () => {
    if (getCurrentWindow().label !== 'main' || status !== 'ready')
      return
    store.desktopUpdater.notify(() => {
      void openDesktopUpdate().catch(() => {})
    })
  }, { immediate: true })

  const toastKeyRef = useRef<string | null>(null)
  useListen<DownloadFinishedPayload>('harness-download-finished', ({ payload }) => {
    if (status !== 'ready')
      return
    if (toastKeyRef.current)
      toast.close(toastKeyRef.current)
    const { success, path } = payload
    toastKeyRef.current = toast(success ? t('download.saved') : t('download.failed'), {
      description: success && path
        ? (
            <div className="truncate max-w-[300px]">
              {`${t('download.saved_to')}: ${path}`}
            </div>
          )
        : undefined,
      placement: 'bottom end',
      actionProps: success && path
        ? {
            children: t('download.show_in_folder'),
            variant: 'tertiary',
            onPress: () => {
              if (toastKeyRef.current)
                toast.close(toastKeyRef.current)
              void invoke('reveal_in_folder', { path }).catch((err) => {
                console.error('[Harness] reveal_in_folder failed:', err)
              })
            },
          }
        : undefined,
      onClose: () => {
        toastKeyRef.current = null
      },
    })
  })

  function checkCoreUpdate() {
    if (!store.setting.hydrated || !store.setting.installed)
      return
    void store.harnessUpdater.checkForUpdate()
  }
  useIntervalFn(checkCoreUpdate, CORE_UPDATE_POLL_INTERVAL)

  useWatch([updateInfo, updating], () => {
    if (!updateInfo || updating)
      return
    store.harnessUpdater.showToast(() => store.harnessUpdater.handleUpdate())
  }, { immediate: true })

  return (
    <div className="flex h-screen w-screen pointer-events-none" data-testid="dsh-shell-root">
      <Shell />
      <If cond={status === 'ready'}>
        <Recovery />
      </If>
    </div>
  )
}
