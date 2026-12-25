import type {
  DesktopAboutInfo,
  DesktopDownloadProgress,
  DesktopUpdateInfo,
  InstallStage,
} from './types'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import i18next from 'i18next'
import { defineStore } from 'valtio-define'
import { toast } from '@/utils/toast'
import { IS_MACOS } from '@/utils/window-frame'
import { setting } from '../setting'
import { macInstallStages, systemInstallStages } from './types'

let checkTask: Promise<DesktopUpdateInfo | null> | null = null
let downloadTask: Promise<void> | null = null
let downloadAndOpenTask: Promise<boolean> | null = null
let notifiedVersion: string | null = null
let notificationKey: string | null = null

export const desktopUpdater = defineStore({
  state: () => ({
    updateInfo: null as DesktopUpdateInfo | null,
    checking: false,
    downloading: false,
    downloadError: null as string | null,
    installStage: null as InstallStage | null,
    downloadProgress: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    about: null as DesktopAboutInfo | null,
  }),
  actions: {
    check(): Promise<DesktopUpdateInfo | null> {
      if (checkTask)
        return checkTask
      this.checking = true
      const task = (async () => {
        try {
          const info = await invoke<DesktopUpdateInfo | null>('check_desktop_update')
          if (info) {
            if (this.updateInfo?.version !== info.version || info.downloaded)
              this.downloadError = null
            this.updateInfo = info
            if (setting.auto_update)
              void this.download()
          }
          else {
            this.updateInfo = null
            this.downloadError = null
          }
          return info
        }
        finally {
          checkTask = null
          this.checking = false
        }
      })()
      checkTask = task
      return task
    },
    download(): Promise<void> {
      if (downloadTask)
        return downloadTask
      const info = this.updateInfo
      if (!info || info.downloaded)
        return Promise.resolve()

      this.downloadError = null
      this.downloading = true
      this.downloadProgress = 0
      downloadTask = invoke<DesktopUpdateInfo>('download_desktop_update')
        .then((updated) => {
          this.updateInfo = updated
        })
        .catch((err) => {
          this.downloadError = String(err)
          console.error('[DesktopUpdater] download failed:', err)
        })
        .finally(() => {
          downloadTask = null
          this.downloading = false
          this.downloadProgress = 0
          this.downloadedBytes = 0
          this.totalBytes = 0
        })
      return downloadTask
    },
    notify(onOpen: () => void): void {
      const info = this.updateInfo
      if (!info || !setting.auto_update) {
        if (notificationKey)
          toast.close(notificationKey)
        notificationKey = null
        return
      }
      const content = {
        title: i18next.t(info.downloaded ? 'update.desktop_ready' : 'update.desktop_available', { version: info.version }),
        description: i18next.t(info.downloaded ? 'update.desktop_downloaded' : 'update.background_hint'),
        actionProps: {
          children: i18next.t('update.view'),
          onPress: () => {
            if (notificationKey)
              toast.close(notificationKey)
            notificationKey = null
            onOpen()
          },
        },
      }
      if (notifiedVersion === info.version) {
        if (notificationKey)
          toast.update(notificationKey, content)
        return
      }
      if (notificationKey)
        toast.close(notificationKey)
      notifiedVersion = info.version
      notificationKey = toast(content.title, { ...content, timeout: 0 })
    },
    async loadAbout(): Promise<DesktopAboutInfo | null> {
      if (!this.about) {
        try {
          this.about = await invoke<DesktopAboutInfo>('get_desktop_about')
        }
        catch (err) {
          console.warn('[DesktopUpdater] failed to load about info:', err)
        }
      }
      return this.about
    },
    downloadAndOpen(): Promise<boolean> {
      if (downloadAndOpenTask)
        return downloadAndOpenTask
      const task = (async () => {
        const info = this.updateInfo
        if (!info)
          return false

        let path = info.path
        if (!info.downloaded) {
          await this.download()
          const updated = this.updateInfo
          if (!updated?.downloaded) {
            toast(i18next.t('update.desktop_download_failed'), {
              variant: 'danger',
              placement: 'bottom end',
            })
            return false
          }
          path = updated.path
        }

        this.installStage = 'verify'
        try {
          await invoke('open_desktop_installer', { path })
          let message = 'update.desktop_opened'
          if (IS_MACOS)
            message = 'update.macos_installing'
          toast(i18next.t(message), {
            variant: 'default',
            placement: 'bottom end',
          })
          this.updateInfo = null
          return true
        }
        catch (err) {
          if (String(err).includes('UPDATE_NOT_FOUND'))
            this.updateInfo = { ...info, downloaded: false }
          console.error('[DesktopUpdater] failed to open installer:', err)
          const current = this.updateInfo
          const error = err instanceof Error ? err.message : String(err)
          if (current?.path === path && /^(?:UPDATE_CACHE_UNVERIFIED|UPDATE_NOT_FOUND):/.test(error))
            this.updateInfo = { ...current, downloaded: false }
          let message = 'update.desktop_open_failed'
          if (IS_MACOS)
            message = 'update.macos_install_failed'
          if (error.startsWith('UPDATE_INSTALL_LOCATION:') || error.startsWith('UPDATE_INSTALL_PERMISSION:'))
            message = 'update.macos_install_location'
          if (error.startsWith('UPDATE_SIGNATURE_INVALID:') || error.startsWith('UPDATE_NOTARIZATION_INVALID:'))
            message = 'update.signature_failed'
          toast(i18next.t(message), {
            variant: 'danger',
            placement: 'bottom end',
          })
          return false
        }
      })().finally(() => {
        this.installStage = null
        downloadAndOpenTask = null
      })
      downloadAndOpenTask = task
      return task
    },
  },
})
listen<DesktopDownloadProgress>('desktop-update-progress', (e) => {
  if (!desktopUpdater.downloading)
    return
  desktopUpdater.downloadProgress = e.payload.percentage
  desktopUpdater.downloadedBytes = e.payload.downloaded
  desktopUpdater.totalBytes = e.payload.total
  if (e.payload.message) {
    toast(e.payload.message, {
      variant: 'default',
      placement: 'bottom end',
    })
  }
}).catch((err) => {
  console.error('[DesktopUpdater] failed to listen desktop-update-progress:', err)
})

listen<InstallStage>('desktop-install-progress', ({ payload }) => {
  const current = desktopUpdater.installStage
  const stages = IS_MACOS ? macInstallStages : systemInstallStages
  if (current && stages.indexOf(payload) > stages.indexOf(current))
    desktopUpdater.installStage = payload
}).catch((err) => {
  console.error('[DesktopUpdater] failed to listen desktop-install-progress:', err)
})
