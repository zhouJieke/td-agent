import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

interface Capability {
  identifier: string
  local?: boolean
  remote?: { urls: string[] }
  windows?: string[]
  webviews?: string[]
  permissions: Array<string | { identifier: string }>
}

const capabilitiesDirectory = new URL('../apps/desktop/src-tauri/capabilities/', import.meta.url)
const capabilities = readdirSync(capabilitiesDirectory)
  .filter(name => name.endsWith('.json'))
  .map(name => JSON.parse(readFileSync(new URL(name, capabilitiesDirectory), 'utf8')) as Capability)
const closeCapabilities = capabilities.filter(capability => capability.permissions.some(permission =>
  (typeof permission === 'string' ? permission : permission.identifier) === 'core:window:allow-close',
))
const dedicatedClose = closeCapabilities.filter(capability => capability.identifier === 'window-close')

const config = JSON.parse(readFileSync(new URL('../apps/desktop/src-tauri/tauri.conf.json', import.meta.url), 'utf8')) as {
  app: { security: { capabilities?: Array<string | Capability> } }
}

describe('window close capability', () => {
  it('grants close through exactly one dedicated local capability', () => {
    expect(dedicatedClose.map(capability => capability.identifier)).toEqual(['window-close'])
    const enabled = config.app.security.capabilities
    if (enabled !== undefined)
      expect(enabled).toContain('window-close')
  })

  it('limits close to local attached shell windows without granting it to main or extra windows', () => {
    const capability = dedicatedClose[0]
    expect(capability).toMatchObject({
      local: true,
      windows: ['window-*'],
      permissions: ['core:window:allow-close'],
    })
    expect(capability).not.toHaveProperty('webviews')
    expect(capability).not.toHaveProperty('remote')
  })

  it('keeps loopback-remote close limited to the hosted-shell document itself', () => {
    for (const capability of closeCapabilities.filter(c => c.remote !== undefined)) {
      expect(capability.identifier).toBe('hosted-shell')
      expect(capability.webviews).toContain('main')
    }
  })
})
