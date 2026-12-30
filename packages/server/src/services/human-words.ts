import { isQuestionAnswerPrompt, liveEvents, type ThreadEvent } from '@runcastle/core'
import type { AppCtx } from '../db/types'
import { InvalidInputError } from '../errors'
import { readThreadEvents } from '../threads/types'
import { isMachinePrompt, isRuncastlePrompt, typedAfterOpening } from './lead-prompt'
import { humanNoteTexts } from './project-notes'

/**
 * What the human wrote, and the check that words passed on as theirs are
 * (one-lasting-orchestrator-chat decision 9): an epic takes the human's message
 * as their approval, so only what they typed may reach it as one.
 */

/** How every opening runcastle gave a terminal chat began: read back from an old transcript, it carries no tag. */
const OLD_OPENING = /^\s*Proceed with your task: /

/**
 * Everything the human typed in a chat, one text per message, in order: their
 * messages, and their own words where they answered a question. Not what they
 * rewound, a choice they clicked (the agent's words), or a line of runcastle's.
 */
export function typedTexts(events: readonly ThreadEvent[]): string[] {
  return liveEvents(events).flatMap((e) => {
    if (e.type === 'question_answered') return e.answer.kind === 'words' ? [e.answer.text] : []
    if (e.type !== 'prompt' || e.hidden || isQuestionAnswerPrompt(e)) return []
    // Their first message in an old log may ride in one prompt behind the opening held for it.
    if (e.source === 'runcastle') return typedAfterOpening(e.text) ?? []
    const theirs = e.text.trim() !== '' && !isRuncastlePrompt(e.text) && !isMachinePrompt(e.text) && !OLD_OPENING.test(e.text)
    return theirs ? [e.text] : []
  })
}

/** {@link typedTexts} of a chat by its id. */
export function humanTexts(threadId: string): string[] {
  return typedTexts(readThreadEvents(threadId))
}

const oneSpaced = (text: string): string => text.replace(/\s+/g, ' ').trim()

const isWordChar = (char: string | undefined): boolean => char !== undefined && /[\p{L}\p{N}_]/u.test(char)

/** Whether `passage` stands whole in `text`, not starting or ending inside a word; both one-spaced. */
function standsIn(text: string, passage: string): boolean {
  for (let at = text.indexOf(passage); at >= 0; at = text.indexOf(passage, at + 1)) {
    const startsClean = !isWordChar(passage[0]) || !isWordChar(text[at - 1])
    const endsClean = !isWordChar(passage.at(-1)) || !isWordChar(text[at + passage.length])
    if (startsClean && endsClean) return true
  }
  return false
}

const QUOTE_MAX = 80

/**
 * Refuse `words` unless the human wrote them, in this chat or in one of the
 * project's notes. Spacing aside they must match exactly: all of it in one
 * place, or each passage (parted by a blank line) whole in a place of its own.
 */
export function requireHumanWords(ctx: AppCtx, chat: { id: string; projectId: string }, words: string): void {
  const passages = words.split(/\n\s*\n/).map(oneSpaced).filter(Boolean)
  if (passages.length === 0) throw new InvalidInputError('`words` is empty: pass the human’s own words.')
  const written = [...humanTexts(chat.id), ...humanNoteTexts(ctx, chat.projectId)].map(oneSpaced)
  const all = oneSpaced(words)
  if (written.some((text) => standsIn(text, all))) return
  const stray = passages.find((passage) => !written.some((text) => standsIn(text, passage)))
  if (stray === undefined) return
  const quoted = stray.length > QUOTE_MAX ? `${stray.slice(0, QUOTE_MAX - 1)}…` : stray
  throw new InvalidInputError(
    `nothing was sent: the human did not write "${quoted}" in this chat or in a note. \`words\` must be copied exactly from ` +
      'what they wrote, with a blank line between separate passages. What you want to add goes in `added`, marked as yours.',
  )
}
