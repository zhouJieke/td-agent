import type { ChildProcess, SpawnOptions } from 'node:child_process'
import process from 'node:process'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const spawn = vi.fn((_file: string, _args: readonly string[], _options: SpawnOptions) => ({ pid: 4242, unref: vi.fn() }) as unknown as ChildProcess)

vi.mock('node:child_process', () => ({ spawn: (file: string, args: readonly string[], options: SpawnOptions) => spawn(file, args, options) }))
vi.mock('node:fs', () => ({ openSync: () => 7 }))
vi.mock('node:os', async importOriginal => ({ ...(await importOriginal<typeof import('node:os')>()), tmpdir: () => '/tmp' }))

const { restart } = await import('./restart')

const asarEntry = '/home/u/.local/share/dsh-tauri/dependencies/dsh/deepseek-harness-pkg-linux-x64.asar/node_modules/@deepseek-ai/dsh/lib/bin.js'

const cliEntry = '/usr/local/lib/node_modules/@deepseek-ai/dsh/lib/bin.js'

const originalArgv = process.argv

beforeEach(() => {
  vi.useFakeTimers()
  spawn.mockClear()
})

afterEach(() => {
  process.argv = originalArgv
  delete process.env.DSH_DESKTOP
  delete process.env.DSH_TAURI_EMBEDDED
  vi.useRealTimers()
})

describe('restart.start', () => {
  it('spawns the replacement from the inherited cwd when the entry lives inside an asar archive', () => {
    process.argv = ['node', asarEntry, '--port', '3080']
    const outcome = restart.start()
    expect(outcome.pid).toBe(process.pid)
    expect(outcome.replacementPid).toBe(4242)
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn.mock.calls[0]![2]).toMatchObject({ cwd: undefined, shell: false })
    expect(outcome.logOut).toMatch(/^\/tmp\/dsh-tauri-extension-restart-.*\.out\.log$/)
  })

  it('spawns the replacement next to a plain cli entry', () => {
    process.argv = ['node', cliEntry, '--port', '3080']
    restart.start()
    expect(spawn.mock.calls[0]![2]).toMatchObject({ cwd: '/usr/local/lib/node_modules/@deepseek-ai/dsh/lib' })
  })

  it('restarts the host itself even when the desktop marker env is present', () => {
    process.env.DSH_DESKTOP = '1'
    process.argv = ['node', asarEntry]
    expect(restart.start().replacementPid).toBe(4242)
    expect(spawn).toHaveBeenCalledTimes(1)
  })

  it('restarts the host itself even when the embedded tauri marker env is present', () => {
    process.env.DSH_TAURI_EMBEDDED = '1'
    process.argv = ['node', cliEntry]
    expect(restart.start().replacementPid).toBe(4242)
    expect(spawn).toHaveBeenCalledTimes(1)
  })
})
