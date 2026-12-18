import type { Agent } from '@deepseek-ai/dsh-agent'
import type { HostContext } from 'dsh-tauri'

export function disableWebTools(ctx: HostContext): void {
  const restrict = (agent: Agent): void => {
    ctx.effect(
      () => agent.ctx.tools.restrict({ deny: ['web_search', 'web_fetch'] }),
      'dsh-tauri-extension: disable web tools',
    )
  }
  ctx.on('agent/created', ({ agent }): undefined => {
    restrict(agent)
  })
  for (const agent of ctx.agents.list())
    restrict(agent)
}
