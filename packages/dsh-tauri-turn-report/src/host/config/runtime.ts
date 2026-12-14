import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'

interface SummaryText {
  value: string
  truncated: boolean
}

interface PendingTurn {
  turn: number
  question: SummaryText
  claimedQuestion: SummaryText
  answer: SummaryText
  tools: { seq: SessionEvent['seq'], step: number, name: string, isError: boolean | null }[]
  toolsTruncated: boolean
}

export const turnReportRuntime = { pending: new WeakMap<Session, PendingTurn>() }

export function resetTurnReports(): void {
  turnReportRuntime.pending = new WeakMap()
}
