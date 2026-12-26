/**
 * An orchestrator chat whose agent has answered once and stopped, for the
 * scenarios about starting it again (the-agent-is-ready-when-you-send).
 *
 * An agent only starts again when its conversation really exists, so this runs
 * a real one: one short turn on Haiku, on the login the drive's own agents use.
 * The chat takes the turn through the same `thread.send` as the message box,
 * from the scenario's process, and the agent is stopped before this returns.
 */
import type { SessionRow } from '../../../packages/core/src/schemas.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { createProjectThread } from '../../../packages/server/src/launcher/launcher.ts'
import { readThreadEvents } from '../../../packages/server/src/threads/log.ts'
import { agentHost } from '../../../packages/server/src/threads/types.ts'
import { appRouter } from '../../../packages/server/src/trpc/router.ts'
import { registeredProject } from './drive-seed.ts'

const TURN_LIMIT_MS = 60_000

/** Ask a new chat of project `name` for `reply`, wait for the turn's end, stop its agent. */
export function answeredAndStopped(ctx: AppCtx, name: string, reply: string): Promise<{ chat: SessionRow; page: string }> {
  return askedAndStopped(ctx, name, `Reply with only: "${reply}" Use no tools.`)
}

/** Say `text` in a new chat of project `name`, wait for the turn's end, stop its agent. */
export async function askedAndStopped(ctx: AppCtx, name: string, text: string): Promise<{ chat: SessionRow; page: string }> {
  const project = registeredProject(ctx, name)
  const chat = await createProjectThread(ctx, project)
  try {
    await appRouter.createCaller(ctx).thread.send({
      threadId: chat.id,
      text,
      model: 'claude-haiku-5-5',
    })
    const deadline = Date.now() + TURN_LIMIT_MS
    while (!readThreadEvents(chat.id).some((e) => e.type === 'turn_ended')) {
      const failed = readThreadEvents(chat.id).find((e) => e.type === 'error')
      if (failed?.type === 'error') throw new Error(`the agent could not answer: ${failed.message}`)
      if (Date.now() > deadline) throw new Error('the agent did not answer within a minute')
      await new Promise((r) => setTimeout(r, 100))
    }
  } finally {
    await agentHost(ctx).stopAll('idle')
  }
  return { chat, page: `/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(chat.id)}` }
}
