// @vitest-environment jsdom
import type { SkillSummary } from '../types'
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react'
import { createElement, Fragment } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getSkill, getSkills } from '../apis'
import { locale } from '../locales'
import { closeSkillDetail, openSkillDetail } from '../service/skill'
import { SkillCard } from './skill-card'
import { SkillDetailModal } from './skill-detail-modal'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', async importOriginal => ({
  ...await importOriginal<typeof import('@deepseek-ai/dsh-client-ui-primitives')>(),
  Tag: (await import('@deepseek-ai/dsh-client-ui-primitives/src/client/Tag.tsx')).Tag,
  Modal: (await import('@deepseek-ai/dsh-client-ui-primitives/src/client/Modal.tsx')).Modal,
}))

vi.mock('../apis', async importOriginal => ({
  ...await importOriginal<typeof import('../apis')>(),
  getSkill: vi.fn(),
  getSkills: vi.fn(),
}))

function summary(logoUrl?: string | null): SkillSummary {
  return {
    namespaceId: 'company',
    name: 'alpha',
    description: 'alpha description',
    logoUrl,
    updateTime: null,
    owner: null,
    enable: true,
    bizTags: null,
    from: null,
    scope: null,
    labels: {},
    editingVersion: null,
    reviewingVersion: null,
    onlineCnt: null,
    downloadCount: null,
  }
}

function card(skill: SkillSummary) {
  return createElement(SkillCard, { t: locale.text, skill })
}

afterEach(() => {
  cleanup()
  closeSkillDetail()
  vi.unstubAllGlobals()
})

describe('技能卡片图标', () => {
  it('使用后端返回的 logoUrl', () => {
    const view = render(card(summary('https://cdn.example.test/alpha.png')))

    expect(view.getByAltText('').getAttribute('src')).toBe('https://cdn.example.test/alpha.png')
  })

  it.each([undefined, null, '  '])('logoUrl 为 %s 时显示默认图标', (logoUrl) => {
    const view = render(card(summary(logoUrl)))

    expect(view.queryByAltText('')).toBeNull()
    expect(view.container.querySelector('svg')).not.toBeNull()
  })

  it('图片加载失败后显示默认图标，更新地址后尝试加载新图标', () => {
    const view = render(card(summary('https://cdn.example.test/broken.png')))

    fireEvent.error(view.getByAltText(''))
    expect(view.queryByAltText('')).toBeNull()
    expect(view.container.querySelector('svg')).not.toBeNull()

    view.rerender(card(summary('https://cdn.example.test/updated.png')))
    expect(view.getByAltText('').getAttribute('src')).toBe('https://cdn.example.test/updated.png')
  })

  it('点击打开详情时沿用卡片图标，本地没有正文时仍显示该图标', async () => {
    vi.stubGlobal('React', { createElement, Fragment })
    const request = Promise.withResolvers<{ error: string }>()
    vi.mocked(getSkill).mockReturnValueOnce(request.promise)
    vi.mocked(getSkills).mockResolvedValueOnce({ skills: [] })
    const logoUrl = 'https://cdn.example.test/skill.png'
    const listCard = createElement(SkillCard, { t: locale.text, skill: summary(logoUrl), onSelect: openSkillDetail })
    const modal = createElement(SkillDetailModal, { t: locale.text })
    const view = render(createElement(Fragment, null, listCard, modal))
    expect(view.getByAltText('').getAttribute('src')).toBe(logoUrl)

    fireEvent.click(view.getByText('alpha'))
    const detail = within(await view.findByRole('dialog'))
    expect(detail.getByAltText('').getAttribute('src')).toBe(logoUrl)

    await act(async () => request.resolve({ error: 'skill not found' }))

    expect(detail.getByText(locale.text('skill.detailNoLocal'))).not.toBeNull()
    expect(detail.getByAltText('').getAttribute('src')).toBe(logoUrl)
  })

  it('点击详情遮罩关闭弹窗', async () => {
    vi.stubGlobal('React', { createElement, Fragment })
    vi.mocked(getSkill).mockResolvedValueOnce({ error: 'skill not found' })
    vi.mocked(getSkills).mockResolvedValueOnce({ skills: [] })
    const view = render(createElement(SkillDetailModal, { t: locale.text }))
    await act(async () => openSkillDetail(summary()))

    const dialog = await view.findByRole('dialog')
    const mask = dialog.previousElementSibling!
    expect(mask.getAttribute('aria-hidden')).toBe('true')
    fireEvent.click(mask)

    await waitFor(() => expect(view.queryByRole('dialog')).toBeNull())
  })
})

describe('技能卡片所属团队', () => {
  it('显示后端返回的团队名称', () => {
    const view = render(card({ ...summary(), teamName: ' 研发平台组 ' }))

    expect(view.getByText('研发平台组').getAttribute('title')).toBe('研发平台组')
    expect(view.getByText(locale.text('skill.team'))).not.toBeNull()
  })

  it('有标签时展示标签和团队，无标签时用短横线占位', () => {
    vi.stubGlobal('React', { createElement })
    const skill = { ...summary(), teamName: '研发平台组' }
    const view = render(card({ ...skill, bizTags: '["研发","平台"]' }))

    expect(view.getByText('研发')).not.toBeNull()
    expect(view.getByText('平台')).not.toBeNull()
    expect(view.getByText('研发平台组')).not.toBeNull()
    expect(view.queryByText('-')).toBeNull()

    view.rerender(card(skill))
    expect(view.getByText('-')).not.toBeNull()
    expect(view.getByText('研发平台组')).not.toBeNull()
  })

  it.each([undefined, null, '  '])('teamName 为 %s 时隐藏团队信息', (teamName) => {
    const view = render(card({ ...summary(), teamName }))

    expect(view.queryByText(locale.text('skill.team'))).toBeNull()
  })
})
