import type { ClientContext } from 'dsh-tauri/client'
import {
  EXTENSION_PANEL_EFFECT,
  LOCALE_EFFECT,
  PLUGIN_ID,
  SKILL_CREATOR_PREFILL_EFFECT,
  SKILLS_TAB_EFFECT,
} from './constants'
import { locale } from './locales'
import { computerUseSectionFeature } from './register/computer-use-section'
import { extensionPanelFeature } from './register/extension-panel'
import { mcpPanelFeature } from './register/mcp-panel'
import { skillCreatorPrefillFeature } from './register/skill-creator-prefill'
import { registerSkillsTab } from './register/skills-tab'

export const name = PLUGIN_ID

export const inject = ['slots', 'layout', 'locale', 'sessions', 'workspaces']

export function apply(ctx: ClientContext): void {
  ctx.effect(locale.registerLocale, LOCALE_EFFECT)
  ctx.effect(skillCreatorPrefillFeature, SKILL_CREATOR_PREFILL_EFFECT)
  ctx.effect(extensionPanelFeature, EXTENSION_PANEL_EFFECT)
  ctx.effect(computerUseSectionFeature, `${PLUGIN_ID}: computer use settings`)
  ctx.effect(registerSkillsTab, SKILLS_TAB_EFFECT)
  ctx.effect(mcpPanelFeature, `${PLUGIN_ID}: mcp panel`)
}
