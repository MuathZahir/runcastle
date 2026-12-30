import { isQuestionAnswerPrompt, liveEvents, type PushedQuestion, questionAnswerText, type ThreadEvent } from '@runcastle/core'
import { isMachinePrompt, isRuncastlePrompt } from '../services/lead-prompt'

/** How much of the talk is told again: the last lines, each cut to a length. */
const LINES_MAX = 16
const LINE_MAX = 800

const clip = (text: string): string => (text.length > LINE_MAX ? `${text.slice(0, LINE_MAX - 1)}…` : text)

/**
 * The end of a chat's talk, told to an agent that starts it without its memory
 * (one-lasting-orchestrator-chat): the lasting chat outlives the transcripts the
 * runtime keeps, and the human still reads on in it as if nothing happened. The
 * human's words, the agent's, and its questions with their answers; undefined
 * while the agent has said nothing yet.
 */
export function recentTalk(events: readonly ThreadEvent[]): string | undefined {
  const lines: { who: string; text: string; messageId?: string }[] = []
  const questions = new Map<string, PushedQuestion>()
  for (const e of liveEvents(events)) {
    if (e.type === 'prompt') {
      const theirs = e.source === 'human' && !e.hidden && !isQuestionAnswerPrompt(e) && !isRuncastlePrompt(e.text) && !isMachinePrompt(e.text)
      if (theirs && e.text.trim()) lines.push({ who: 'Human', text: e.text })
    } else if (e.type === 'agent_text') {
      const last = lines.at(-1)
      if (last?.messageId === e.messageId) last.text += e.text
      else lines.push({ who: 'You', text: e.text, messageId: e.messageId })
    } else if (e.type === 'question_pushed') {
      questions.set(e.id, e)
      lines.push({ who: `You asked ("${e.title}")`, text: e.question })
    } else if (e.type === 'question_answered') {
      const q = questions.get(e.id)
      if (q) lines.push({ who: `Human answered ("${q.title}")`, text: questionAnswerText(q, e.answer) })
    }
  }
  if (!lines.some((l) => l.messageId)) return undefined
  const told = lines.slice(-LINES_MAX).map((l) => `${l.who}: ${clip(l.text.trim())}`)
  return (
    'This chat was already under way, and you no longer have its conversation. It ended like this, oldest first; the human ' +
    'still sees all of it. Carry on from there: do what the message above asks, and do nothing it does not ask.\n\n' +
    told.join('\n\n')
  )
}
