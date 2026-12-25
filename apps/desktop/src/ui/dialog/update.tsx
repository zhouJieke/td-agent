import type { PropsWithOverlays } from '@overlastic/react'
import type { InstallStage } from '@/store/modules/desktop-updater/types'
import { ArrowRight, CircleArrowDown } from '@gravity-ui/icons'
import { AlertDialog, Button, Description, ProgressBar, Spinner } from '@heroui/react'
import { useDisclosure } from '@overlastic/react'
import { useWatch } from '@reause/core'
import { useMutation } from '@tanstack/react-query'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { If } from 'react-if-lite'
import { useStore } from 'valtio-define'
import { store } from '@/store'
import { macInstallStages, systemInstallStages } from '@/store/modules/desktop-updater/types'
import { formatBytes } from '@/utils/format-bytes'
import { IS_MACOS } from '@/utils/window-frame'

export interface DesktopUpdateDialogProps extends PropsWithOverlays {
  checkOnOpen?: boolean
}

function InstallProgress({ stage }: { stage: InstallStage }) {
  const { t } = useTranslation()
  const stages = IS_MACOS ? macInstallStages : systemInstallStages
  const index = stages.indexOf(stage)
  const step = `${index + 1} / ${stages.length}`
  const label = IS_MACOS && stage === 'handoff' ? t('update.install_restart_pending') : t(`update.install_${stage}`)

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-sm" role="status">
        <Spinner size="sm" aria-hidden />
        <span className="flex-1">{label}</span>
        <span className="text-xs text-muted tabular-nums" dir="ltr">{step}</span>
      </div>
      <div className="flex gap-1" role="progressbar" aria-label={label} aria-valuenow={index} aria-valuemin={0} aria-valuemax={stages.length} aria-valuetext={`${step} · ${label}`}>
        {stages.map((item, i) => (
          <span
            key={item}
            className="h-1.5 flex-1 rounded-full bg-default data-[active=true]:bg-accent/60 data-[done=true]:bg-accent motion-safe:data-[active=true]:animate-pulse"
            data-active={i === index}
            data-done={i < index}
          />
        ))}
      </div>
      <Description className="block text-xs">{t(IS_MACOS ? 'update.install_wait_mac' : 'update.install_wait')}</Description>
    </div>
  )
}

function DownloadProgress() {
  const { t } = useTranslation()
  const { downloadProgress, downloadedBytes, totalBytes } = useStore(store.desktopUpdater)
  const known = totalBytes > 0
  const size = known ? `${formatBytes(downloadedBytes)} / ${formatBytes(totalBytes)}` : formatBytes(downloadedBytes)
  const label = t('update.desktop_downloading')

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span>{label}</span>
        <If cond={known}>
          <span className="font-medium tabular-nums">{`${Math.floor(downloadProgress)}%`}</span>
        </If>
      </div>
      <ProgressBar value={downloadProgress} isIndeterminate={!known} aria-label={label}>
        <ProgressBar.Track><ProgressBar.Fill /></ProgressBar.Track>
      </ProgressBar>
      <div className="flex flex-wrap justify-between gap-x-2 gap-y-1 text-xs text-muted">
        <If cond={downloadedBytes > 0 || known}>
          <span className="tabular-nums" dir="ltr">{size}</span>
        </If>
        <span>{t('update.background_hint')}</span>
      </div>
    </div>
  )
}

export function DesktopUpdateDialog(props: DesktopUpdateDialogProps) {
  const disclosure = useDisclosure({ props })
  const { t } = useTranslation()
  const { updateInfo, checking, downloading, downloadError, installStage } = useStore(store.desktopUpdater)
  const startedRef = useRef(false)
  const check = useMutation({ mutationFn: () => store.desktopUpdater.check() })
  const install = useMutation({
    mutationFn: async (openInstaller: boolean) => {
      if (!openInstaller) {
        await store.desktopUpdater.download()
        return false
      }
      return store.desktopUpdater.downloadAndOpen()
    },
    onSuccess: (opened) => {
      if (opened)
        disclosure.cancel()
    },
  })
  const busyChecking = checking || check.isPending
  const checkFailed = check.isError && !busyChecking
  const showUpdate = updateInfo != null && !busyChecking && !checkFailed
  const upToDate = check.isSuccess && updateInfo == null && !busyChecking
  const busyInstalling = !!installStage || (install.isPending && install.variables)
  let title = t('menu.check_update')
  if (showUpdate)
    title = t('update.desktop_title')
  if (showUpdate && updateInfo.downloaded)
    title = t('update.desktop_downloaded')
  if (busyInstalling)
    title = t('update.install_progress')
  let primaryLabel = t('update.download')
  if (downloadError)
    primaryLabel = t('update.retry')
  if (updateInfo?.downloaded)
    primaryLabel = t('update.open_installer')
  if (updateInfo?.downloaded && IS_MACOS)
    primaryLabel = t('update.install_restart')
  let installHint = t('update.install_hint')
  if (IS_MACOS)
    installHint = t('update.macos_install_hint')
  let checkFailure = t('update.check_failed')
  if (String(check.error).includes('UPDATE_CHANNEL_UNSUPPORTED'))
    checkFailure = t('update.unsupported')
  let downloadFailure = t('update.desktop_download_failed')
  if (downloadError?.startsWith('INTEGRITY_'))
    downloadFailure = t('update.integrity_failed')

  useWatch(disclosure.visible, (visible) => {
    if (visible && props.checkOnOpen && !startedRef.current) {
      startedRef.current = true
      check.mutate()
    }
  }, { immediate: true })

  function handleClose() {
    if (!busyInstalling)
      disclosure.cancel()
  }

  return (
    <AlertDialog onOpenChange={handleClose} isOpen={disclosure.visible}>
      <AlertDialog.Backdrop>
        <AlertDialog.Container>
          <AlertDialog.Dialog className="sm:max-w-[420px]" data-testid="dsh-desktop-update-dialog">
            <AlertDialog.CloseTrigger isDisabled={busyInstalling} />
            <AlertDialog.Header className="flex-row items-center gap-3">
              <AlertDialog.Icon status="accent"><CircleArrowDown aria-hidden /></AlertDialog.Icon>
              <AlertDialog.Heading>{title}</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body className="space-y-4">
              <If cond={busyChecking}>
                <div className="flex items-center gap-2 text-sm text-muted">
                  <Spinner size="sm" />
                  <span>{t('update.checking')}</span>
                </div>
              </If>
              <If cond={checkFailed}>
                <p role="alert" className="text-sm text-danger">{checkFailure}</p>
              </If>
              <If cond={upToDate}>
                <Description>{t('update.up_to_date')}</Description>
              </If>
              <If cond={showUpdate}>
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-xl bg-default/50 px-4 py-3 text-center">
                  <div>
                    <div className="text-xs text-muted">{t('ui.current_version')}</div>
                    <div className="mt-1 font-medium tabular-nums">{updateInfo?.currentVersion}</div>
                  </div>
                  <ArrowRight className="size-4 text-muted rtl:rotate-180" aria-hidden />
                  <div>
                    <div className="text-xs text-muted">{t('update.new_version_label')}</div>
                    <div className="mt-1 font-semibold text-accent tabular-nums">{updateInfo?.version}</div>
                  </div>
                </div>
                <If cond={!downloading && !busyInstalling && !downloadError}>
                  <Description className="block text-sm leading-relaxed">{installHint}</Description>
                </If>
              </If>
              <If cond={downloading}>
                <DownloadProgress />
              </If>
              <If cond={busyInstalling}>
                <InstallProgress stage={installStage ?? 'verify'} />
              </If>
              <If cond={showUpdate && !!downloadError && !downloading}>
                <p role="alert" className="text-sm text-danger">{downloadFailure}</p>
              </If>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button variant="tertiary" onPress={handleClose} isDisabled={busyInstalling}>
                {t('update.later')}
              </Button>
              <If cond={checkFailed}>
                <Button variant="primary" onPress={() => check.mutate()}>{t('update.retry')}</Button>
              </If>
              <If cond={showUpdate && !downloading}>
                <Button variant="primary" isDisabled={busyInstalling || install.isPending} onPress={() => install.mutate(!!updateInfo?.downloaded)}>
                  {primaryLabel}
                </Button>
              </If>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </AlertDialog>
  )
}
