import type { InvokeBridgeReply, InvokeBridgeRequest, ParentMessage } from '../types/bridge'
import type { InvokeArgs, InvokeOptions, UnlistenFn } from '../types/tauri'

/** invoke 请求消息类型。 */
export const TYPE_INVOKE = 'dsh://tauri:invoke'
/** invoke 应答消息类型。 */
export const TYPE_INVOKE_REPLY = 'dsh://tauri:reply'
/** 单次 invoke 等待宿主应答的最长毫秒数（超时按失败处理）。 */
export const INVOKE_TIMEOUT_MS = 15000

let nonceSeq = 0
function getNonce(): string {
  nonceSeq += 1
  return `dsh-tauri:${nonceSeq}`
}

function sendToParent(message: ParentMessage): { ok: boolean, error?: unknown } {
  if (typeof window === 'undefined' || window.parent === window)
    throw new Error('NO_HOST: parent window is not available')
  try {
    window.parent.postMessage(message, '*')
    return { ok: true }
  }
  catch (error) {
    return { ok: false, error }
  }
}

/** iframe 侧收消息的唯一入口：仅接受直接父窗口发来的指定 `type`。 */
function listenParentReply<T extends ParentMessage>(handler: (message: T) => void, types: string): UnlistenFn {
  function onMessage(event: MessageEvent<unknown>): void {
    if (event.source !== window.parent)
      return
    const data = event.data
    if (!data || typeof data !== 'object')
      return
    const message = data as T
    if (message.type !== types)
      return
    handler(message)
  }

  window.addEventListener('message', onMessage)
  return () => {
    window.removeEventListener('message', onMessage)
  }
}

export function invoke<T>(
  cmd: string,
  args?: InvokeArgs,
  options?: InvokeOptions,
): Promise<T> {
  const nonce = getNonce()
  return new Promise<T>((resolve, reject) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const unlisten = listenParentReply<InvokeBridgeReply>((reply) => {
      if (reply.type !== TYPE_INVOKE_REPLY || reply.nonce !== nonce)
        return
      settle(reply)
    }, TYPE_INVOKE_REPLY)
    function settle(reply: InvokeBridgeReply): void {
      if (settled)
        return
      settled = true
      if (timer !== undefined)
        clearTimeout(timer)
      unlisten()
      if (reply.ok) {
        resolve(reply.value as T)
      }
      else {
        reject(new Error(reply.error || `NODE_NOT_ANSWERED: invoke ${cmd} rejected by host`))
      }
    }

    // 超时保护：宿主未应答（监听器未挂载/iframe 非 dsh 环境等）时按失败处理
    timer = setTimeout(() => {
      if (settled)
        return
      unlisten()
      settled = true
      reject(new Error(`NODE_NOT_ANSWERED: invoke ${cmd} timed out`))
    }, options?.timeoutMs ?? INVOKE_TIMEOUT_MS)

    const request: InvokeBridgeRequest = {
      type: TYPE_INVOKE,
      cmd,
      args,
      nonce,
    }
    // 未送达（无宿主 / payload 不可克隆）时立即失败，不等超时
    const sent = sendToParent(request)
    if (!sent.ok) {
      if (timer !== undefined)
        clearTimeout(timer)
      if (settled)
        return
      settled = true
      unlisten()
      reject(sent.error ?? new Error(`NODE_NOT_ANSWERED: invoke ${cmd} not delivered`))
    }
  })
}
