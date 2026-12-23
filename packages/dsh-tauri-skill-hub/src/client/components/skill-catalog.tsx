import type { ReactElement } from 'react'
import type { Translate } from '../locales/index.types'
import { Icon, Input, Magnifier, SegmentedControl, Text } from 'dsh-tauri-ui/client'
import { isEmpty, useStore } from 'dsh-tauri/client'
import { useId } from 'react'
import { openSkillDetail, selectSkillCategory } from '../service/skill'
import { store } from '../store'
import { filterSummaries } from '../store/modules/skill.utils'
import { SkillDownloadAction } from './skill-download'
import { SkillList } from './skill-list'

export function SkillCatalog({ t }: { t: Translate }): ReactElement {
  const { categories, category, common, commonLoading, error, keyword } = useStore(store.skill, { sync: true })
  const tabsId = useId()
  const options = categories.map(name => ({ value: encodeURIComponent(name), label: name }))
  const active = category === null ? undefined : encodeURIComponent(category)
  const activeTabId = active === undefined ? undefined : `${tabsId}-${active}`
  const matched = filterSummaries(common, keyword)
  const loading = commonLoading && common.length === 0
  const emptyText = !isEmpty(keyword)
    ? t('list.emptyMatch')
    : category === null
      ? t('categories.empty')
      : t('enterprise.empty')

  return (
    <div className="flex flex-col gap-[12px]">
      <p className="m-0 text-secondary text-[13px] leading-[20px]">{t('enterprise.hint')}</p>
      {active === undefined
        ? null
        : (
            <SegmentedControl
              id={tabsId}
              label={t('categories.aria')}
              value={active}
              options={options}
              variant="filter"
              onChange={next => void selectSkillCategory(decodeURIComponent(next))}
            />
          )}
      <div className="flex items-center justify-between gap-[16px]">
        <Input
          className="flex-[0_1_320px] min-w-0 max-w-[320px] max-[680px]:max-w-[200px]"
          type="search"
          icon={<Icon as={Magnifier} />}
          aria-label={t('search.aria')}
          placeholder={t('search.placeholder')}
          value={keyword}
          onChange={event => store.skill.setKeyword(event.target.value)}
        />
        {loading ? null : <Text tone="tertiary" size="xs">{t('list.count', { count: matched.length })}</Text>}
      </div>
      <div
        role={activeTabId === undefined ? undefined : 'tabpanel'}
        id={activeTabId === undefined ? undefined : `${activeTabId}-panel`}
        aria-labelledby={activeTabId}
        className="min-w-0"
      >
        {loading
          ? <Text tone="tertiary" size="sm" role="status">{t('loading')}</Text>
          : error !== '' && common.length === 0
            ? null
            : (
                <SkillList
                  t={t}
                  skills={matched}
                  emptyText={emptyText}
                  actions={skill => <SkillDownloadAction t={t} name={skill.name} latestVersion={skill.labels.latest} className="bg-hover text-primary" />}
                  onSelect={openSkillDetail}
                />
              )}
      </div>
    </div>
  )
}
