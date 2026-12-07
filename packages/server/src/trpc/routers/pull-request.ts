import type { PullRequestProposal, PullRequestView } from '@runcastle/core'
import * as z from 'zod'
import { check, type CheckResult, open, propose, type PullRequestSupport, support, update } from '../../services/pull-request'
import { requireProjectById } from '../../services/repo'
import { publicProcedure, router } from '../context'

/**
 * Pull requests opened in place of a local merge
 * (docs/features/open-a-pull-request-instead-of-merging). These mutations are
 * the only way a request is opened, updated or pushed: each is the human's own
 * click, and no agent tool calls the service behind them. The open request
 * itself is read with the work it carries: `feature.get` (`pullRequest`) and
 * the thread list (`pullRequest` on an epic's entry).
 */

const target = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('feature'), featureId: z.string() }),
  z.object({ kind: z.literal('epic'), threadId: z.string(), completes: z.boolean() }),
])

export const pullRequestRouter = router({
  /** Whether the option is offered for the project: a GitHub origin, `gh` installed and signed in. */
  support: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .query(({ ctx, input }): Promise<PullRequestSupport> => support(requireProjectById(ctx, input.projectId))),

  /** What the dialog shows before anything is pushed. A mutation: it asks the remote, and must not be cached or refetched. */
  propose: publicProcedure.input(z.object({ target })).mutation(({ ctx, input }): Promise<PullRequestProposal> => propose(ctx, input.target)),

  /** Push and open the request, with the text as the human left it. */
  open: publicProcedure
    .input(
      z.object({
        target,
        title: z.string().min(1).max(256),
        body: z.string().max(60_000),
        media: z.boolean(),
        credit: z.boolean(),
        /** The folder `propose` named; the description's picture links point into it. */
        mediaFolder: z.string().max(121).optional(),
      }),
    )
    .mutation(({ ctx, input }): Promise<PullRequestView> => {
      const { target: t, ...rest } = input
      return open(ctx, t, rest)
    }),

  /** "Update pull request": push the branch's newer commits, once. */
  update: publicProcedure.input(z.object({ id: z.string() })).mutation(({ ctx, input }): Promise<PullRequestView> => update(ctx, input.id)),

  /** "Check now": ask GitHub about the project's open requests, and finish the merged ones. */
  check: publicProcedure.input(z.object({ projectId: z.string() })).mutation(({ ctx, input }): Promise<CheckResult> => check(ctx, input.projectId)),
})
