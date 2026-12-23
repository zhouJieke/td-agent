import type { EmployeeDeptVO, EmployeeProfile, SkillPage, UploadedSkill, UserSkillDetails } from '../types'
import { invoke } from 'dsh-tauri/client'
import { PAGE_SIZE, SKILL_API_BASE } from '../constants'

/**
 * service/remote.ts — 传输层：技能数据统一经 Rust 鉴权命令转发
 * `SKILL_API_BASE`（/api）的 `/employee-skills/**`。
 *
 * 鉴权：业务请求统一走 `desktop_auth_request`，由 Rust 侧自动携带 Bearer 并处理续期；
 * 未登录或会话失效时命令会抛错，错误交由上层展示。
 *
 * 业务信封固定为 `{ code, msg, data }`：`code === 0` 才读 `data`，
 * 否则把 `msg` 抛成 Error 交给上层展示。参数错误不返回 400，
 * 而是 HTTP 200 + `code=1` + 具体 `msg`。
 */

interface Envelope<T> {
  code: number
  msg: string | null
  data: T | null
}

interface SkillPageQuery {
  pageNo: number
  pageSize: number
  category?: string
}

let authApiBasePromise: Promise<string> | null = null

function authApiBase(): Promise<string> {
  if (authApiBasePromise === null) {
    authApiBasePromise = invoke<string>('desktop_auth_api_base')
      .then(base => base.replace(/\/+$/, ''))
      .catch(() => '')
  }
  return authApiBasePromise
}

function unwrapEnvelope<T>(envelope: Envelope<T>): T {
  if (envelope.code !== 0)
    throw new Error(envelope.msg ?? 'SKILL_REQUEST_FAILED')
  return envelope.data as T
}

async function call<T>(method: 'get' | 'post', path: string, body?: unknown): Promise<T> {
  const url = `${SKILL_API_BASE}${path}`
  const base = await authApiBase()
  const absoluteUrl = base.length > 0 ? `${base}${url}` : url
  console.warn(`[skill-hub] request ${method.toUpperCase()} ${absoluteUrl}`)
  let envelope: Envelope<T>
  try {
    envelope = await invoke<Envelope<T>>('desktop_auth_request', {
      method: method.toUpperCase(),
      path: url,
      body: body ?? null,
    })
  }
  catch (error) {
    console.warn(`[skill-hub] response ${method.toUpperCase()} ${absoluteUrl} failed`, error)
    throw error
  }
  console.warn(`[skill-hub] response ${method.toUpperCase()} ${absoluteUrl}`, envelope)
  return unwrapEnvelope(envelope)
}

async function upload<T>(file: File): Promise<T> {
  const path = `${SKILL_API_BASE}/employee-skills/upload`
  const base = await authApiBase()
  const absoluteUrl = base.length > 0 ? `${base}${path}` : path
  const body = Array.from(new Uint8Array(await file.arrayBuffer()))
  console.warn(`[skill-hub] request POST ${absoluteUrl}`)
  let envelope: Envelope<T>
  try {
    envelope = await invoke<Envelope<T>>('desktop_auth_upload', {
      path,
      fileName: file.name,
      contentType: file.type,
      body,
    })
  }
  catch (error) {
    console.warn(`[skill-hub] response POST ${absoluteUrl} failed`, error)
    const message = String(error)
    if (message === 'DESKTOP_AUTH_SESSION_MISSING')
      throw new Error('登录状态已失效，请重新登录')
    if (message === 'DESKTOP_AUTH_HTTP_404')
      throw new Error('上传接口不存在：POST /api/employee-skills/upload')
    throw error
  }
  console.warn(`[skill-hub] response POST ${absoluteUrl}`, envelope)
  return unwrapEnvelope(envelope)
}

function pageQuery({ pageNo, pageSize, category }: SkillPageQuery): string {
  const paging = `?pageNo=${pageNo}&pageSize=${pageSize}`
  return category === undefined ? paging : `${paging}&category=${encodeURIComponent(category)}`
}

async function fetchAllPages(path: '/employee-skills' | '/employee-skills/common', category?: string): Promise<SkillPage> {
  const query = { pageSize: PAGE_SIZE, category }
  const first = await call<SkillPage>('get', `${path}${pageQuery({ ...query, pageNo: 1 })}`)
  const last = Math.max(1, first.pagesAvailable)
  if (last === 1)
    return first
  const rest = await Promise.all(
    Array.from({ length: last - 1 }, (_, index) => call<SkillPage>('get', `${path}${pageQuery({ ...query, pageNo: index + 2 })}`)),
  )
  return {
    ...first,
    pageNumber: 1,
    pagesAvailable: last,
    items: [first.items, ...rest.map(item => item.items)].flat(),
  }
}

/** 接口 3：企业公用技能列表（分页拉全量）。 */
export function fetchCommonSkills(category: string): Promise<SkillPage> {
  return fetchAllPages('/employee-skills/common', category)
}

export async function fetchSkillCategories(): Promise<readonly string[]> {
  const categories = await call<unknown>('get', '/employee-skills/categories')
  if (!Array.isArray(categories) || categories.some(category => typeof category !== 'string' || category.trim() === ''))
    throw new Error('SKILL_CATEGORIES_INVALID')
  return [...new Set<string>(categories)]
}

/** 接口 2：全量技能列表（分页拉全量），作为管理页的配置候选。 */
export function fetchCatalogSkills(): Promise<SkillPage> {
  return fetchAllPages('/employee-skills')
}

/** 接口 1：按工号查该人员已配置的技能详情。 */
export function fetchUserSkills(userId: string): Promise<UserSkillDetails> {
  return call<UserSkillDetails>('get', `/employee-skills/user/${encodeURIComponent(userId)}`)
}

/** 接口 4：按工号查员工姓名与部门。 */
export function fetchUserProfile(userId: string): Promise<EmployeeProfile> {
  return call<EmployeeProfile>('get', `/employee-skills/user/${encodeURIComponent(userId)}/profile`)
}

/** 接口 5：整份覆盖某工号的技能名单。 */
export function saveUserSkills(userId: string, skillNames: readonly string[]): Promise<boolean> {
  return call<boolean>('post', `/employee-skills/user/${encodeURIComponent(userId)}`, { skillNames })
}

/** 接口 6：全量员工姓名与部门（一次返回，不分页；只取在职员工）。 */
export function fetchEmployees(): Promise<EmployeeDeptVO[]> {
  return call<EmployeeDeptVO[]>('get', '/employee-skills/employees')
}

/** 接口 7：上传本地技能 ZIP。 */
export function uploadSkillZip(file: File): Promise<UploadedSkill> {
  return upload<UploadedSkill>(file)
}
