import { type Feature, openQuestions, type SessionRow, type ThreadState } from '@runcastle/core'
import { eq } from 'drizzle-orm'
import { features } from '../db/schema'
import type { AppCtx } from '../db/types'
import { GateError, InvalidInputError } from '../errors'
import type { LaunchSessionOptions } from '../launcher/launcher'
import { getSessionRow } from '../launcher/sessions'
import { EPIC_NAME_MAX } from '../threads/epic-name'
import { projectThreadEntry, threadQuestions, threadView } from '../threads/read'
import { hasThreadLog } from '../threads/log'
import { isEpic, ORCHESTRATOR_NO_EPIC } from './epic-branch'
import { emitProject } from './events'
import { requireStartable } from './features'
import { featureStateLine } from './feature-state'
import { requireHumanWords } from './human-words'
import { capTurnsCounted } from './main-chat-excerpt'
import { type OpenEpic, openEpicOn, openEpics, requireOpenNotes, sendToEpic, startSaved } from './new-work'
import { branchForNewWork } from './orchestrator-branch'
import { triageNotes } from './project-notes'
import { requireProjectById, rowToFeature } from './repo'
import type { TranscriptTurn } from './transcripts'

/**
 * What the project's orchestrator does with the human's work
 * (one-lasting-orchestrator-chat decisions 2, 4, 9): hand it to an open epic,
 * open one on it, start a quick feature, and look up how an epic is going.
 */

/** The link the orchestrator's reply gives a feature, and an epic. */
export const featureLink = (slug: string): string => `feature:${slug}`
export const epicLink = (chatId: string): string => `epic:${chatId}`

/** Refuse unless `session` is the project's one orchestrator; its project's id. */
export function requireOrchestrator(session: SessionRow): string {
  if (!session.orchestrator || !session.projectId) throw new GateError('only the project’s orchestrator chat may do this.')
  return session.projectId
}

/** What is handed to an epic, open or new. */
export interface HandOver {
  /** The human's own words, checked to be theirs. */
  words: string
  /** What the orchestrator adds, delivered as its own. */
  added?: string
  /** The notes this work comes from, marked with where they went. */
  noteIds?: string[]
}

/** The open epic a call names, or a refusal naming the ones there are. */
function requireOpenEpic(ctx: AppCtx, projectId: string, epic: string): OpenEpic {
  const open = openEpics(ctx, projectId)
  const found = open.find((e) => e.chatId === epic)
  if (found) return found
  throw new InvalidInputError(
    `${epic} is not an open epic of this project, so nothing was sent` +
      (open.length ? `; the open ones are ${open.map((e) => `${e.chatId} ("${e.name}")`).join(', ')}.` : '; it has none.'),
  )
}

/** Send the human's words to an open epic as their message, which starts its agent. */
export async function sendWorkToEpic(ctx: AppCtx, session: SessionRow, input: HandOver & { epic: string }): Promise<{ sentTo: string; link: string }> {
  const projectId = requireOrchestrator(session)
  const noteIds = input.noteIds ?? []
  const epic = requireOpenEpic(ctx, projectId, input.epic)
  requireHumanWords(ctx, { id: session.id, projectId }, input.words)
  requireOpenNotes(ctx, projectId, noteIds)
  await sendToEpic(ctx, epic.chatId, input)
  if (noteIds.length) triageNotes(ctx, noteIds, `sent to the epic "${epic.name}"`)
  emitProject(ctx, projectId, {
    type: 'orchestrator.sent_to_epic',
    message: `the orchestrator sent your words to the epic "${epic.name}"`,
    data: { threadId: session.id, chatId: epic.chatId },
  })
  return { sentTo: epic.name, link: epicLink(epic.chatId) }
}

/** Open a new epic on the human's words. */
export async function openNewEpic(ctx: AppCtx, session: SessionRow, input: HandOver & { name: string }): Promise<{ epic: string; name: string; branchedFrom: string; link: string }> {
  const projectId = requireOrchestrator(session)
  const noteIds = input.noteIds ?? []
  const name = input.name.replace(/\s+/g, ' ').trim()
  if (!name) throw new InvalidInputError('name the epic: the name is empty.')
  if (name.length > EPIC_NAME_MAX) {
    throw new InvalidInputError(`an epic's name is at most ${EPIC_NAME_MAX} characters; "${name}" has ${name.length}. Use 1–3 words.`)
  }
  requireHumanWords(ctx, { id: session.id, projectId }, input.words)
  requireOpenNotes(ctx, projectId, noteIds)
  const from = await branchForNewWork(ctx, session)
  const row = await openEpicOn(ctx, requireProjectById(ctx, projectId), { ...input, name, from, worktreePath: session.worktreePath })
  if (noteIds.length) triageNotes(ctx, noteIds, `started the epic "${name}"`)
  return { epic: row.id, name, branchedFrom: from, link: epicLink(row.id) }
}

/** What a start from the orchestrator says: the work begins behind the answer, and trouble shows on the feature. */
export const STARTING_NOTE = 'It starts in the background; if that fails, its own page says why.'

/** Start one of the orchestrator's saved quick features behind the answer, from the settled branch (features-start-faster decision 1). */
export async function startQuick(ctx: AppCtx, session: SessionRow, feature: Feature, launch: LaunchSessionOptions = {}): Promise<{ branchedFrom: string }> {
  requireOrchestrator(session)
  requireStartable(ctx, feature.id)
  const from = await branchForNewWork(ctx, session)
  startSaved(ctx, [feature], from, launch)
  return { branchedFrom: from }
}

/** About 1,500 tokens of an epic's chat: enough to say how it is going. */
const EPIC_CHAT_MAX_CHARS = 6_000

/** How an epic is going, bounded in size. */
export interface EpicProgress {
  epic: string
  name: string
  state: 'open' | 'completed' | 'archived'
  chat: ThreadState
  /** What it waits on the human for, when it does. */
  needsHuman?: string
  /** The questions it has open. */
  openQuestions?: string[]
  mergesInto?: string
  /** One line each: \`slug — title: state\`, unfinished ones first. */
  features: string[]
  /** The end of its chat, newest last. */
  recentChat: string | null
  /** How many earlier messages \`recentChat\` leaves out. */
  earlierMessages: number
  link: string
}

const FEATURES_MAX = 40

/** The chat's words, both sides, as its page shows them: no tool calls, no openings of runcastle's. */
function saidTurns(ctx: AppCtx, chatId: string): TranscriptTurn[] {
  if (!hasThreadLog(chatId)) return []
  return threadView(ctx, chatId).items.flatMap((item): TranscriptTurn[] => {
    if (item.kind === 'user') return item.from === 'runcastle' ? [] : [{ role: 'user', text: item.text }]
    return item.kind === 'agent' ? [{ role: 'assistant', text: item.text }] : []
  })
}

/** How an epic of this project is going: its state, its features and the end of its chat. */
export function epicProgress(ctx: AppCtx, session: SessionRow, epic: string): EpicProgress {
  const projectId = requireOrchestrator(session)
  const row = getSessionRow(ctx, epic)
  if (row?.orchestrator) throw new GateError(ORCHESTRATOR_NO_EPIC)
  const entry = row?.kind === 'project' ? projectThreadEntry(ctx, projectId, epic) : null
  if (!entry || !(isEpic(ctx, epic) || entry.humanNamed)) {
    const open = openEpics(ctx, projectId)
    throw new InvalidInputError(
      `${epic} is not an epic of this project` +
        (open.length ? `; the open ones are ${open.map((e) => `${e.chatId} ("${e.name}")`).join(', ')}.` : ', and it has no open one.'),
    )
  }
  const owned = ctx.db.select().from(features).where(eq(features.chatId, epic)).all().map(rowToFeature)
  const order = ['active', 'draft', 'shipped', 'archived']
  const lines = owned
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || b.createdAt - a.createdAt)
    .map((f) => `${f.slug} — ${f.title}: ${f.status === 'draft' ? 'Not started' : f.status === 'archived' ? 'Archived' : featureStateLine(ctx, f)}`)
  const questions = openQuestions(threadQuestions(epic)).map((q) => q.question)
  const { quote, omitted } = capTurnsCounted(saidTurns(ctx, epic), EPIC_CHAT_MAX_CHARS)
  return {
    epic,
    name: entry.title,
    state: entry.archivedAt !== undefined ? 'archived' : entry.closedAt !== undefined ? 'completed' : 'open',
    chat: entry.state,
    ...(entry.need ? { needsHuman: entry.need.why } : {}),
    ...(questions.length ? { openQuestions: questions } : {}),
    ...(entry.baseBranch ? { mergesInto: entry.baseBranch } : {}),
    features: lines.length > FEATURES_MAX ? [...lines.slice(0, FEATURES_MAX), `… and ${lines.length - FEATURES_MAX} more`] : lines,
    recentChat: quote,
    earlierMessages: omitted,
    link: epicLink(epic),
  }
}
