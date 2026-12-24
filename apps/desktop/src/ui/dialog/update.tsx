import type { PropsWithOverlays } from '@overlastic/react'
import { AlertDialog, Button, Description, ProgressBar, Spinner } from '@heroui/react'
import { useDisclosure } from '@overlastic/react'
import { useWatch } from '@reause/core'
import { useMutation } from '@tanstack/react-query'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { If } from 'react-if-lite'
import { useStore } from 'valtio-define'
import { Info } from '@/components/info'
import { store } from '@/store'
import { IS_MACOS } from '@/utils/window-frame'

export interface DesktopUpdateDialogProps extends PropsWithOverlays {
  checkOnOpen?: boolean
}

export function DesktopUpdateDialog(props: DesktopUpdateDialogProps) {
  const disclosure = useDisclosure({ props })
  const { t } = useTranslation()
  const { updateInfo, checking, downloading, downloadProgress, downloadError, openingInstaller } = useStore(store.desktopUpdater)
  const startedRef = useRef(false)
  const check = useMutation({ mutationFn: () => store.desktopUpdater.check() })
  const install = useMutation({
    mutationFn: async () => {
      if (!store.desktopUpdater.updateInfo?.downloaded) {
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
  const busyInstalling = openingInstaller || (install.isPending && !downloading)
  let title = t('menu.check_update')
  if (showUpdate)
    title = t('update.desktop_title')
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
            <AlertDialog.Header>
              <AlertDialog.Icon status="default" />
              <AlertDialog.Heading>{title}</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body className="space-y-3" aria-live="polite">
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
                <div className="space-y-1.5">
                  <Info term={t('ui.current_version')}>{updateInfo?.currentVersion}</Info>
                  <Info term={t('update.new_version_label')}>{updateInfo?.version}</Info>
                  <Description className="block text-xs">{installHint}</Description>
                  <If cond={updateInfo?.downloaded}>
                    <Description className="block text-xs">{t('update.desktop_downloaded')}</Description>
                  </If>
                </div>
              </If>
              <If cond={downloading}>
                <div className="space-y-1">
                  <div className="flex justify-between text-xs text-muted">
                    <span>{t('update.desktop_downloading')}</span>
                    <span>
                      {Math.round(downloadProgress)}
                      %
                    </span>
                  </div>
                  <ProgressBar value={downloadProgress} aria-label={t('update.desktop_downloading')}>
                    <ProgressBar.Track><ProgressBar.Fill /></ProgressBar.Track>
                  </ProgressBar>
                  <Description className="block text-xs">{t('update.background_hint')}</Description>
                </div>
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
                <Button variant="primary" isDisabled={busyInstalling} onPress={() => install.mutate()}>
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
