import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseBlockedRefusal } from '../apps/desktop/src/store/modules/plugins'

afterEach(() => vi.restoreAllMocks())

describe('blocked-refusal parsing', () => {
  it('reads a held upgrade as an authorizable target version', () => {
    const refusal = parseBlockedRefusal(`PLUGIN_UPDATE_NO_CHANGE: ${JSON.stringify({ name: 'dshmarket', version: '1.66.2', latest: '1.66.5', retryable: true })}`)

    expect(refusal).toEqual({
      kind: 'update-hold',
      versions: [{ name: 'dshmarket', version: '1.66.5' }],
      retryable: true,
      retryableNames: ['dshmarket'],
      heldNames: [],
    })
  })

  it('keeps a pinned-or-unknown hold without an authorizable version', () => {
    const punished = parseBlockedRefusal(`PLUGIN_UPDATE_NO_CHANGE: ${JSON.stringify({ name: 'dshmarket', version: '1.66.2', latest: '1.66.5', retryable: false })}`)
    expect(punished).toEqual({
      kind: 'update-hold',
      versions: [{ name: 'dshmarket', version: '1.66.5' }],
      retryable: false,
      retryableNames: [],
      heldNames: [],
    })

    const unknown = parseBlockedRefusal(`PLUGIN_UPDATE_NO_CHANGE: ${JSON.stringify({ name: 'dshmarket', version: '1.66.2', latest: null, retryable: false })}`)
    expect(unknown).toEqual({
      kind: 'update-hold',
      versions: [],
      retryable: false,
      retryableNames: [],
      heldNames: ['dshmarket'],
    })
  })

  it('degrades a malformed hold payload to a plain failure', () => {
    expect(parseBlockedRefusal('PLUGIN_UPDATE_NO_CHANGE: not-json')).toBeNull()
    expect(parseBlockedRefusal(`PLUGIN_UPDATE_NO_CHANGE: ${JSON.stringify({ version: '1.66.2' })}`)).toBeNull()
  })
})
