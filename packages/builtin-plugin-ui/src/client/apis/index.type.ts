export type PostApiTauriUiPathOpenResponse = { ok: true } | { ok: false, error: 'invalid-path' | 'not-a-directory' }
export type PostApiTauriUiSessionResumeResponse = { ok?: undefined | false | true, error?: undefined | string }
export type GetApiTauriUiUngroupedResponse = { cwd?: undefined | string, error?: undefined | string }

export interface PostApiTauriUiPathOpenBody {
  path?: undefined | string
}

export interface PostApiTauriUiSessionResumeBody {
  sessionId?: undefined | string
}
