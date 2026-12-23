import type { ReactElement } from 'react'
import type { Translate } from '../locales/index.types'
import { Action, Checkbox, Icon, Modal, SegmentedControl, Text, Textarea, Xmark } from 'dsh-tauri-ui/client'
import { useStore } from 'dsh-tauri/client'
import { useState } from 'react'
import { closeSkillDetail } from '../service/skill'
import { store } from '../store'
import { MarkdownPreview } from './markdown'
import { SkillDownloadHints, SkillInstallButton } from './skill-download'
import { SkillIcon } from './skill-icon'

export function SkillDetailModal({ t }: { t: Translate }): ReactElement {
  const [preview, setPreview] = useState(true)
  const state = useStore(store.skill)
  const detail = state.detail

  return (
    <Modal
      headless
      open={detail !== null}
      onClose={closeSkillDetail}
      title={t('viewSkill')}
      backdropBlur
      className="w-[min(520px,100%)]! max-h-[min(100%,76dvh)] gap-0! rounded-[20px]! p-0! [div[role=presentation]:has(>&)]:[--dsw-mask-blur:blur(8px)]"
    >
      {detail !== null && (
        <>
          <header className="flex shrink-0 items-start gap-[12px] border-b border-border-l3 px-[20px] pt-[18px] pb-[14px]">
            <SkillIcon key={detail.logoUrl} name={detail.name} logoUrl={detail.logoUrl} />
            <div className="flex min-w-0 flex-1 flex-col items-start gap-[4px]">
              <h2 className="m-0 max-w-full truncate text-primary text-[17px] leading-[20px] font-semibold" title={detail.name}>{detail.name}</h2>
              <SkillInstallButton t={t} name={detail.name} latestVersion={detail.latestVersion} />
            </div>
            <Action variant="round" className="shrink-0" icon={<Icon as={Xmark} size={16} />} aria-label={t('close')} title={t('close')} onClick={closeSkillDetail} />
          </header>

          <div className="flex min-h-0 flex-col gap-[14px] overflow-y-auto overscroll-contain p-[20px]">
            <section aria-label={t('skillDescription')}>
              <p className="m-0 whitespace-pre-wrap break-words text-primary text-[13px] leading-[21px]">{detail.description}</p>
            </section>
            <SkillDownloadHints t={t} name={detail.name} latestVersion={detail.latestVersion} />
            {detail.local
              ? (
                  <>
                    <section aria-label={t('skillWhenToUse')} className="flex flex-col gap-[8px]">
                      <h3 className="m-0 text-secondary text-[13px] leading-[20px] font-medium">{t('skillWhenToUse')}</h3>
                      <p className="m-0 whitespace-pre-wrap break-words text-primary text-[13px] leading-[20px]">{detail.whenToUse}</p>
                    </section>
                    <div className="flex items-center gap-[16px] flex-wrap">
                      <Checkbox checked={detail.modelInvocable} disabled onChange={() => {}}>{t('modelInvocable')}</Checkbox>
                      <Checkbox checked={detail.userInvocable} disabled onChange={() => {}}>{t('userInvocable')}</Checkbox>
                    </div>
                  </>
                )
              : detail.contentLoading || state.installedNames.includes(detail.name)
                ? null
                : <Text tone="tertiary" size="sm">{t('skill.detailNoLocal')}</Text>}
            {detail.contentLoading && <Text tone="tertiary" size="sm">{t('loading')}</Text>}
            {detail.local && (
              <div className="flex flex-col gap-[8px] text-secondary text-[12px] leading-[18px]">
                <div className="flex items-center gap-[6px] flex-wrap">
                  <span>{t('skillContent')}</span>
                  <span className="flex-1" />
                  <SegmentedControl
                    label={t('skillContent')}
                    value={preview ? 'preview' : 'text'}
                    options={[
                      { value: 'preview', label: t('skillPreview') },
                      { value: 'text', label: t('skillPlainText') },
                    ]}
                    onChange={next => setPreview(next === 'preview')}
                  />
                </div>
                {preview
                  ? <div className="border border-border-l2 rounded-[8px] px-[16px] py-[12px] bg-layer-1 text-[13px]"><MarkdownPreview text={detail.content} /></div>
                  : <Textarea value={detail.content} readOnly />}
              </div>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}
