import type { CatchUpMerge, DecidedWithoutYou } from '@runcastle/core'
import { and, asc, eq, gt, inArray, isNull } from 'drizzle-orm'
import { events, features, projects } from '../db/schema'
import type { AppCtx } from '../db/types'
import { emitProject } from './events'
import { MERGED_BY_RUNCASTLE } from './epic-siblings'
import { type ShippedData, shippedSummary } from './orchestrator-notify'

/**
 * A catch-up after time away (a-catch-up-after-time-away): what landed without
 * the human since they last marked a project caught up. Read from the
 * `feature.shipped` events the merge already writes, after each project's
 * cursor (`projects.caught_up_at`); nothing else is stored.
 *
 * It lists a feature that merged itself (`mergedBy: 'runcastle'`) and one whose
 * pull request merged on GitHub. A merge the human clicked, or asked an epic
 * for, is left out: they were there for it.
 */
export function catchUp(ctx: AppCtx, projectId?: string): CatchUpMerge[] {
  const open = ctx.db
    .select({ id: projects.id, name: projects.name, since: projects.caughtUpAt })
    .from(projects)
    .where(projectId === undefined ? isNull(projects.closedAt) : and(isNull(projects.closedAt), eq(projects.id, projectId)))
    .all()
  const merged: CatchUpMerge[] = []
  for (const project of open) {
    // Never marked (a row no migration reached): nothing is "since".
    if (project.since === null) continue
    const rows = ctx.db
      .select({ event: events, feature: { id: features.id, slug: features.slug, title: features.title } })
      .from(events)
      .innerJoin(features, eq(features.id, events.featureId))
      .where(and(eq(events.projectId, project.id), eq(events.type, 'feature.shipped'), gt(events.ts, project.since)))
      .orderBy(asc(events.id))
      .all()
    for (const { event, feature } of rows) {
      const data = (event.data ?? {}) as ShippedData
      const pullRequest = validPullRequest(data.pullRequest)
      if (data.mergedBy !== MERGED_BY_RUNCASTLE && !pullRequest) continue
      const summary = shippedSummary(data)
      merged.push({
        eventId: event.id,
        featureId: feature.id,
        slug: feature.slug,
        title: feature.title,
        projectId: project.id,
        projectName: project.name,
        at: event.ts,
        base: typeof data.base === 'string' ? data.base : null,
        sha: typeof data.sha === 'string' ? data.sha : null,
        ...(pullRequest ? { pullRequest } : {}),
        decidedWithoutYou: Array.isArray(data.decidedWithoutYou) ? data.decidedWithoutYou.filter(isDecision) : [],
        ...(summary ? { summary } : {}),
      })
    }
  }
  // Newest first, across projects.
  return merged.sort((a, b) => b.at - a.at)
}

/**
 * Mark a project caught up, or every open project when none is named: the
 * catch-up lists nothing that landed before `at`. Returns the projects marked.
 */
export function markCaughtUp(ctx: AppCtx, opts: { projectId?: string; at?: number } = {}): string[] {
  const at = opts.at ?? Date.now()
  const ids = ctx.db
    .select({ id: projects.id })
    .from(projects)
    .where(isNull(projects.closedAt))
    .all()
    .map((p) => p.id)
    .filter((id) => opts.projectId === undefined || id === opts.projectId)
  if (ids.length) ctx.db.update(projects).set({ caughtUpAt: at }).where(inArray(projects.id, ids)).run()
  for (const id of ids) emitProject(ctx, id, { type: 'project.caught_up', message: 'marked caught up' })
  return ids
}

function validPullRequest(pr: unknown): { number: number; url: string } | undefined {
  if (!pr || typeof pr !== 'object') return undefined
  const { number, url } = pr as Record<string, unknown>
  return typeof number === 'number' && typeof url === 'string' ? { number, url } : undefined
}

function isDecision(d: unknown): d is DecidedWithoutYou {
  return !!d && typeof d === 'object' && typeof (d as DecidedWithoutYou).title === 'string'
}
