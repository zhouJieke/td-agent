import { invoke } from 'dsh-tauri/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fetchCommonSkills, fetchSkillCategories } from './remote'

vi.mock('dsh-tauri/client', () => ({ invoke: vi.fn() }))

beforeEach(() => {
  vi.mocked(invoke).mockReset()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => vi.restoreAllMocks())

describe('技能分类接口', () => {
  it('无参读取分类，保留后端顺序和名称', async () => {
    vi.mocked(invoke).mockImplementation(async command => command === 'desktop_auth_api_base'
      ? 'https://skills.example.test'
      : { code: 0, data: ['办公协同', '全部', '研发提效'] })

    await expect(fetchSkillCategories()).resolves.toEqual(['办公协同', '全部', '研发提效'])
    expect(invoke).toHaveBeenCalledWith('desktop_auth_request', {
      method: 'GET',
      path: '/api/employee-skills/categories',
      body: null,
    })
    expect(console.warn).toHaveBeenCalledWith(
      '[skill-hub] response GET https://skills.example.test/api/employee-skills/categories',
      { code: 0, data: ['办公协同', '全部', '研发提效'] },
    )
  })

  it.each([
    ['全部', '%E5%85%A8%E9%83%A8'],
    ['研发 & 数据', '%E7%A0%94%E5%8F%91%20%26%20%E6%95%B0%E6%8D%AE'],
  ])('分页列表的每一页都带上分类 %s', async (category, encoded) => {
    vi.mocked(invoke).mockImplementation(async command => command === 'desktop_auth_api_base'
      ? 'https://skills.example.test'
      : { code: 0, data: { totalCount: 0, pagesAvailable: 2, items: [] } })

    await fetchCommonSkills(category)

    const requests = vi.mocked(invoke).mock.calls.filter(([command]) => command === 'desktop_auth_request')
    expect(requests).toEqual([1, 2].map(page => ['desktop_auth_request', {
      method: 'GET',
      path: `/api/employee-skills/common?pageNo=${page}&pageSize=200&category=${encoded}`,
      body: null,
    }]))
  })
})
