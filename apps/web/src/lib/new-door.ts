import { readDraft, writeDraft } from './drafts'
import { pendingAttachment, updateAttachments } from './pending-attachments'

/**
 * The New screen's composer and the doors onto it (new-work-finds-its-own-home
 * decisions 3, 9): the sidebar's Ask box, which carries what was typed or
 * pasted in it, and an epic agent's `new:` link, which carries the words it
 * could not take. Both put their words in the New chat's draft before New
 * opens, so the composer opens holding them.
 */

/** Where the New screen keeps its words until the first message starts its chat. */
export function newChatDraftKey(projectId: string): string {
  return `project:${projectId}:new`
}

/** Typed keys run on from what is there; a block of words (a paste, a link) starts a paragraph of its own. */
function joined(before: string, seed: string, block: boolean): string {
  if (!before) return seed
  if (!block) return before + seed
  return `${before.replace(/\s+$/, '')}\n\n${seed}`
}

/**
 * Put a door's words and pictures in the New screen's composer. `block` words
 * (a link's) go after any unsent words as their own paragraph, never over them.
 */
export function seedNewChat(projectId: string, seed: string, images: readonly File[] = [], block = false): void {
  const key = newChatDraftKey(projectId)
  if (seed) writeDraft(key, joined(readDraft(key), seed, block), true)
  if (images.length > 0)
    updateAttachments(key, (held) => [...held, ...images.map((f) => pendingAttachment(f, f.name || 'Pasted picture'))])
}
