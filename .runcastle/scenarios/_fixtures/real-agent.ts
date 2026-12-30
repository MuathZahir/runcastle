/**
 * A project's orchestrator chat, or an epic's, whose agent has answered and stopped, for the
 * scenarios about starting it again (the-agent-is-ready-when-you-send).
 *
 * An agent only starts again when its conversation really exists, so this runs
 * a real one: one short turn on Haiku, on the login the drive's own agents use.
 * The chat takes the turn through the same `thread.send` as the message box,
 * from the scenario's process, and the agent is stopped before this returns.
 */
import type { SessionRow } from '../../../packages/core/src/schemas.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { newProjectThread, orchestratorThread } from '../../../packages/server/src/launcher/launcher.ts'
import { epicMain } from '../../../packages/server/src/services/epic-branch.ts'
import { ensureNewChatWorktree } from '../../../packages/server/src/services/git.ts'
import { readThreadEvents } from '../../../packages/server/src/threads/log.ts'
import { agentHost } from '../../../packages/server/src/threads/types.ts'
import { appRouter } from '../../../packages/server/src/trpc/router.ts'
import { registeredProject } from './drive-seed.ts'

const TURN_LIMIT_MS = 60_000

/** Whose chat it is: the project's one orchestrator (said to again on a later run), or a new chat the caller names as an epic. */
type Whose = 'orchestrator' | 'epic'

/** Ask a chat of project `name` for `reply`, wait for the turn's end, stop its agent. */
export function answeredAndStopped(ctx: AppCtx, name: string, reply: string, whose: Whose = 'orchestrator'): Promise<{ chat: SessionRow; page: string }> {
  return askedAndStopped(ctx, name, `Reply with only: "${reply}" Use no tools.`, whose)
}

/** Say `text` in a chat of project `name`, wait for the turn's end, stop its agent. */
export async function askedAndStopped(ctx: AppCtx, name: string, text: string, whose: Whose = 'orchestrator'): Promise<{ chat: SessionRow; page: string }> {
  const project = registeredProject(ctx, name)
  const chat =
    whose === 'orchestrator'
      ? await orchestratorThread(ctx, project)
      : newProjectThread(ctx, project, await ensureNewChatWorktree(project, await epicMain(ctx, project)))
  // Only what this run adds: the orchestrator's chat may hold an earlier run's turn.
  const before = readThreadEvents(chat.id).length
  const added = () => readThreadEvents(chat.id).slice(before)
  try {
    await appRouter.createCaller(ctx).thread.send({
      threadId: chat.id,
      text,
      model: 'claude-haiku-5-5',
    })
    const deadline = Date.now() + TURN_LIMIT_MS
    while (!added().some((e) => e.type === 'turn_ended')) {
      const failed = added().find((e) => e.type === 'error')
      if (failed?.type === 'error') throw new Error(`the agent could not answer: ${failed.message}`)
      if (Date.now() > deadline) throw new Error('the agent did not answer within a minute')
      await new Promise((r) => setTimeout(r, 100))
    }
  } finally {
    await agentHost(ctx).stopAll('idle')
  }
  return { chat, page: `/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(chat.id)}` }
}
