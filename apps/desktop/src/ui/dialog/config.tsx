import type { PropsWithOverlays } from '@overlastic/react'
import { Modal } from '@heroui/react'
import { useDisclosure } from '@overlastic/react'
import { useListener } from '@reause/core'
import { useTranslation } from 'react-i18next'
import { hooks } from '@/config/hooks'
import { ConfigAppearance } from '@/ui/config/appearance'

export function ConfigDialog(props: PropsWithOverlays) {
  const disclosure = useDisclosure({ props })
  const { t } = useTranslation()

  useListener(hooks['config.dialog.hidden'].on, disclosure.cancel)

  return (
    <Modal isOpen={disclosure.visible} onOpenChange={disclosure.cancel}>
      <Modal.Backdrop>
        <Modal.Container size="lg">
          <Modal.Dialog data-testid="dsh-config-dialog" className="w-[calc(100vw-32px)] max-w-[840px] h-[calc(100vh-32px)] max-h-[840px] pr-2.5">
            <Modal.CloseTrigger data-testid="dsh-config-dialog-close" />
            <Modal.Header className="mb-3">
              <Modal.Heading data-testid="dsh-config-dialog-title">
                {t('app.config')}
              </Modal.Heading>
            </Modal.Header>
            <Modal.Body data-testid="dsh-config-panel-body" className="overflow-auto min-h-0 pr-2.5">
              <ConfigAppearance />
            </Modal.Body>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  )
}
