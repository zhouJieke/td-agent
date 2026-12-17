export interface SettingsUiState {
  open: boolean
  activeId: string | undefined
  query: string
  railWidth: number | undefined
  // 设置页打开后会话区会塌缩到 640px，该值只能在打开前从输入坞上取。
  chatContentWidth: string | undefined
  launcherShortcut: { keys: readonly string[], aria?: string } | undefined
}

export type SettingsUiKey = 'back' | 'search' | 'settings' | 'noResults'
