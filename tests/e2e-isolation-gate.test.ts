import { describe, expect, it } from 'vitest'
import { readSource } from './setup/read-source'

const BUILDER = readSource('apps/desktop/src-tauri/src/desktop/builder.rs')
const CONSTANTS = readSource('apps/desktop/src-tauri/src/config/constants.rs')
const SETTING = readSource('apps/desktop/src-tauri/src/config/setting.rs')
const SHELL = readSource('tests/e2e/setup/shell.ts')

describe('desktop E2E runs on the isolated Electron CDP lane', () => {
  it('keys the E2E guard on the port env var the harness injects', () => {
    expect(CONSTANTS).toContain('pub const E2E_PORT_ENV_VAR: &str = "TAURI_WEBDRIVER_PORT";')
    expect(SETTING).toContain('pub fn is_e2e_run() -> bool {')
    expect(SETTING).toContain('std::env::var_os(E2E_PORT_ENV_VAR).is_some_and(|v| !v.is_empty())')
  })

  it('refuses to touch app data without an absolute scratch home', () => {
    expect(SETTING).toContain('resolve_e2e_app_data_dir(is_e2e_run(), std::env::var_os("DSH_E2E_HOME").as_deref())')
    expect(SETTING).toContain('STARTUP_E2E_HOME_INVALID: DSH_E2E_HOME must be a non-empty absolute path')
  })

  it('drives the product through CDP with harness-owned isolation env', () => {
    expect(SHELL).toContain('DSH_E2E_HOME: home')
    expect(SHELL).toContain('TAURI_WEBDRIVER_PORT')
    expect(SHELL).toContain('--remote-debugging-port=${port}')
    expect(SHELL).toContain('connectOverCDP')
  })

  it('keeps the retired WebDriver plugin lane out of the tree', () => {
    expect(BUILDER).toContain('pub fn builder() -> tauri::Builder<ElectronRuntime> {')
    for (const source of [BUILDER, CONSTANTS, SETTING, SHELL]) {
      expect(source).not.toContain('tauri_plugin_wdio_webdriver')
    }
  })
})
