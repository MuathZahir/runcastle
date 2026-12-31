import { type PushedQuestion, type SessionRow, questionAnswerText } from '@runcastle/core'
import { and, desc, eq, inArray } from 'drizzle-orm'
import * as z from 'zod'
import { events } from '../db/schema'
import type { AppCtx } from '../db/types'
import { GateError } from '../errors'
import { orchestratorOf } from '../launcher/sessions'
import { threadQuestions } from '../threads/read'
import { agentHost, readThreadEvents } from '../threads/types'
import { emitProject } from './events'
import { newWorkBranch } from './git'
import { humanTexts } from './human-words'
import { tagRuncastlePrompt } from './lead-prompt'
import { BranchNotSettledError, chooseNewWorkBranch, rememberNewWorkBranch, requireNewWorkBranch } from './new-work-branch'
import { removeQuestion } from './questions'
import { requireProjectById } from './repo'

/**
 * The branch rule in the orchestrator's chat (one-lasting-orchestrator-chat
 * decisions 4, 5; ADR-0026). Work it would start is refused while the human
 * owes a pick, and remembered as waiting; either way of picking, its question
 * in the chat or the menu in its top bar, lets that work start.
 */

/** Work the orchestrator tried to start was refused for want of a branch: it waits for the pick. */
export const BRANCH_AWAITED = 'orchestrator.branch_awaited'
/** The pick came, or the work started: nothing waits for a branch any more. */
export const BRANCH_SETTLED = 'orchestrator.branch_settled'

const Awaited = z.object({ threadId: z.string(), candidates: z.array(z.string()) })

/** How to go on after a refusal: said to the orchestrator behind the reason. */
const ASK_FOR_IT =
  ' Ask with push_question which branch new work starts from, titled exactly "Pick a branch", with those branches as its ' +
  'options, and end your turn. ' +
  'On their answer call set_new_work_branch, then do this again.'

/**
 * The branch the orchestrator's new work starts from. With none settled it
 * refuses, naming the likely ones, and remembers that work waits for the pick.
 * A branch that is the only one it could be is saved as the project's.
 */
export async function branchForNewWork(ctx: AppCtx, session: SessionRow): Promise<string> {
  const project = requireProjectById(ctx, session.projectId as string)
  let branch: string
  try {
    branch = await requireNewWorkBranch(ctx, project)
  } catch (e) {
    if (!(e instanceof BranchNotSettledError)) throw e
    emitProject(ctx, project.id, {
      type: BRANCH_AWAITED,
      message: 'new work waits for you to pick the branch it starts from',
      data: { threadId: session.id, candidates: e.candidates },
    })
    throw new BranchNotSettledError(e.candidates, e.message + ASK_FOR_IT)
  }
  rememberNewWorkBranch(ctx, project, branch)
  settled(ctx, project.id, session.id, branch)
  return branch
}

/** The refused work still waiting for a pick in this chat, or null. */
function awaited(ctx: AppCtx, projectId: string, threadId: string): { at: number; candidates: string[] } | null {
  const last = ctx.db
    .select({ type: events.type, ts: events.ts, data: events.data })
    .from(events)
    .where(and(eq(events.projectId, projectId), inArray(events.type, [BRANCH_AWAITED, BRANCH_SETTLED])))
    .orderBy(desc(events.id))
    .limit(1)
    .get()
  if (last?.type !== BRANCH_AWAITED) return null
  const data = Awaited.safeParse(last.data)
  return data.success && data.data.threadId === threadId ? { at: last.ts, candidates: data.data.candidates } : null
}

/** Nothing waits any more, said once: silent when nothing did. */
function settled(ctx: AppCtx, projectId: string, threadId: string, branch: string): boolean {
  if (!awaited(ctx, projectId, threadId)) return false
  emitProject(ctx, projectId, { type: BRANCH_SETTLED, message: `new work starts from ${branch}`, data: { threadId, branch } })
  return true
}

/** Whether a pushed question asks which branch: one of the branches is among its choices, or is its pick. */
function asksBranch(question: Pick<PushedQuestion, 'options' | 'pick'>, branches: readonly string[]): boolean {
  const answers = [question.pick.answer, ...(question.options ?? []).map((o) => o.label)].map((a) => a.replace(/`/g, '').trim())
  return answers.some((a) => branches.includes(a))
}

/** Whether the human turned the branch question down since the refusal, or the orchestrator dropped it: the work no longer waits. */
function calledOff(threadId: string, ask: { at: number; candidates: string[] }): boolean {
  const since = readThreadEvents(threadId).filter((e) => e.at >= ask.at)
  const last = since.findLast((e) => e.type === 'question_pushed' && asksBranch(e, ask.candidates))
  if (last?.type !== 'question_pushed') return false
  return since.some(
    (e) => (e.type === 'question_removed' && e.id === last.id) || (e.type === 'question_answered' && e.id === last.id && e.answer.kind === 'skip'),
  )
}

/** The open questions that ask which branch and nothing else: every choice is a branch. */
function openBranchQuestions(threadId: string, branches: readonly string[]): PushedQuestion[] {
  return threadQuestions(threadId).filter(
    (q) => !q.answer && (q.options?.length ?? 0) > 0 && q.options?.every((o) => branches.includes(o.label.replace(/`/g, '').trim())),
  )
}

/**
 * The human picked the branch in the orchestrator's top bar. While work waits
 * for it, the open branch question is taken back and the orchestrator is told
 * in one line, once, so the work starts; at any other time nobody is told.
 * Work waits when its start was refused, and also when the orchestrator saw
 * that no branch is settled and asked before trying.
 */
export async function pickNewWorkBranch(ctx: AppCtx, projectId: string, branch: string): Promise<string> {
  const before = await newWorkBranch(requireProjectById(ctx, projectId))
  const from = await chooseNewWorkBranch(ctx, projectId, branch)
  const chat = orchestratorOf(ctx, projectId)
  if (!chat) return from
  const known = [...before.branches, ...before.remoteBranches]
  const askedFirst = before.value === null && openBranchQuestions(chat.id, known).length > 0
  const ask = awaited(ctx, projectId, chat.id) ?? (askedFirst ? { at: 0, candidates: known } : null)
  if (!ask) return from
  const off = calledOff(chat.id, ask)
  settled(ctx, projectId, chat.id, from)
  // Quiet when the line below reports the pick: the chat says it once.
  for (const q of threadQuestions(chat.id)) {
    if (!q.answer && asksBranch(q, ask.candidates)) removeQuestion(ctx, chat, { id: q.id, reason: `You picked ${from} in the top bar.`, quiet: !off })
  }
  if (off) return from
  // The pick is saved whatever happens to the line about it.
  await agentHost(ctx)
    .prompt(
      chat.id,
      { text: tagRuncastlePrompt(`The human picked \`${from}\` as the branch new work starts from. Start the work that was waiting for it.`) },
      { source: 'runcastle', display: { summary: `You picked ${from} for new work` } },
    )
    .catch((e) => console.error(`the orchestrator of ${projectId} was not told of the branch picked`, e))
  return from
}

/** Whether the human said this branch: they wrote its name in the chat, or answered a question that offered it. */
function humanSaid(threadId: string, branch: string): boolean {
  const names = [branch, branch.replace(/^origin\//, '')]
  const wrote = humanTexts(threadId).some((text) => text.split(/[\s,;:!?"'`()[\]]+/).some((w) => names.includes(w.replace(/\.+$/, ''))))
  return (
    wrote ||
    threadQuestions(threadId).some(
      (q) => q.answer && q.answer.kind !== 'skip' && (asksBranch(q, names) || names.includes(questionAnswerText(q, q.answer))),
    )
  )
}

/** The orchestrator saves the branch the human picked in the chat (decision 5); refused for one they never named. */
export async function setNewWorkBranch(ctx: AppCtx, session: SessionRow, branch: string): Promise<string> {
  const picked = branch.trim()
  if (!humanSaid(session.id, picked)) {
    throw new GateError(
      `the human has not said \`${picked}\` in this chat, so nothing was changed. Only they pick this branch: ask with push_question, the likely branches as its options.`,
    )
  }
  const from = await chooseNewWorkBranch(ctx, session.projectId as string, picked)
  settled(ctx, session.projectId as string, session.id, from)
  return from
}
