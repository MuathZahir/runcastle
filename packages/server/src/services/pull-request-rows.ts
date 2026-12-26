import { spawnSync } from 'node:child_process'
import { mediaFolderUrl, githubRepoOf, type PullRequestView } from '@runcastle/core'
import { and, asc, desc, eq } from 'drizzle-orm'
import { pullRequests } from '../db/schema'
import type { AppCtx } from '../db/types'
import { GateError } from '../errors'
import { refSha } from './git-refs'

/**
 * The stored pull requests, read with no other service behind them, so the
 * merge paths can ask "is a request open for this work?" without importing
 * the service that opens them (docs/features/open-a-pull-request-instead-of-merging).
 */

export type PullRequestRow = typeof pullRequests.$inferSelect

/** The open request for a feature (its id) or an epic (its thread id), if one stands. */
export function openRequestFor(ctx: AppCtx, targetId: string): PullRequestRow | undefined {
  return ctx.db
    .select()
    .from(pullRequests)
    .where(and(eq(pullRequests.targetId, targetId), eq(pullRequests.state, 'open')))
    .get()
}

/** The newest request opened for the feature or epic, whatever became of it. */
export function latestRequestFor(ctx: AppCtx, targetId: string): PullRequestRow | undefined {
  return ctx.db.select().from(pullRequests).where(eq(pullRequests.targetId, targetId)).orderBy(desc(pullRequests.openedAt)).limit(1).get()
}

/** The newest request of each feature and epic of a project that has one: {@link latestRequestFor} for a whole list in one read. */
export function latestRequestsOf(ctx: AppCtx, projectId: string): Map<string, PullRequestRow> {
  const rows = ctx.db.select().from(pullRequests).where(eq(pullRequests.projectId, projectId)).orderBy(asc(pullRequests.openedAt)).all()
  return new Map(rows.map((row) => [row.targetId, row]))
}

/** A project's open requests. */
export function openRequestsOf(ctx: AppCtx, projectId: string): PullRequestRow[] {
  return ctx.db
    .select()
    .from(pullRequests)
    .where(and(eq(pullRequests.projectId, projectId), eq(pullRequests.state, 'open')))
    .all()
}

/** The projects that have a request open now. */
export function projectsWithOpenRequests(ctx: AppCtx): string[] {
  return ctx.db
    .selectDistinct({ projectId: pullRequests.projectId })
    .from(pullRequests)
    .where(eq(pullRequests.state, 'open'))
    .all()
    .map((r) => r.projectId)
}

/**
 * Refuse the local merge of work a pull request is open for (decision 1: the
 * request takes over, so the same work cannot land by two routes). Every local
 * merge passes here: the Merge button, the orchestrator's `merge_feature`, the
 * automatic merge at "Nothing", an epic's merge to its base and Complete.
 */
export function refuseWhileRequestOpen(ctx: AppCtx, targetId: string): void {
  const open = openRequestFor(ctx, targetId)
  if (!open) return
  throw new GateError(
    `Pull request #${open.number} is open for this work (${open.url}). It lands when that request is merged on GitHub; close the request there to merge on this machine instead.`,
  )
}

/** Counts worked out already, per request, while neither commit moved. */
const unpushedCache = new Map<string, { key: string; count: number }>()

/**
 * How many commits the local head branch has that the request does not
 * ("Update pull request"). One `git rev-list` when the branch's tip moved,
 * else the kept answer: this runs on every read of a feature and of the
 * thread list. 0 when it cannot be counted (the branch is gone).
 */
export function unpushedCount(repoPath: string, row: Pick<PullRequestRow, 'id' | 'headBranch' | 'pushedSha' | 'state'>): number {
  if (row.state !== 'open') return 0
  const head = refSha(repoPath, row.headBranch)
  if (!head) return 0
  if (head === row.pushedSha) return 0
  const key = `${row.pushedSha}:${head}`
  const hit = unpushedCache.get(row.id)
  if (hit?.key === key) return hit.count
  const out = spawnSync('git', ['-C', repoPath, 'rev-list', '--count', `${row.pushedSha}..${head}`], {
    encoding: 'utf8',
    timeout: 10_000,
    windowsHide: true,
  })
  const n = out.status === 0 ? Number(out.stdout.trim()) : 0
  const count = Number.isFinite(n) ? n : 0
  unpushedCache.set(row.id, { key, count })
  return count
}

/** `owner/name` out of a request's own address. */
function repoOfUrl(url: string): string | null {
  return githubRepoOf(url.replace(/\/pull\/\d+.*$/, ''))
}

/** The row as a page reads it. */
export function requestView(repoPath: string, row: PullRequestRow): PullRequestView {
  const repo = repoOfUrl(row.url)
  return {
    id: row.id,
    number: row.number,
    url: row.url,
    state: row.state,
    base: row.baseBranch,
    unpushed: unpushedCount(repoPath, row),
    completes: row.completes,
    mediaUrl: repo && row.mediaFolder ? mediaFolderUrl(repo, row.mediaFolder) : null,
  }
}

/** The newest request for the feature or epic as a page reads it; null when none was ever opened. */
export function requestViewFor(ctx: AppCtx, repoPath: string, targetId: string): PullRequestView | null {
  const row = latestRequestFor(ctx, targetId)
  return row ? requestView(repoPath, row) : null
}
