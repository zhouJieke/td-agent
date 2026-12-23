// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { locale } from '../locales'
import { fetchCommonSkills, fetchSkillCategories } from '../service/remote'
import { fetchSkillTab } from '../service/skill'
import { store } from '../store'
import { SkillCatalog } from './skill-catalog'

vi.mock('../service/remote', () => ({ fetchCommonSkills: vi.fn(), fetchSkillCategories: vi.fn() }))

vi.mock('dsh-tauri-ui/client', async importOriginal => ({
  ...await importOriginal<typeof import('dsh-tauri-ui/client')>(),
  Input: () => null,
}))

afterEach(() => {
  cleanup()
  store.skill.setEmployee(null)
  store.skill.resetLoadedTabs()
  vi.resetAllMocks()
})

it('按接口顺序显示分类，点击标签后按该名称请求列表', async () => {
  store.skill.setEmployee({ employeeNumber: 'E10001', employeeName: '测试员工' })
  store.skill.setTab('enterprise')
  vi.mocked(fetchSkillCategories).mockResolvedValue(['全部', '研发提效', '办公协同'])
  vi.mocked(fetchCommonSkills).mockResolvedValue({ totalCount: 0, pageNumber: 1, pagesAvailable: 1, items: [] })
  await fetchSkillTab('E10001', 'enterprise')

  const view = render(createElement(SkillCatalog, { t: locale.text }))
  const tabs = within(view.getByRole('tablist', { name: locale.text('categories.aria') }))
  expect(tabs.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['全部', '研发提效', '办公协同'])
  expect(tabs.getByRole('tab', { selected: true }).textContent).toBe('全部')

  await act(async () => {
    fireEvent.click(tabs.getByRole('tab', { name: '办公协同' }))
  })

  expect(fetchCommonSkills).toHaveBeenNthCalledWith(2, '办公协同')
  expect(tabs.getByRole('tab', { selected: true }).textContent).toBe('办公协同')
  expect(view.getByRole('tabpanel', { name: '办公协同' })).not.toBeNull()
})
