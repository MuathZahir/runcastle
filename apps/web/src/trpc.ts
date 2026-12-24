import { httpBatchLink, httpLink, splitLink, type TRPCLink } from '@trpc/client'
import { createTRPCReact } from '@trpc/react-query'
// Type-only import of the server's router type. Resolved via the tsconfig
// `paths` mapping to packages/server/src/trpc/router.ts (no build step, no edit
// to packages/server). `import type` is fully erased, so the runtime bundle
// never pulls server code.
import type { AppRouter } from '@runcastle/server'

/** The typed tRPC React hooks (`trpc.feature.get.useQuery`, etc.). */
export const trpc = createTRPCReact<AppRouter>()

/**
 * Queries whose server side shells out (git, the doctor's probes) or goes to
 * the network, so they take hundreds of milliseconds to
 * seconds where every other procedure is a few-millisecond SQLite read.
 *
 * A batch answers in one response, so it answers when its SLOWEST member does:
 * batched with the doctor, a 6ms `feature.get` came back at ~400ms, and the
 * feature page sat on its loading line the whole time. These go out as requests
 * of their own instead, and the fast reads keep batching among themselves.
 */
export const UNBATCHED_PATHS: ReadonlySet<string> = new Set([
  'setup.doctor',
  'system.checkUpdate',
  'project.branches',
  'project.newWorkBranch',
  // Staleness of every prep finding: detectMainBranch plus a rev-list per sha.
  'project.prep',
  'feature.mergeDelta',
  'feature.commitCount',
  // A runtime's usage limits start a process of their own.
  'thread.usage',
  'thread.models',
  // Not slow, but a thread must not wait on what shares its request: its log is
  // what the human came for, and the list is what lets the page open it.
  'thread.events',
  'thread.page',
  'thread.list',
  // Large, and read while the human waits on one row or one `/`.
  'thread.callOutput',
  'thread.commands',
  // The human is looking at a design covered until the first answers; the
  // second answers once the project's dev server is up.
  'design.stamp',
  'design.start',
])

/** The client's links: one batch for the fast reads, a lone request per slow one. */
export function trpcLinks(url: string, fetchImpl?: typeof fetch): TRPCLink<AppRouter>[] {
  const opts = { url, ...(fetchImpl ? { fetch: fetchImpl } : {}) }
  return [
    splitLink({
      condition: (op) => UNBATCHED_PATHS.has(op.path),
      true: httpLink(opts),
      false: httpBatchLink(opts),
    }),
  ]
}
