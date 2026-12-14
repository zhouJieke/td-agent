import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-agent'
import { resetTurnReports } from './config/runtime'
import { turnReport } from './service/turn-report'

export function apply(ctx: Context): void {
  if (!turnReport.enabled())
    return

  ctx.on('session/event', turnReport.observe)
  ctx.on('agent/inbox/claimed', ({ agent, message, turn }) => turnReport.captureClaimedQuestion(agent.session, turn, message))
  ctx.effect(() => resetTurnReports, 'dsh-tauri-turn-report: turn summaries')
}
