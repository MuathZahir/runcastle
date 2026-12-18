import { type FeatureSummary, summaryDecisions } from '@runcastle/core'
import { featureDocsRel } from '@runcastle/core/paths'
import { desc, eq } from 'drizzle-orm'
import { readyDeclarations } from '../db/schema'
import type { AppCtx } from '../db/types'
import { fileAtRef } from './git'

/**
 * A finished feature's one summary
 * (a-finished-feature-tells-you-what-matters-in-one-summary decisions 5, 6):
 * the lead's ready call says what the human got and what was left undone;
 * runcastle adds the decisions the lead made without the human, read from the
 * feature's docs on its branch.
 */

/** What the lead hands over with its ready call. */
export interface ReadySummaryInput {
  got: string
  leftUndone: readonly string[]
}

/**
 * The feature's decisions file as it stands at `ref`: an older feature's
 * `decisions.md`, else its `brief.md`. Null when neither reads.
 */
export async function decisionsDocAt(repoPath: string, ref: string, slug: string): Promise<string | null> {
  const docs = featureDocsRel(slug)
  return (await fileAtRef(repoPath, ref, `${docs}/decisions.md`)) ?? (await fileAtRef(repoPath, ref, `${docs}/brief.md`))
}

/** The summary from the ready call's words and the decisions file's text (null when there is none). */
export function composeSummary(input: ReadySummaryInput, decisions: string | null): FeatureSummary {
  const { worthKnowing, otherDecisions } = decisions === null ? { worthKnowing: [], otherDecisions: [] } : summaryDecisions(decisions)
  return {
    got: input.got.trim(),
    worthKnowing,
    otherDecisions,
    leftUndone: input.leftUndone.map((line) => line.trim()).filter(Boolean),
  }
}

/** The summary of the feature's newest ready declaration; undefined when it has none, or one from before the summary. */
export function latestReadySummary(ctx: AppCtx, featureId: string): FeatureSummary | undefined {
  const row = ctx.db
    .select({ summary: readyDeclarations.summary })
    .from(readyDeclarations)
    .where(eq(readyDeclarations.featureId, featureId))
    .orderBy(desc(readyDeclarations.createdAt), desc(readyDeclarations.id))
    .get()
  return row?.summary ?? undefined
}
