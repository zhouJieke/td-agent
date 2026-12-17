// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SKILL_CREATOR_DRAFT } from '../constants'
import { store } from '../store'
import { SkillCreatorPrefill } from './skill-creator-prefill'

vi.mock('dsh-tauri/client', async () => {
  const valtio = await import('../../../../builtin-plugin-tauri/src/client/modules/valtio-define.ts')
  const lodash = await import('../../../../builtin-plugin-tauri/src/client/modules/lodash-es.ts')
  return {
    defineStore: valtio.defineStore,
    useStore: valtio.useStore,
    remove: lodash.remove,
    uniq: lodash.uniq,
  }
})

async function mutate(fn: () => void): Promise<void> {
  await act(async () => {
    fn()
  })
}

afterEach(() => {
  cleanup()
  store.prefill.clear()
})

describe('skill creator prefill', () => {
  it('挂载时已登记：立即注入草稿并注销登记', () => {
    const setDraft = vi.fn()
    store.prefill.add('s1')

    render(<SkillCreatorPrefill sessionId="s1" inputActions={{ setDraft }} />)

    expect(setDraft).toHaveBeenCalledWith(SKILL_CREATOR_DRAFT)
    expect(store.prefill.pendingSessionIds).toEqual([])
  })

  it('登记晚到（组件不重挂载）：订阅到变更后仍注入', async () => {
    const setDraft = vi.fn()
    render(<SkillCreatorPrefill sessionId="s1" inputActions={{ setDraft }} />)
    expect(setDraft).not.toHaveBeenCalled()

    await mutate(() => {
      store.prefill.add('s1')
    })

    expect(setDraft).toHaveBeenCalledWith(SKILL_CREATOR_DRAFT)
    expect(store.prefill.pendingSessionIds).toEqual([])
  })

  it('只消费本会话的登记', async () => {
    const setDraft = vi.fn()
    render(<SkillCreatorPrefill sessionId="s1" inputActions={{ setDraft }} />)

    await mutate(() => {
      store.prefill.add('s2')
    })

    expect(setDraft).not.toHaveBeenCalled()
    expect(store.prefill.pendingSessionIds).toEqual(['s2'])
  })
})
