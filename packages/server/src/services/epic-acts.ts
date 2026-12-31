import type { Feature } from '@runcastle/core'
import type { AppCtx } from '../db/types'
import { GateError } from '../errors'
import { getSessionRow } from '../launcher/sessions'
import { chatNameOf } from '../threads/chat-name'
import { neverStarted } from './repo'

/**
 * What an orchestrator chat (an epic) may do to a feature
 * (`autopilot-retires` decision 12): one rule. It acts only on its own epic's
 * features (`feature.chatId` is the chat): starting, setting dependencies,
 * setting the level, messaging the lead and merging pass on them; editing one
 * (its brief included) and archiving it pass only on a draft, since a started
 * feature is the lead's and the human's. Creating needs no check (what it creates is its own), and
 * reading any feature of the project is not gated. A feature with no epic
 * becomes the epic's through `take_feature` (`joinEpic`).
 *
 * The project's orchestrator holds no epic: it acts on the quick features and
 * drafts it started itself (`startedInThreadId`), and on nothing else
 * (one-lasting-orchestrator-chat decision 2). Only it deletes one.
 */
export type EpicAction = 'start' | 'brief' | 'edit' | 'archive' | 'delete' | 'level' | 'dependencies' | 'message' | 'merge'

/** The feature's link, as the orchestrator hands it to the human. */
function featureLink(feature: Pick<Feature, 'slug' | 'projectId' | 'title'>): string {
  return `[${feature.title}](/p/${encodeURIComponent(feature.projectId)}/f/${encodeURIComponent(feature.slug)}/chat)`
}

/** May the orchestrator chat `chatId` do `action` on `feature`? A refusal says what to do instead. */
export function mayAct(
  ctx: AppCtx,
  chatId: string,
  feature: Feature,
  action: EpicAction,
): { ok: true } | { ok: false; reason: string } {
  const orchestrator = getSessionRow(ctx, chatId)?.orchestrator === true
  if (orchestrator && !(!feature.chatId && feature.startedInThreadId === chatId)) {
    const whose = feature.chatId ? `it belongs to the epic "${chatNameOf(ctx, feature.chatId)}"` : 'it was not started from this chat'
    return {
      ok: false,
      reason:
        `\`${feature.slug}\` is not one you started (${whose}), so nothing was done. Link the human to it: ` +
        `[${feature.title}](feature:${feature.slug}).`,
    }
  }
  if (!orchestrator && feature.chatId !== chatId) {
    if (!feature.chatId && feature.startedInThreadId === chatId) {
      // A quick feature that came from this epic is not its own (an-epic-s-agent-can-create-a-quick-feature decision 3).
      return {
        ok: false,
        reason:
          `\`${feature.slug}\` is a quick feature that came from this epic: it belongs to no epic, so nothing was done. ` +
          'If the human asked you to run it, take it first with take_feature; otherwise they run it from its own page ' +
          `(Start, for a draft): ${featureLink(feature)}.`,
      }
    }
    if (!feature.chatId) {
      // The one way in (an-epic-can-take-a-feature-that-has-no-epic decision 10): `take_feature`, when the human asked.
      return {
        ok: false,
        reason:
          `\`${feature.slug}\` is not one of this epic's features (it belongs to no epic), so nothing was done. ` +
          `If the human asked you to run it, take it first with take_feature; otherwise link them to its chat: ${featureLink(feature)}.`,
      }
    }
    return {
      ok: false,
      reason:
        `\`${feature.slug}\` is not one of this epic's features (it belongs to the epic "${chatNameOf(ctx, feature.chatId)}"), ` +
        `so nothing was done. Link the human to its chat: ${featureLink(feature)}.`,
    }
  }
  if ((action === 'edit' || action === 'brief') && feature.status !== 'draft') {
    return {
      ok: false,
      reason: neverStarted(feature)
        ? `\`${feature.slug}\` is archived, so nothing was done. Bring it back with archive_draft first.`
        : `\`${feature.slug}\` has started, so its brief and settings belong to its lead and the human, and nothing was done. ` +
          `Tell its lead with send_to_feature, or link the human to its chat: ${featureLink(feature)}.`,
    }
  }
  if (action === 'archive' && !neverStarted(feature)) {
    return {
      ok: false,
      reason:
        `\`${feature.slug}\` has started, so archiving it or bringing it back is the human's, and nothing was done. ` +
        `Link them to it: ${featureLink(feature)}.`,
    }
  }
  return { ok: true }
}

/** {@link mayAct}, throwing its refusal; the feature when it passes. */
export function requireMayAct(ctx: AppCtx, chatId: string, feature: Feature, action: EpicAction): Feature {
  const verdict = mayAct(ctx, chatId, feature, action)
  if (!verdict.ok) throw new GateError(verdict.reason)
  return feature
}
