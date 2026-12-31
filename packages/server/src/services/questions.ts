import {
  FEATURE_NEEDS_YOU,
  QUESTION_TITLE_MAX,
  newId,
  openQuestions,
  questionAnswerText,
  sameQuestionAnswer,
  type NeedsYouData,
  type PushedQuestion,
  type PushedQuestionOption,
  type QuestionAnswer,
  type SessionRow,
  type ThreadQuestion,
} from '@runcastle/core'
import type { AppCtx } from '../db/types'
import { GateError, InvalidInputError } from '../errors'
import { publishTurn } from '../launcher/sessions'
import type { TurnEnding } from '../threads/host'
import { questionsWhy, seedFromTranscript, threadQuestions, threadRow } from '../threads/read'
import { questionFiles } from '../threads/shown'
import { agentHost, appendThreadEvent } from '../threads/types'
import { emitForSession } from './events'

/**
 * Pushed questions (questions-arrive-while-the-agent-works): a feature lead or
 * an orchestrator pushes a question and keeps working; the human answers in
 * any order, and each answer, skip or changed answer is told to the agent at
 * once. The questions live in the thread's log, as events; nothing else stores
 * them.
 */

/** What `push_question` takes. */
export interface PushQuestionInput {
  title: string
  question: string
  context?: string
  recommendation: { answer: string }
  options?: PushedQuestionOption[]
  /** Pictures and files to show with the question, as `show_file` takes them. */
  files?: { path: string; caption?: string | undefined }[]
}

/** How many files a question may carry. */
export const QUESTION_FILES_MAX = 6

/** How few and how many choices a question may carry. */
export const QUESTION_OPTIONS_MIN = 2
export const QUESTION_OPTIONS_MAX = 5

/** Only a feature's lead and an orchestrator push questions (decision 3); workers ask their own way. */
function requireAsker(session: SessionRow): void {
  if (session.kind !== 'chat' && session.kind !== 'project') {
    throw new GateError(`only a feature's lead and an orchestrator push questions; a ${session.kind} session cannot`)
  }
}

/**
 * `push_question`: put one question in front of the human while the agent
 * works on (decisions 1, 4). Returns its id, which answers name, and how many
 * questions are open now.
 */
export function pushQuestion(ctx: AppCtx, session: SessionRow, input: PushQuestionInput): { id: string; open: number } {
  requireAsker(session)
  const title = input.title.trim()
  const question = input.question.trim()
  const context = input.context?.trim()
  const answer = input.recommendation.answer.trim()
  if (!title) throw new InvalidInputError('a question needs a title: a few words that name it.')
  if (title.length > QUESTION_TITLE_MAX) {
    throw new InvalidInputError(`the title is at most ${QUESTION_TITLE_MAX} characters: a few words that name the question. The question itself goes in \`question\`.`)
  }
  if (!question) throw new InvalidInputError('`question` is empty: write the question itself, one sentence.')
  if (!answer) throw new InvalidInputError('`recommendation.answer` is empty: say your pick in a few words.')
  const options = input.options?.map((o) => ({ label: o.label.trim(), ...(o.description?.trim() ? { description: o.description.trim() } : {}) }))
  if (options) {
    if (options.length < QUESTION_OPTIONS_MIN || options.length > QUESTION_OPTIONS_MAX) {
      throw new InvalidInputError(`give ${QUESTION_OPTIONS_MIN} to ${QUESTION_OPTIONS_MAX} options, or none: most questions are your pick in prose, which the human accepts or corrects.`)
    }
    if (options.some((o) => !o.label)) throw new InvalidInputError('an option has an empty label.')
    if (new Set(options.map((o) => o.label)).size !== options.length) throw new InvalidInputError('two options share a label; give each its own.')
    if (!options.some((o) => o.label === answer)) {
      throw new InvalidInputError(`with options, \`recommendation.answer\` must be one of their labels (${options.map((o) => `"${o.label}"`).join(', ')}); got "${answer}".`)
    }
  }
  if (input.files && input.files.length > QUESTION_FILES_MAX) {
    throw new InvalidInputError(`a question carries at most ${QUESTION_FILES_MAX} files; show the rest with show_file, or pick the ones that decide it.`)
  }
  // Last, once the rest is sound: a refused question leaves no copies behind.
  const files = input.files?.length ? questionFiles(ctx, session, input.files) : undefined
  seedFromTranscript(ctx, session.id)
  const pushed: PushedQuestion = {
    id: newId('q'),
    title,
    question,
    ...(context ? { context } : {}),
    pick: { answer },
    ...(options ? { options } : {}),
    ...(files ? { files } : {}),
  }
  appendThreadEvent(session.id, { type: 'question_pushed', ...pushed })
  // The sidebar's "needs you" and its count read off the log: they move now.
  publishTurn(ctx, session.id)
  return { id: pushed.id, open: openQuestions(threadQuestions(session.id)).length }
}

/**
 * `remove_question`: take an open question off the sheet, with a one-line
 * reason the chat shows (decision 8). Refused for one already answered or
 * skipped, which stays, and for an id this chat does not hold. `quiet` draws no
 * line, for a caller whose own line says why.
 */
export function removeQuestion(ctx: AppCtx, session: SessionRow, input: { id: string; reason: string; quiet?: boolean }): { ok: true; open: number } {
  requireAsker(session)
  const reason = input.reason.trim().replace(/\s*\n\s*/g, ' ')
  if (!reason) throw new InvalidInputError('say in one line why the question is dropped: the human reads it in the chat.')
  const question = threadQuestions(session.id).find((q) => q.id === input.id)
  if (!question) throw new InvalidInputError(`no question ${input.id} is in this chat: it was removed already, or the id is wrong.`)
  if (question.answer) {
    throw new GateError(
      `question ${input.id} ("${question.title}") is already ${question.answer.kind === 'skip' ? 'skipped' : 'answered'}, so it stays. Only an open question can be removed.`,
    )
  }
  appendThreadEvent(session.id, { type: 'question_removed', id: question.id, reason, ...(input.quiet ? { quiet: true } : {}) })
  publishTurn(ctx, session.id)
  return { ok: true, open: openQuestions(threadQuestions(session.id)).length }
}

/** How much of an earlier answer a changed one quotes. */
const WAS_MAX = 40

const clip = (text: string, max: number): string => {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line
}

/** `text` as a sentence: a full stop added unless it already ends in one. */
const sentence = (text: string): string => (/[.?!…]$/.test(text) ? text : `${text}.`)

/**
 * What the agent is told about an answer: the question by id and title, and
 * plainly what happened to it. `was` is the answer it replaces, when it had one.
 */
export function questionDeliveryText(question: PushedQuestion, answer: QuestionAnswer, was?: QuestionAnswer): string {
  const named = `${question.id} ("${question.title}")`
  const said =
    answer.kind === 'pick' ? `go with your recommendation ("${question.pick.answer}").` : answer.kind === 'skip' ? '' : sentence(answer.kind === 'words' ? answer.text : answer.label)
  if (was) {
    const before = was.kind === 'skip' ? 'was skipped' : `was "${clip(questionAnswerText(question, was), WAS_MAX)}"`
    return answer.kind === 'skip'
      ? `Changed answer to your question ${named}, ${before}: now skipped; don't wait on it.`
      : `Changed answer to your question ${named}, ${before}: ${said}`
  }
  return answer.kind === 'skip' ? `Skipped your question ${named}; don't wait on it.` : `Answer to your question ${named}: ${said}`
}

/** What `thread.answerQuestion` takes. */
export interface AnswerQuestionInput {
  threadId: string
  questionId: string
  answer: QuestionAnswer
}

/**
 * The human answers, skips or re-answers a pushed question (decisions 4, 6,
 * 7): logged as the chat's line, then told to the agent at once — steered into
 * its running turn, or starting a turn when it is idle; a runtime that cannot
 * steer hears it when its turn ends. It goes as the human's own prompt, so it
 * answers a `wait_for_you` too, but shows no message: the logged line is what
 * the human reads. The same answer sent again changes nothing and tells nobody.
 */
export async function answerQuestion(ctx: AppCtx, input: AnswerQuestionInput): Promise<{ changed: boolean; delivered: boolean }> {
  threadRow(ctx, input.threadId)
  const question = threadQuestions(input.threadId).find((q) => q.id === input.questionId)
  if (!question) throw new GateError('that question is gone: the agent removed it, its round is over, or it was never asked here.')
  const answer = input.answer
  if (answer.kind === 'option' && !question.options?.some((o) => o.label === answer.label)) {
    throw new InvalidInputError(`"${answer.label}" is not one of the question's choices.`)
  }
  const was = question.answer
  if (was && sameQuestionAnswer(was, answer)) return { changed: false, delivered: false }
  appendThreadEvent(input.threadId, { type: 'question_answered', id: question.id, answer, ...(was ? { changed: true } : {}) })
  publishTurn(ctx, input.threadId)
  await agentHost(ctx).prompt(
    input.threadId,
    { text: questionDeliveryText(question, answer, was) },
    { source: 'human', display: { question: { id: question.id } } },
  )
  return { changed: was !== undefined, delivered: true }
}

/**
 * When each chat was last pinged for its open questions: the push time of the
 * newest question open then. In memory only: after a restart, the first stop
 * with questions open pings once more.
 */
const pingedFor = new Map<string, number>()

/** Forget every chat's last ping (tests). */
export function __resetQuestionPings(): void {
  pingedFor.clear()
}

/**
 * A turn of a chat ended (decision 5): when the agent has stopped with
 * questions open, ping the human once, through the one event pings hang off.
 * Not while it carries on (a prompt already waits to run next), not for a turn
 * the human stopped themselves, and not again until a newer question is open:
 * answering some while the agent goes round does not ping for the rest.
 * Returns whether it pinged.
 */
export function questionsTurnEnded(ctx: AppCtx, row: SessionRow, end: Pick<TurnEnding, 'reason' | 'queued'>): boolean {
  if (row.kind !== 'chat' && row.kind !== 'project') return false
  if (end.queued || end.reason === 'cancelled') return false
  const open = openQuestions<ThreadQuestion>(threadQuestions(row.id))
  const newest = Math.max(0, ...open.map((q) => q.at))
  if (open.length === 0 || newest <= (pingedFor.get(row.id) ?? 0)) return false
  pingedFor.set(row.id, newest)
  const why = questionsWhy(open.length)
  const data: NeedsYouData = { why, threadId: row.id, by: 'agent', featureId: row.featureId ?? null }
  emitForSession(ctx, row, { type: FEATURE_NEEDS_YOU, message: `needs you · ${why}`, data })
  return true
}
