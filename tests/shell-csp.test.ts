import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

interface Capability {
  identifier: string
  local?: boolean
  remote?: { urls: string[] }
  windows?: string[]
  webviews?: string[]
}

const capability = JSON.parse(
  readFileSync(new URL('../apps/desktop/src-tauri/capabilities/hosted-shell.json', import.meta.url), 'utf8'),
) as Capability

const dshHost = /DSH_HOST: &str = "([^"]+)"/.exec(
  readFileSync(new URL('../apps/desktop/src-tauri/src/config/constants.rs', import.meta.url), 'utf8'),
)?.[1]

describe('shell loopback data plane', () => {
  it('reads the loopback service host from the Rust constants', () => {
    expect(dshHost).toBe('127.0.0.1')
  })

  it('lets the shell document load and talk to the local dsh instance', () => {
    expect(capability.local).toBe(false)
    expect(capability.remote?.urls).toContain(`http://${dshHost}:*/*`)
    expect(capability.remote?.urls).toContain('http://localhost:*/*')
    expect(capability.webviews).toContain('main')
  })
})
