import { epicIsOpen, FEATURE_STARTING, type Feature, type Project, type SessionRow, START_FAILED } from '@runcastle/core'
import { eq, inArray } from 'drizzle-orm'
import type { AppCtx } from '../db/types'
import { features, sessions } from '../db/schema'
import { InvalidInputError } from '../errors'
import { type LaunchSessionOptions, newProjectThread, openingSummary, routedEpicOpening } from '../launcher/launcher'
import { writeEpicName } from '../threads/epic-name'
import { listThreads } from '../threads/read'
import { agentHost } from '../threads/types'
import { startFailureReason } from '../util/failure-line'
import { setBusy } from './busy'
import { claimEpicBranch } from './epic-branch'
import { emit } from './events'
import { startDraft } from './features'
import { launchLeadByLevel } from './lead-start'
import { tagRuncastlePrompt } from './lead-prompt'
import { getNote } from './project-notes'
import { tryGetFeature } from './repo'

/**
 * How new work reaches its home (new-work-finds-its-own-home decisions 1, 5;
 * one-lasting-orchestrator-chat decision 2): the open epics it may go to, an
 * epic opened on the human's words, and quick features started in the
 * background once they are saved. The orchestrator's tools and the older
 * routing card both work through here.
 */

/** An epic routed work may go to: an open, listed, named project chat. */
export interface OpenEpic {
  chatId: string
  name: string
  /** Its features' titles, archived ones left out. */
  features: string[]
}

/**
 * The project's open epics, `except` left out (the caller's own chat): every
 * listed project chat core's {@link epicIsOpen} calls open — named (by the
 * orchestrator or the human) or holding a feature, and not closed. The web's
 * picker reads the same rule, so the two agree on which epics are open.
 */
export function openEpics(ctx: AppCtx, projectId: string, except?: string): OpenEpic[] {
  const chats = listThreads(ctx, { projectId }).filter((t) => t.role === 'project' && t.id !== except)
  if (chats.length === 0) return []
  const owned = ctx.db
    .select({ chatId: features.chatId, title: features.title, status: features.status })
    .from(features)
    .where(inArray(features.chatId, chats.map((t) => t.id)))
    .all()
  return chats
    .filter((t) => epicIsOpen(t, owned))
    .map((t) => ({
      chatId: t.id,
      name: t.title,
      features: owned.filter((f) => f.chatId === t.id && f.status !== 'archived').map((f) => f.title),
    }))
}

/** Refuse notes that are not open notes of this project, or named twice. */
export function requireOpenNotes(ctx: AppCtx, projectId: string, noteIds: readonly string[]): void {
  const seen = new Set<string>()
  for (const id of noteIds) {
    if (seen.has(id)) throw new InvalidInputError(`note ${id} is named twice; use each note once.`)
    seen.add(id)
    const note = getNote(ctx, id)
    if (note.projectId !== projectId) throw new InvalidInputError(`note ${id} is not one of this project's.`)
    if (note.status !== 'open') throw new InvalidInputError(`note ${id} is already handled.`)
  }
}

/** The line what the orchestrator adds opens with, so the epic never takes it for the human's (one-lasting-orchestrator-chat decision 9). */
export const FROM_ORCHESTRATOR = "From the project's orchestrator, not the human:"

/** What an epic is handed: the human's own words, and what the orchestrator adds to them. */
export interface EpicWork {
  words: string
  /** The orchestrator's own addition: it rides ahead of the human's message, marked as the orchestrator's. */
  added?: string
}

/** Hand `work` to the epic: the human's words as their message, which starts its agent (decision 5). */
export async function sendToEpic(ctx: AppCtx, chatId: string, work: EpicWork): Promise<void> {
  const host = agentHost(ctx)
  const added = work.added?.trim()
  if (added) {
    // Held, so it and the human's words are one prompt and one turn.
    await host.prompt(
      chatId,
      { text: tagRuncastlePrompt(`${FROM_ORCHESTRATOR}\n\n${added}`) },
      { source: 'runcastle', hold: true, display: { orchestrator: [{ text: added }] } },
    )
  }
  await host.prompt(chatId, { text: work.words }, { source: 'human' })
}

/**
 * Open a new epic on the human's words: named, its branch being cut from
 * `from`, and its first message theirs. `worktreePath` is where it stands
 * until its own folder is made. Returns the epic's chat.
 */
export async function openEpicOn(
  ctx: AppCtx,
  project: Project,
  epic: EpicWork & { name: string; from: string | undefined; worktreePath: string },
): Promise<SessionRow> {
  const row = newProjectThread(ctx, project, epic.worktreePath)
  writeEpicName(row.id, epic.name)
  cutFrom(ctx, project, row.id, epic.from)
  const summary = openingSummary(row)
  await agentHost(ctx).prompt(
    row.id,
    { text: routedEpicOpening(row, epic.name) },
    { source: 'runcastle', hold: true, ...(summary ? { display: { summary } } : {}) },
  )
  await sendToEpic(ctx, row.id, epic)
  return row
}

/**
 * The chat is an epic from now on: remember the branch it is cut from, and
 * start cutting its own (an-epic-has-its-own-branch decision 1). Its agent's
 * launch needs that branch and shares this cut, or makes it again, and says in
 * the chat why when it cannot (features-start-faster decision 3).
 */
export function cutFrom(ctx: AppCtx, project: Project, id: string, from: string | undefined): void {
  if (from) ctx.db.update(sessions).set({ epicBase: from }).where(eq(sessions.id, id)).run()
  inBackground(`cutting the branch of the epic ${id}`, claimEpicBranch(ctx, project, id, from))
}


/** What was left running after an answer, for {@link startsDone}. */
const background = new Set<Promise<void>>()

/** Let `work` run on after the answer that started it; a failure nobody else reports is logged. */
export function inBackground(what: string, work: Promise<unknown>): void {
  const run: Promise<void> = work
    .then(
      () => undefined,
      (e) => console.error(`new work: ${what} failed`, e),
    )
    .finally(() => background.delete(run))
  background.add(run)
}

/** Tests: resolves once everything left running has finished. */
export async function startsDone(): Promise<void> {
  while (background.size > 0) await Promise.all(background)
}

/**
 * Start the quick features just saved, one after another, without holding
 * up the answer (features-start-faster decision 1): each is a backlog feature
 * already, brief and all, so a start that fails loses nothing. They read
 * `starting` from this moment, before the answer goes out, so no page shows one
 * as an idle backlog feature. Called inside an actor's scope, the
 * starts act as that actor.
 */
export function startSaved(ctx: AppCtx, saved: readonly Feature[], from: string | undefined, launch: LaunchSessionOptions): void {
  if (saved.length === 0) return
  for (const { id } of saved) {
    emit(ctx, id, { type: FEATURE_STARTING, message: 'making its branch and folder' })
    setBusy(ctx, { featureId: id }, { kind: 'starting', step: 'Starting…' })
  }
  let before: Promise<void> = Promise.resolve()
  for (const feature of saved) {
    const run = before.then(() => startOne(ctx, feature, from, launch)).finally(() => starts.delete(feature.id))
    starts.set(feature.id, run)
    before = run
  }
  inBackground('starting quick features', before)
}

/** The start still running for each quick feature saved. */
const starts = new Map<string, Promise<void>>()

/** Resolves once a start running for this feature has finished, well or not: a message sent meanwhile waits here, then joins its chat. */
export function startDone(featureId: string): Promise<void> {
  return starts.get(featureId) ?? Promise.resolve()
}

/** Cut one saved feature's branch and folder and launch its lead; a failure is said on the feature (decision 2). Never throws. */
async function startOne(ctx: AppCtx, saved: Feature, from: string | undefined, launch: LaunchSessionOptions): Promise<void> {
  let failed: unknown
  try {
    const started = await startDraft(ctx, saved.id, { ...(from ? { baseBranch: from } : {}), routed: true })
    await launchLeadByLevel(ctx, started, launch)
  } catch (e) {
    failed = e
    console.error(`new work: ${saved.slug} did not start`, e)
  }
  // Deleted, archived or shipped meanwhile: there is nobody left to tell.
  const now = tryGetFeature(ctx, saved.id)
  if (failed && (now?.status === 'draft' || now?.status === 'active')) {
    const error = startFailureReason(failed)
    emit(ctx, saved.id, { type: START_FAILED, message: `couldn't start: ${error}`, data: { error } })
  }
  setBusy(ctx, { featureId: saved.id }, null)
}
