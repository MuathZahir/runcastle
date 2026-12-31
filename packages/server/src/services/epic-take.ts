import type { Feature } from '@runcastle/core'
import { eq } from 'drizzle-orm'
import { features } from '../db/schema'
import type { AppCtx } from '../db/types'
import { GateError } from '../errors'
import { chatNameOf } from '../threads/chat-name'
import { emit } from './events'
import { getFeatureRow } from './repo'
import { openEpics } from './new-work'

/** Who made the feature join its epic: the epic's own `take_feature`, or the human's "Move to an epic". */
export type EpicJoinedBy = 'orchestrator' | 'human'

/** The event a feature's joining an epic emits (`an-epic-can-take-a-feature-that-has-no-epic` decision 6). */
export const EPIC_JOINED = 'feature.epic_joined'

export interface EpicJoined {
  feature: Feature
  chatId: string
  /** The epic's name, as the human reads it. */
  epicName: string
}

/**
 * Make the open epic `chatId` the epic of a feature that has none
 * (`an-epic-can-take-a-feature-that-has-no-epic` decisions 1, 3–6, 8): the one
 * path both the epic's `take_feature` and the human's "Move to an epic" take.
 *
 * Only the feature's epic changes. A draft is then cut from the epic's branch
 * when it starts (`startDraft` reads the epic), and a started feature keeps
 * its base branch and merges where it was going; every epic action, the merge
 * news and the "this epic's" marks already follow `chatId`. A feature of
 * another epic stays there: moving between epics is the human's own act.
 */
export function joinEpic(ctx: AppCtx, featureId: string, chatId: string, by: EpicJoinedBy): EpicJoined {
  const feature = getFeatureRow(ctx, featureId)
  if (feature.chatId === chatId) {
    throw new GateError(`\`${feature.slug}\` is already one of this epic's features, so nothing was done.`)
  }
  if (feature.chatId) {
    throw new GateError(
      `\`${feature.slug}\` belongs to the epic "${chatNameOf(ctx, feature.chatId)}", so nothing was done: ` +
        'only a feature with no epic can be taken. Moving it between epics is the human’s own act.',
    )
  }
  if (feature.status === 'shipped' || feature.status === 'archived') {
    throw new GateError(
      `\`${feature.slug}\` is ${feature.status === 'shipped' ? 'merged' : 'archived'}, so there is nothing for an epic ` +
        'to start or follow, and nothing was done.',
    )
  }
  const epic = openEpics(ctx, feature.projectId).find((e) => e.chatId === chatId)
  if (!epic) {
    throw new GateError('that chat is not an open epic of this feature’s project, so nothing was done.')
  }
  ctx.db.update(features).set({ chatId }).where(eq(features.id, feature.id)).run()
  emit(ctx, feature.id, {
    type: EPIC_JOINED,
    message: `${feature.slug} joined the epic "${epic.name}"`,
    data: { chatId, by },
  })
  return { feature: getFeatureRow(ctx, feature.id), chatId, epicName: epic.name }
}
