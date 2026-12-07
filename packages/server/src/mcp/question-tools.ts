import { QUESTION_TITLE_MAX, type SessionRow } from '@runcastle/core'
import * as z from 'zod'
import type { AppCtx } from '../db/types'
import { QUESTION_FILES_MAX, QUESTION_OPTIONS_MAX, QUESTION_OPTIONS_MIN, pushQuestion, removeQuestion, type PushQuestionInput } from '../services/questions'

/**
 * `push_question` and `remove_question` (questions-arrive-while-the-agent-works
 * decisions 1, 3, 4, 8, 9): how a feature's lead and an orchestrator ask the
 * human. The work is the questions service's; here is what the agent reads.
 */

/** What `push_question` teaches the agent: the whole protocol, since this is the one way it asks. */
export const PUSH_QUESTION_DESCRIPTION =
  'Ask the human one question per call and keep working; it shows in place of their message box. Give full ' +
  'context in a few sentences, and your pick. It is often answered away from your chat, so make it stand alone: ' +
  'never point back at the chat ("as I said above"); say what it needs again. Push only questions that do not hang on an unanswered one. Answers ' +
  'arrive as messages, in any order; some are skips or changed answers. Out of work? End your turn: each answer ' +
  'wakes you. Never also write it in your reply or call wait_for_you for it.'

export const REMOVE_QUESTION_DESCRIPTION =
  'Remove a question you pushed that an answer made pointless, with a one-line reason the human reads in the chat. ' +
  'Only a question still open: one answered or skipped stays. You cannot rewrite a question; remove it and push a new one.'

/** `push_question`'s input, each field said for the agent. */
export const PUSH_QUESTION_INPUT = {
  title: z.string().describe(`A few words that name the question, at most ${QUESTION_TITLE_MAX} characters: "Page size". Its label in the list and beside the answer.`),
  question: z.string().describe('The question itself, one sentence.'),
  context: z
    .string()
    .optional()
    .describe('A few sentences of Markdown, standing alone: what the human needs to decide, why you pick your recommendation, what a wrong pick costs. Never point back at the chat.'),
  recommendation: z
    .object({
      answer: z.string().describe('Your pick, in a few words. With options, exactly one of their labels. Its reason goes in `context`.'),
    })
    .describe('What you would do. The human accepts it with one key, or writes their own answer.'),
  options: z
    .array(z.object({ label: z.string().describe('The choice, in a few words.'), description: z.string().optional().describe('One line on what it means.') }))
    .optional()
    .describe(`Only when the answer truly is one of a few: ${QUESTION_OPTIONS_MIN} to ${QUESTION_OPTIONS_MAX} choices. Leave out for an "agree or correct me" question.`),
  files: z
    .array(
      z.object({
        path: z.string().min(1).describe('The file, as show_file takes it. A relative path starts at your working folder.'),
        caption: z.string().max(200).optional().describe('One line saying what it shows.'),
      }),
    )
    .max(QUESTION_FILES_MAX)
    .optional()
    .describe(`Pictures or files the question needs (a screenshot, a mock, a plan page), up to ${QUESTION_FILES_MAX}: they show with it wherever it is answered, as in the chat.`),
}

export const REMOVE_QUESTION_INPUT = {
  id: z.string().describe('The question id push_question returned.'),
  reason: z.string().describe('One line on why it no longer needs an answer.'),
}

/** `push_question`: the question's id and how many are open now. */
export function toolPushQuestion(ctx: AppCtx, session: SessionRow, input: PushQuestionInput): { id: string; open: number } {
  return pushQuestion(ctx, session, input)
}

/** `remove_question`: how many questions stay open. */
export function toolRemoveQuestion(ctx: AppCtx, session: SessionRow, input: { id: string; reason: string }): { ok: true; open: number } {
  return removeQuestion(ctx, session, input)
}
