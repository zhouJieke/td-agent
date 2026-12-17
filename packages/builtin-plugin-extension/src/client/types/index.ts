import type { GetApiTauriExtensionMcpResponse, GetApiTauriExtensionRootsResponse, GetApiTauriExtensionSkillsResponse } from '../apis/index.type'

export type SkillRowView = Extract<GetApiTauriExtensionSkillsResponse, { skills: unknown }>['skills'][number]
export type McpRow = Extract<GetApiTauriExtensionMcpResponse, { servers: unknown }>['servers'][number]
export type RootRowView = GetApiTauriExtensionRootsResponse['roots'][number]
