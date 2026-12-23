import type { KeyboardEvent, MouseEvent, ReactElement, ReactNode } from 'react'
import type { Translate } from '../locales/index.types'
import type { SkillSummary } from '../types'
import { Card, Icon, Persons, Tag } from 'dsh-tauri-ui/client'
import { parseBizTags } from '../store/modules/skill.utils'
import { SkillIcon } from './skill-icon'

interface SkillCardProps {
  t: Translate
  skill: SkillSummary
  actions?: ReactNode
  onSelect?: (skill: SkillSummary) => void
}

export function SkillCard({ t, skill, actions, onSelect }: SkillCardProps): ReactElement {
  const tags = parseBizTags(skill.bizTags)
  const teamName = typeof skill.teamName === 'string' ? skill.teamName.trim() : ''
  const activate = (): void => onSelect?.(skill)
  const handleKeyDown = (event: KeyboardEvent<HTMLLIElement>): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      activate()
    }
  }
  const interaction = onSelect === undefined
    ? {}
    : {
        role: 'button' as const,
        tabIndex: 0,
        title: t('viewSkill'),
        onClick: (event: MouseEvent<HTMLLIElement>) => {
          if (event.target instanceof Element && event.target.closest('button, a, input, label') !== null)
            return
          activate()
        },
        onKeyDown: handleKeyDown,
      }

  return (
    <Card
      variant={onSelect === undefined ? 'default' : 'link'}
      className="mx-0 flex flex-col gap-[10px] rounded-[18px] border border-border-l2 bg-layer-3 px-[16px] py-[12px] transition-colors focus-visible:shadow-focus-ring focus-visible:outline-none"
      {...interaction}
    >
      <div className="flex items-start gap-[14px]">
        <SkillIcon key={skill.logoUrl} name={skill.name} logoUrl={skill.logoUrl} />
        <Card.Content className="gap-[6px]">
          <Card.Title className="text-[15px] leading-[22px]" title={skill.name}>
            {skill.name}
          </Card.Title>
          <Card.Description className="text-secondary leading-[20px]" title={skill.description ?? undefined}>
            {skill.description ?? t('skill.noDescription')}
          </Card.Description>
        </Card.Content>
        {actions === undefined ? null : <Card.End>{actions}</Card.End>}
      </div>
      <div className="mt-auto flex h-[20px] shrink-0 items-center gap-[12px]">
        <div className="flex h-full min-w-0 flex-1 items-center gap-[6px] overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {tags.length === 0
            ? <span className="text-tertiary text-[12px]">-</span>
            : tags.map(tag => <Tag key={tag} tone="neutral" className="shrink-0">{tag}</Tag>)}
        </div>
        {teamName === ''
          ? null
          : (
              <span className="flex min-w-0 max-w-[48%] shrink-0 items-center gap-[4px] text-tertiary text-[12px] leading-[16px]">
                <Icon as={Persons} size={14} className="shrink-0" aria-hidden="true" />
                <span className="sr-only">{t('skill.team')}</span>
                <span className="min-w-0 truncate" title={teamName}>{teamName}</span>
              </span>
            )}
      </div>
    </Card>
  )
}
