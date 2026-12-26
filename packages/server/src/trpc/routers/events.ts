import { needPings } from '@runcastle/core'
import * as z from 'zod'
import { listAfter, listByProject, needsYouAfter } from '../../services/events'
import { chatNameOf } from '../../threads/chat-name'
import { publicProcedure, router } from '../context'

export const eventsRouter = router({
  // The UI polls this at 1.5s using the last-seen event id as `afterId`.
  list: publicProcedure
    .input(z.object({ featureId: z.string(), afterId: z.number().optional() }))
    .query(({ ctx, input }) => listAfter(ctx, input.featureId, input.afterId)),

  // Cross-project stream (issue #44): feature events AND project-level ones
  // (open/close/rename). Same cursor semantics as `list`.
  listByProject: publicProcedure
    .input(z.object({ projectId: z.string(), afterId: z.number().optional() }))
    .query(({ ctx, input }) => listByProject(ctx, input.projectId, input.afterId)),

  // Every project's `feature.needs_you` events, each with its feature, or the name
  // of the epic's chat when it has none: what the desktop pings poll. Same cursor semantics as `list`, except that a first
  // read (no cursor) returns only the newest event, to seed the cursor.
  needsYou: publicProcedure
    .input(z.object({ afterId: z.number().optional() }))
    .query(({ ctx, input }) => 
      needsYouAfter(ctx, input.afterId).map((need) => ({
        ...need,
        chatName: !need.feature && needPings(need.event.data) ? chatNameOf(ctx, need.event.data.threadId) : null,
      })),
    ),
})
