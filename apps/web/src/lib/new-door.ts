import { useEffect } from 'react'
import { readDraft, writeDraft } from './drafts'
import type { ThreadEntry } from './chat-thread'
import { moveAttachments, pendingAttachment, updateAttachments } from './pending-attachments'

/**
 * The orchestrator's composer and the doors onto it (new-work-finds-its-own-home
 * decisions 3, 9): the sidebar's box, which carries what was typed or
 * pasted in it, and an epic agent's `new:` link, which carries the words it
 * could not take. Both put their words in its draft before it opens, so the
 * composer opens holding them.
 */

/** Where the orchestrator's composer keeps its words, before its first message and after. */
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
 * Put a door's words and pictures in the orchestrator's composer. `block` words
 * (a link's) go after any unsent words as their own paragraph, never over them.
 */
export function seedNewChat(projectId: string, seed: string, images: readonly File[] = [], block = false): void {
  const key = newChatDraftKey(projectId)
  if (seed) writeDraft(key, joined(readDraft(key), seed, block), true)
  if (images.length > 0)
    updateAttachments(key, (held) => [...held, ...images.map((f) => pendingAttachment(f, f.name || 'Pasted picture'))])
}

/**
 * Words and pictures left unsent in an old New chat that ended at the upgrade
 * (one-lasting-orchestrator-chat decision 7): it takes no more messages, so they
 * move to the orchestrator's composer, after anything already there. Once: what
 * moved is no longer kept under the old chat.
 */
export function useUnsentFromEndedChats(projectId: string, chats: readonly ThreadEntry[] | undefined): void {
  const ended = (chats ?? []).filter((t) => t.ended).map((t) => t.id).join(' ')
  useEffect(() => {
    if (!ended) return
    for (const id of ended.split(' ')) {
      const words = readDraft(id)
      if (words.trim()) seedNewChat(projectId, words, [], true)
      if (words) writeDraft(id, '', true)
      void moveAttachments(id, newChatDraftKey(projectId))
    }
  }, [projectId, ended])
}
