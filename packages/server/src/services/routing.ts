import { execFileSync } from 'node:child_process'
import {
  epicIsOpen,
  newId,
  type Feature,
  type Project,
  type RouteHome,
  type RouteInput,
  type RouteLanding,
  type RoutePiece,
  type RouteResult,
  type RoutedPiece,
  type SessionRow,
} from '@runcastle/core'
import { eq, inArray } from 'drizzle-orm'
import type { AppCtx } from '../db/types'
import { features, sessions } from '../db/schema'
import { GateError, InvalidInputError } from '../errors'
import { createProjectThread, type LaunchSessionOptions, openingSummary, routedEpicOpening } from '../launcher/launcher'
import { givenNames } from '../threads/naming'
import { writeEpicName } from '../threads/epic-name'
import { listThreads, threadRow, threadView } from '../threads/read'
import { agentHost, appendThreadEvent, readThreadEvents } from '../threads/types'
import { hasThreadLog } from '../threads/log'
import { emitProject, runAsActor } from './events'
import { createFeature } from './features'
import { launchLeadByLevel } from './lead-start'
import { tagRuncastlePrompt } from './lead-prompt'
import { requireAnnotatedModels } from './model-settings'
import { dismissNote, getNote, triageNotes } from './project-notes'
import { requireProjectById } from './repo'
import * as git from './git'
import { updateSettings } from './settings'
import { becomeEpic } from './epic-branch'

/**
 * Routing (new-work-finds-its-own-home decisions 1, 5, 6, 11-13): the first
 * reply in a New chat proposes where each piece of the human's message (or
 * each project note) goes, as a card; accepting it sends every piece to its
 * home at once and says where the human lands.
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

export { isEpic } from './epic-branch'

/** Refuse a piece's home that cannot be routed to: an epic that is not open, or a note set aside that is no note. */
export function requireHome(piece: Pick<RoutePiece, 'id' | 'noteIds'>, home: RouteHome, open: readonly OpenEpic[]): void {
  if (home.kind === 'epic' && !open.some((e) => e.chatId === home.chatId)) {
    throw new InvalidInputError(
      `piece "${piece.id}" goes to ${home.chatId}, which is not an open epic of this project` +
        (open.length ? `; the open ones are ${open.map((e) => `${e.chatId} ("${e.name}")`).join(', ')}.` : '; it has none.'),
    )
  }
}

/** Refuse notes that are not open notes of this project, or that two pieces share. */
export function requireNotes(ctx: AppCtx, projectId: string, pieces: readonly RoutePiece[]): void {
  const seen = new Set<string>()
  for (const piece of pieces) {
    for (const id of piece.noteIds ?? []) {
      if (seen.has(id)) throw new InvalidInputError(`note ${id} is in two pieces; route each note once.`)
      seen.add(id)
      const note = getNote(ctx, id)
      if (note.projectId !== projectId) throw new InvalidInputError(`note ${id} is not one of this project's.`)
      if (note.status !== 'open') throw new InvalidInputError(`note ${id} is already handled.`)
    }
  }
}

/** What runcastle tells this chat's agent when the card makes it the epic. */
export function becameEpicLine(name: string): string {
  return tagRuncastlePrompt(
    `The human accepted your routing card: this chat is now the epic "${name}". Carry on as that epic with ` +
      'what they asked; set its icon with name_epic, keeping the name.',
  )
}

/** The note outcome a routed piece leaves on its notes. */
function noteOutcome(home: RouteHome, place: { name?: string; title?: string }): string {
  switch (home.kind) {
    case 'epic':
      return `sent to the epic "${place.name}"`
    case 'quick':
      return `became the quick feature "${place.title}"`
    case 'new':
      return `started the epic "${place.name}"`
    case 'dismiss':
      return 'dismissed'
  }
}

/** Where accepting leaves the human (decision 13): one place, that place; this chat become the epic, it; else a fresh New screen. */
export function routeLanding(routed: readonly RoutedPiece[], becameEpicId: string | null): RouteLanding {
  if (becameEpicId) return { kind: 'chat', chatId: becameEpicId }
  const places = new Set(routed.flatMap((r) => (r.featureId ? [`f:${r.featureId}`] : r.chatId ? [`c:${r.chatId}`] : [])))
  if (places.size !== 1) return { kind: 'new' }
  const [only] = [...places] as [string]
  return only.startsWith('f:') ? { kind: 'feature', featureId: only.slice(2) } : { kind: 'chat', chatId: only.slice(2) }
}

/** Keep a routed New chat out of the lists (decisions 5, 6), with its event so the sidebar reads it at once. */
function hideChat(ctx: AppCtx, chat: SessionRow, why: 'kept' | 'thrown'): void {
  ctx.db.update(sessions).set({ hidden: true }).where(eq(sessions.id, chat.id)).run()
  emitProject(ctx, chat.projectId as string, {
    type: 'session.hidden',
    message: why === 'kept' ? 'the New chat is kept behind its quick feature' : 'the New chat routed its work and is closed',
    data: { sessionId: chat.id, kept: why === 'kept' },
  })
}

/**
 * `thread.route`: accept the open routing card (decisions 5, 6, 11-13). Each
 * piece goes to the home the human picked, or the one proposed: an open epic
 * gets the human's words as their message, a quick feature is created with no
 * epic and its lead started once Accept has answered, a new epic is a new chat seeded with the words (or
 * this chat itself, when it is the only piece not set aside), and notes set
 * aside are dismissed. Routed notes are marked handled. The New chat is then
 * kept hidden behind its quick features, thrown away (hidden, its agent
 * stopped) when it made none and did not become the epic. `launch` is the
 * lead start's test hook.
 */
export async function routeCard(
  ctx: AppCtx,
  input: RouteInput & { auto?: boolean },
  launch: LaunchSessionOptions = {},
): Promise<RouteResult> {
  const chat = threadRow(ctx, input.threadId)
  if (chat.kind !== 'project' || !chat.projectId) throw new GateError('only a New chat routes work.')
  const card = threadView(ctx, chat.id).routing
  if (!card || card.routingId !== input.routingId) {
    throw new GateError('that routing card is no longer open: a newer one replaced it, or it was accepted.')
  }
  // A second accept while the first is still routing would pass the check above too.
  if (accepting.has(card.routingId)) throw new GateError('that routing card is already being accepted.')
  const project = requireProjectById(ctx, chat.projectId)
  const unknown = Object.keys(input.homes).filter((id) => !card.pieces.some((p) => p.id === id))
  if (unknown.length) throw new InvalidInputError(`the card has no piece ${unknown.join(', ')}.`)

  const pieces = card.pieces.map((piece) => ({ piece, home: input.homes[piece.id] ?? piece.home }))
  const open = openEpics(ctx, project.id, chat.id)
  for (const { piece, home } of pieces) requireHome(piece, home, open)
  const quick = pieces.filter((p) => p.home.kind === 'quick')
  requireAnnotatedModels(ctx, project, quick.map((p) => p.piece.model))
  requireNotes(ctx, project.id, card.pieces)
  const kept = pieces.filter((p) => p.home.kind !== 'dismiss')
  const becomes = kept.length === 1 && kept[0]?.home.kind === 'new' ? kept[0] : null
  // New work starts from the branch the card showed, and the project remembers it (decisions 5-7).
  const from = pieces.some((p) => p.home.kind === 'new' || p.home.kind === 'quick') ? await startBranch(ctx, project, input.branch) : undefined

  accepting.add(card.routingId)
  return runAsActor('orchestrator', async () => {
    const routed: RoutedPiece[] = []
    // The quick features made, whose leads start once the reply is on its way (clicks-respond-at-once decision 5).
    const leads: Feature[] = []
    for (const [n, { piece, home }] of pieces.entries()) {
      try {
        const done = await routePiece(ctx, project, chat, piece, home, becomes?.piece === piece, open, from)
        routed.push({ pieceId: piece.id, title: piece.title, home, ...done.place })
        if (done.lead) leads.push(done.lead)
        if (piece.noteIds?.length) markNotes(ctx, piece.noteIds, home, done.outcome)
      } catch (e) {
        launchLeads(ctx, leads, launch)
        // What went stays gone; the rest comes back as a fresh card, so Route again never sends a piece twice.
        if (routed.length) {
          appendThreadEvent(chat.id, { type: 'routing_done', routingId: card.routingId, routed })
          const rest = pieces.slice(n).map(({ piece: p, home: h }) => ({ ...p, home: h }))
          appendThreadEvent(chat.id, { type: 'routing_proposed', routingId: newId('route'), pieces: rest, notes: card.notes })
        }
        throw e
      }
    }
    const landing = routeLanding(routed, becomes ? chat.id : null)
    appendThreadEvent(chat.id, {
      type: 'routing_done',
      routingId: card.routingId,
      routed,
      ...(becomes ? { becameEpic: true } : {}),
      ...(input.auto ? { auto: { landing, notes: card.notes } } : {}),
    })
    if (quick.length) hideChat(ctx, chat, 'kept')
    else if (!becomes) {
      hideChat(ctx, chat, 'thrown')
      await agentHost(ctx).stop(chat.id, 'archived')
    }
    launchLeads(ctx, leads, launch)
    return { landing, routed, notes: card.notes }
  }).finally(() => accepting.delete(card.routingId))
}

/**
 * The branch the card's new work starts from: the one it sent, else the
 * project's own when there is exactly one. Refused when a pick is owed, or the
 * branch is no local branch of the repo. Stored as the project's branch for new
 * work when it is not that already (decision 7: the pick is saved at accept).
 */
async function startBranch(ctx: AppCtx, project: Project, sent: string | undefined): Promise<string> {
  const view = await git.newWorkBranch(project)
  const from = sent?.trim() || view.value
  if (!from) {
    throw new GateError(
      view.gone
        ? `\`${view.gone}\` no longer exists in this repo. Pick the branch this work starts from on the card.`
        : 'Pick the branch this work starts from on the card.',
    )
  }
  if (!(await git.localBranches(project.repoPath)).includes(from)) {
    throw new InvalidInputError(`\`${from}\` is not a branch of this repo. Pick another on the card.`)
  }
  if (view.stored !== from) updateSettings(ctx, { projectId: project.id, key: 'sessionBranch', value: from })
  return from
}

/** The routing cards whose accept is running, by routing id: one accept per card. */
const accepting = new Set<string>()

/**
 * Start each quick feature's lead, one after another, without holding up
 * Accept's answer: the card's results are the features, which exist already,
 * and a launch is the slow part (clicks-respond-at-once decision 5). A lead that
 * does not launch is logged, as it always was. Started inside the accept's
 * actor scope, so the launches still act as the orchestrator.
 */
function launchLeads(ctx: AppCtx, leads: readonly Feature[], launch: LaunchSessionOptions): void {
  if (leads.length === 0) return
  void (async () => {
    for (const feature of leads) {
      try {
        await launchLeadByLevel(ctx, feature, launch)
      } catch (e) {
        console.error(`routing: ${feature.slug}'s lead did not launch`, e)
      }
    }
  })()
}

/** Send one piece to its home: where it went, and the outcome its notes keep. */
async function routePiece(
  ctx: AppCtx,
  project: Project,
  chat: SessionRow,
  piece: RoutePiece,
  home: RouteHome,
  becomesThisChat: boolean,
  open: readonly OpenEpic[],
  from: string | undefined,
): Promise<{
  place: Pick<RoutedPiece, 'chatId' | 'featureId'>
  outcome: { name?: string; title?: string; featureId?: string }
  /** A quick feature whose lead is still to start. */
  lead?: Feature
}> {
  const host = agentHost(ctx)
  switch (home.kind) {
    case 'epic': {
      // The human's own words, as their message: it starts that epic's agent (decision 5).
      await host.prompt(home.chatId, { text: piece.words }, { source: 'human' })
      return { place: { chatId: home.chatId }, outcome: { name: open.find((e) => e.chatId === home.chatId)?.name } }
    }
    case 'quick': {
      const feature = await createFeature(ctx, {
        projectId: project.id,
        title: piece.title,
        oneLiner: piece.oneLiner,
        brief: piece.brief,
        startedInThreadId: chat.id,
        ...(from ? { baseBranch: from } : {}),
        ...(piece.model ? { model: piece.model } : {}),
        ...(piece.effort ? { effort: piece.effort } : {}),
      })
      // The New chat shows what it made, as `create_feature` records it (`recordFeatureAction`).
      appendThreadEvent(chat.id, { type: 'feature_acted', featureId: feature.id, title: feature.title, action: 'created' })
      return { place: { featureId: feature.id }, outcome: { title: feature.title, featureId: feature.id }, lead: feature }
    }
    case 'new': {
      const name = piece.epicName.replace(/\s+/g, ' ').trim()
      if (becomesThisChat) {
        const named = writeEpicName(chat.id, name)
        const shown = named.named ? named.name : named.humanName
        // The chat is the epic now: its own branch, and its own folder on it (an-epic-has-its-own-branch decision 1).
        await becomeEpic(ctx, project, chat.id, () => host.stop(chat.id, 'idle'), from)
        await host.prompt(chat.id, { text: becameEpicLine(shown) }, { source: 'runcastle', display: { summary: `Became the epic "${shown}"` } })
        return { place: { chatId: chat.id }, outcome: { name: shown } }
      }
      const row = await createProjectThread(ctx, project)
      writeEpicName(row.id, name)
      await becomeEpic(ctx, project, row.id, async () => {}, from)
      const summary = openingSummary(row)
      await host.prompt(
        row.id,
        { text: routedEpicOpening(row, name) },
        { source: 'runcastle', hold: true, ...(summary ? { display: { summary } } : {}) },
      )
      await host.prompt(row.id, { text: piece.words }, { source: 'human' })
      return { place: { chatId: row.id }, outcome: { name } }
    }
    case 'dismiss':
      return { place: {}, outcome: {} }
  }
}

/** Mark a piece's notes handled: set aside, or with where they went and the feature they became. */
function markNotes(
  ctx: AppCtx,
  noteIds: string[],
  home: RouteHome,
  outcome: { name?: string; title?: string; featureId?: string },
): void {
  if (home.kind === 'dismiss') {
    for (const id of noteIds) dismissNote(ctx, id)
    return
  }
  triageNotes(ctx, noteIds, noteOutcome(home, outcome), outcome.featureId)
}

// ---- a one-piece routing starts without a click (a-one-piece-routing-starts-without-a-click) ----

/**
 * Whether a card starts by itself (decisions 1, 2, 4, 5, 7): never a notes
 * card; every piece to one home (one piece, or all to the same open epic); and
 * when that home is new work, the project's remembered branch still exists, so
 * runcastle never picks a branch for the human (ADR-0026).
 */
export function startsByItself(project: Project, pieces: readonly RoutePiece[], notes: boolean): boolean {
  if (notes || pieces.length === 0) return false
  const homes = new Set(pieces.map((p) => (p.home.kind === 'epic' ? `epic:${p.home.chatId}` : p.home.kind)))
  const [first] = pieces
  if (homes.size !== 1 || !first) return false
  if (first.home.kind === 'dismiss') return false
  if (first.home.kind === 'epic') return true
  // Two quick pieces are two features, two new epics two chats: more than one home.
  if (pieces.length !== 1) return false
  const stored = project.sessionBranch?.trim()
  return !!stored && hasLocalBranch(project.repoPath, stored)
}

/** Whether the repo has `branch` as a local branch: a quick check, so `propose_routing` stays synchronous. */
function hasLocalBranch(repoPath: string, branch: string): boolean {
  try {
    execFileSync('git', ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], { cwd: repoPath, stdio: 'ignore', windowsHide: true })
    return true
  } catch {
    return false
  }
}

/**
 * The New chat's turn ended with a card that starts by itself open: accept it
 * as the click would (decision 3: the human lands where the work went). A
 * turn the human stopped, or an accept that fails, puts the same pieces back as
 * an ordinary card, so nothing is lost and the click decides.
 */
export async function autoRouteAtTurnEnd(
  ctx: AppCtx,
  row: SessionRow,
  cancelled: boolean,
  launch: LaunchSessionOptions = {},
): Promise<RouteResult | null> {
  if (row.kind !== 'project') return null
  const card = threadView(ctx, row.id).routing
  if (!card?.auto) return null
  if (!cancelled) {
    try {
      return await routeCard(ctx, { threadId: row.id, routingId: card.routingId, homes: {}, auto: true }, launch)
    } catch (e) {
      console.error(`routing: ${row.id}'s card did not start by itself`, e)
    }
  }
  // routeCard puts what it could not route back as a fresh card itself; only a card still open and marked comes back unmarked.
  const now = threadView(ctx, row.id).routing
  if (now?.auto) {
    appendThreadEvent(row.id, { type: 'routing_proposed', routingId: newId('route'), pieces: now.pieces, notes: now.notes })
  }
  return null
}

/**
 * At boot: a card left marked to start by itself whose turn already ended (the
 * last server stopped before it routed, or mid-turn) would read "Starting…"
 * for good, so it comes back as an ordinary card that waits for the click.
 */
export function unmarkStrandedAutoCards(ctx: AppCtx): number {
  const rows = ctx.db.select().from(sessions).where(eq(sessions.kind, 'project')).all()
  let n = 0
  for (const row of rows) {
    if (row.hidden || !hasThreadLog(row.id)) continue
    const card = threadView(ctx, row.id).routing
    if (!card?.auto) continue
    appendThreadEvent(row.id, { type: 'routing_proposed', routingId: newId('route'), pieces: card.pieces, notes: card.notes })
    n++
  }
  return n
}
