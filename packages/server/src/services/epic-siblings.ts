import type { Feature } from '@runcastle/core'
import { and, asc, eq } from 'drizzle-orm'
import { features } from '../db/schema'
import type { AppCtx } from '../db/types'
import { chatNameOf } from '../threads/chat-name'

/**
 * The epic's other features in progress when one of its features merges
 * (`the-epic-hears-when-its-features-merge` decisions 2, 5): what the merge news
 * and `merge_feature`'s answer list. Every merge wakes the epic now
 * (`autopilot-retires` decision 2), so this no longer decides that.
 */

/** A feature row as the sibling list reads it. */
export type SiblingRow = {
  id: string
  slug: string
  title: string
  status: Feature['status']
  chatId?: string | null
}

/**
 * The epic's other features (same `chatId`, not the merged one) that are
 * started. Drafts, shipped and archived features do not count. Pure; read it
 * after the merge has started its up-next drafts, so those count.
 */
export function inProgressSiblings<T extends SiblingRow>(
  rows: readonly T[],
  merged: { id: string; chatId?: string | null },
): T[] {
  if (!merged.chatId) return []
  return rows.filter((r) => r.id !== merged.id && r.chatId === merged.chatId && r.status === 'active')
}

/** One in-progress sibling as the epic reads it. */
export interface EpicSibling {
  slug: string
  title: string
}

/** One parked feature as the epic reads it: not built, and whether it starts by itself. */
export interface EpicParked extends EpicSibling {
  upNext: boolean
}

/** The epic's parked features (its drafts): what is not built and nothing is building. */
export function epicParked(ctx: AppCtx, epicId: string): EpicParked[] {
  return ctx.db
    .select({ slug: features.slug, title: features.title, upNext: features.upNext })
    .from(features)
    .where(and(eq(features.chatId, epicId), eq(features.status, 'draft')))
    .orderBy(asc(features.createdAt))
    .all()
}

/** One line of a parked list. */
export function parkedLine(p: EpicParked): string {
  return `- ${p.slug}: ${p.title}${p.upNext ? ' (up next: starts by itself)' : ''}`
}

/**
 * The `mergedBy` of a merge runcastle made by itself: a feature at "Involve me
 * in: Nothing" whose lead declared it ready (how-involved-am-i).
 */
export const MERGED_BY_RUNCASTLE = 'runcastle'

/** Who merged, said to the epic `epicId`: the human, runcastle, this chat, or another chat by name. */
export function ownerWords(ctx: AppCtx, threadId: string | null, epicId: string): string {
  if (!threadId) return 'the human'
  if (threadId === MERGED_BY_RUNCASTLE) return 'runcastle by itself ("Involve me in" is Nothing)'
  if (threadId === epicId) return 'this chat'
  return `the chat "${chatNameOf(ctx, threadId)}"`
}

/** The merged feature's epic's in-progress siblings, read now. Empty for a feature with no epic. */
export function epicSiblingsInProgress(ctx: AppCtx, merged: Pick<Feature, 'id' | 'chatId' | 'projectId'>): EpicSibling[] {
  const epicId = merged.chatId
  if (!epicId) return []
  const rows = ctx.db
    .select({
      id: features.id,
      slug: features.slug,
      title: features.title,
      status: features.status,
      chatId: features.chatId,
    })
    .from(features)
    .where(and(eq(features.projectId, merged.projectId), eq(features.chatId, epicId)))
    .orderBy(asc(features.createdAt))
    .all()
  return inProgressSiblings(rows, merged).map((r) => ({ slug: r.slug, title: r.title }))
}
