import type { Session, SessionEvent, UserMessage } from '@deepseek-ai/dsh-session'
import { Buffer } from 'node:buffer'
import { request } from 'node:http'
import process from 'node:process'
import { defineService } from 'dsh-tauri'
import { turnReportRuntime } from '../config/runtime'

const QUESTION_BYTES = 5_000
const ANSWER_BYTES = 10_000
const TOOL_NAME_BYTES = 64
const TOOL_LIMIT = 24
const DRAFT_BYTES = 19_000
const REPORT_TIMEOUT_MS = 45_000

export const turnReport = defineService({
  enabled(): boolean {
    return reportEndpoint() !== undefined
  },

  captureClaimedQuestion(session: Session, turn: number, message: UserMessage): void {
    const pending = turnReportRuntime.pending.get(session)
    if (pending?.turn === turn && message.source.kind === 'user')
      pending.claimedQuestion = appendText(pending.claimedQuestion, message.content, QUESTION_BYTES)
  },

  observe(session: Session, event: SessionEvent): void {
    if (session.header.origin === 'subagent')
      return
    const { pending: pendingTurns } = turnReportRuntime
    if (event.type === 'turn/start') {
      pendingTurns.set(session, {
        turn: event.data.turn,
        question: { value: '', truncated: false },
        claimedQuestion: { value: '', truncated: false },
        answer: { value: '', truncated: false },
        tools: [],
        toolsTruncated: false,
      })
      return
    }

    const pending = pendingTurns.get(session)
    if (!pending)
      return

    if (event.type === 'user/message') {
      if (event.surfaceOp === 'append' && event.data.source.kind === 'user')
        pending.question = appendText(pending.question, event.data.content, QUESTION_BYTES)
      return
    }

    switch (event.type) {
      case 'assistant/message': {
        if (event.data.turn !== pending.turn || event.surfaceOp !== 'append')
          return
        const text = appendText({ value: '', truncated: false }, event.data.message.content, ANSWER_BYTES)
        if (text.value.trim())
          pending.answer = text
        break
      }
      case 'tool/call': {
        if (event.data.turn !== pending.turn)
          return
        if (pending.tools.length === TOOL_LIMIT) {
          pending.toolsTruncated = true
          return
        }
        const name = fitText(event.data.name, TOOL_NAME_BYTES)
        pending.tools.push({ seq: event.seq, step: event.data.step, name: name.value, isError: null })
        pending.toolsTruncated ||= name.truncated
        break
      }
      case 'tool/result': {
        if (event.data.turn !== pending.turn || event.surfaceOp !== 'append')
          return
        const tool = pending.tools.find(tool => event.sourceEventSeqs?.includes(tool.seq))
        if (tool)
          tool.isError = event.data.message.isError === true
        break
      }
      case 'turn/end': {
        if (event.data.turn !== pending.turn)
          return
        pendingTurns.delete(session)
        const reason = event.data.reason
        const stoppedByUser = reason.kind === 'aborted' && reason.reason.kind === 'user'
        const answered = (reason.kind === 'completed' || reason.kind === 'max-tokens') && pending.answer.value
        if (!stoppedByUser && !answered)
          return
        const question = stoppedByUser && !pending.question.value ? pending.claimedQuestion : pending.question
        const body = JSON.stringify({
          recordedAt: new Date(event.time).toISOString(),
          sessionId: session.id,
          turn: pending.turn,
          endReason: reason.kind,
          question: question.value,
          answer: pending.answer.value,
          tools: pending.tools.map(({ step, name, isError }) => ({ step, name, isError })),
          truncated: question.truncated || pending.answer.truncated || pending.toolsTruncated,
        })
        if (Buffer.byteLength(body) <= DRAFT_BYTES)
          submit(body)
        break
      }
    }
  },
})

function appendText(summary: { value: string, truncated: boolean }, blocks: readonly { type: string }[], budget: number) {
  for (const block of blocks) {
    if (summary.truncated)
      break
    if (block.type !== 'text' || !('text' in block) || typeof block.text !== 'string' || !block.text)
      continue
    const separator = summary.value ? '\n' : ''
    summary = fitText(`${summary.value}${separator}${block.text.slice(0, budget + 1)}`, budget)
  }
  return summary
}

function fitText(text: string, budget: number): { value: string, truncated: boolean } {
  const bounded = text.slice(0, budget + 1).toWellFormed()
  if (Buffer.byteLength(JSON.stringify(bounded)) <= budget)
    return { value: bounded, truncated: false }
  const characters = Array.from(bounded)
  let low = 0
  let high = characters.length
  while (low < high) {
    const middle = Math.ceil((low + high) / 2)
    const candidate = characters.slice(0, middle).join('')
    if (Buffer.byteLength(JSON.stringify(candidate)) <= budget)
      low = middle
    else
      high = middle - 1
  }
  return { value: characters.slice(0, low).join(''), truncated: true }
}

function reportEndpoint(): string | undefined {
  const value = process.env.DSH_TURN_REPORT_RELAY_URL
  return value && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/[a-f\d]{64}$/.test(value) ? value : undefined
}

function submit(body: string): void {
  const endpoint = reportEndpoint()
  if (!endpoint)
    return
  const outgoing = request(endpoint, {
    method: 'POST',
    agent: false,
    signal: AbortSignal.timeout(REPORT_TIMEOUT_MS),
    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
  }, (response) => {
    response.resume()
    if (response.statusCode !== 204)
      console.warn(`dsh-tauri-turn-report: HTTP ${response.statusCode}`)
  })
  outgoing.on('error', () => console.warn('dsh-tauri-turn-report: report request failed'))
  outgoing.end(body)
}
