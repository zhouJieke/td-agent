import { readFileSync } from 'node:fs'
import { invoke } from '../apps/desktop/node_modules/@tauri-apps/api/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { writeClipboardText } from '../apps/desktop/src/utils/clipboard'

vi.mock('../apps/desktop/node_modules/@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}))

const CLIPBOARD_CALL_SITES = [
  '../apps/desktop/src/layout/startup/setup.tsx',
  '../apps/desktop/src/hooks/use-help-menu.tsx',
  '../apps/desktop/src/components/path-value.tsx',
  '../apps/desktop/src/ui/config/environment.tsx',
]

describe('clipboard integration', () => {
  afterEach(() => {
    vi.resetAllMocks()
  })

  it('routes every shell copy action through the native helper', () => {
    for (const path of CLIPBOARD_CALL_SITES) {
      const source = readFileSync(new URL(path, import.meta.url), 'utf8')
      expect(source).not.toContain('navigator.clipboard.writeText')
      expect(source).toContain('writeClipboardText(')
      expect(source).not.toContain('messages.logs_copy_failed')
    }
  })

  it('toasts success and failure inside the helper', () => {
    const source = readFileSync(new URL('../apps/desktop/src/utils/clipboard.ts', import.meta.url), 'utf8')
    expect(source).toContain('toast(')
    expect(source).toContain('messages.clipboard_copied')
    expect(source).toContain('messages.clipboard_failed')
  })

  it('writes the exact text through the native clipboard command', async () => {
    vi.mocked(invoke).mockResolvedValue(undefined as never)

    await expect(writeClipboardText('diagnostic logs')).resolves.toBeUndefined()

    expect(invoke).toHaveBeenCalledExactlyOnceWith('write_clipboard_text', { text: 'diagnostic logs' })
  })

  it('propagates native clipboard failures to the caller', async () => {
    const failure = new Error('clipboard unavailable')
    vi.mocked(invoke).mockRejectedValue(failure)

    await expect(writeClipboardText('diagnostic logs')).rejects.toBe(failure)
  })
})
