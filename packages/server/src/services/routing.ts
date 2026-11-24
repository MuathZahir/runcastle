import {
  newId,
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
import { landProjectBranchNow } from '../launcher/sessions'
import { recordFeatureAction, requireOrchestratorSession } from '../mcp/orchestrator-tools'
import { givenNames } from '../threads/naming'
import { EPIC_NAME_MAX, writeEpicName } from '../threads/epic-name'
import { listThreads, seedFromTranscript, threadRow, threadView } from '../threads/read'
import { agentHost, appendThreadEvent, readThreadEvents } from '../threads/types'
import { emitProject, runAsActor } from './events'
import { createFeature } from './features'
import { launchLeadByLevel } from './lead-start'
import { tagRuncastlePrompt } from './lead-prompt'
import { requireAnnotatedModels } from './model-settings'
import { dismissNote, getNote, triageNotes } from './project-notes'
import { requireProjectById } from './repo'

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
 * listed project chat with a name, the orchestrator's or the human's. Closing
 * epics is not built yet, so every named epic is open.
 */
export function openEpics(ctx: AppCtx, projectId: string, except?: string): OpenEpic[] {
  const named = listThreads(ctx, { projectId }).filter(
    (t) => t.role === 'project' && t.id !== except && (t.epicNamed || t.humanNamed),
  )
  if (named.length === 0) return []
  const owned = ctx.db
    .select({ chatId: features.chatId, title: features.title, status: features.status })
    .from(features)
    .where(inArray(features.chatId, named.map((t) => t.id)))
    .all()
  return named.map((t) => ({
    chatId: t.id,
    name: t.title,
    features: owned.filter((f) => f.chatId === t.id && f.status !== 'archived').map((f) => f.title),
  }))
}

/** Whether the chat is an epic already: named by its orchestrator, or holding features. */
function isEpic(ctx: AppCtx, chatId: string): boolean {
  if (givenNames(readThreadEvents(chatId)).epicName !== undefined) return true
  return ctx.db.select({ id: features.id }).from(features).where(eq(features.chatId, chatId)).limit(1).get() !== undefined
}

/** Refuse a piece's home that cannot be routed to: an epic that is not open, or a note set aside that is no note. */
function requireHome(piece: Pick<RoutePiece, 'id' | 'noteIds'>, home: RouteHome, open: readonly OpenEpic[]): void {
  if (home.kind === 'epic' && !open.some((e) => e.chatId === home.chatId)) {
    throw new InvalidInputError(
      `piece "${piece.id}" goes to ${home.chatId}, which is not an open epic of this project` +
        (open.length ? `; the open ones are ${open.map((e) => `${e.chatId} ("${e.name}")`).join(', ')}.` : '; it has none.'),
    )
  }
}

/** Refuse notes that are not open notes of this project, or that two pieces share. */
function requireNotes(ctx: AppCtx, projectId: string, pieces: readonly RoutePiece[]): void {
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

/** What `propose_routing` takes. */
export interface ProposeRoutingInput {
  pieces: RoutePiece[]
  notes?: boolean
}

/** What `propose_routing` tells the agent. */
export const ROUTING_SHOWN =
  'The routing card is shown: the human accepts it, or changes a row’s home first. End your turn here.'

/**
 * `propose_routing`: show the routing card in this New chat (decision 11). A
 * newer card replaces the open one. Refused once the chat is an epic, for a
 * home that is no open epic of this project, a quick piece's model with no
 * note, or a note that is not open; with `notes`, every piece routes notes.
 */
export function toolProposeRouting(ctx: AppCtx, session: SessionRow, input: ProposeRoutingInput): string {
  const projectId = requireOrchestratorSession(ctx, session)
  if (isEpic(ctx, session.id)) {
    throw new GateError(
      'this chat is an epic already, so it routes nothing. Carry on as the epic; work that does not fit it ' +
        'goes out by a New link: [label](new:<encodeURIComponent(words)>).',
    )
  }
  const pieces = input.pieces
  if (pieces.length === 0) throw new InvalidInputError('propose at least one piece.')
  const ids = new Set(pieces.map((p) => p.id))
  if (ids.size !== pieces.length) throw new InvalidInputError('two pieces share an id; give each its own.')
  const open = openEpics(ctx, projectId, session.id)
  for (const piece of pieces) requireHome(piece, piece.home, open)
  for (const piece of pieces) {
    if (piece.epicName.trim().length > EPIC_NAME_MAX) {
      throw new InvalidInputError(`piece "${piece.id}": an epic's name is at most ${EPIC_NAME_MAX} characters. Use 1–3 words.`)
    }
  }
  const project = requireProjectById(ctx, projectId)
  requireAnnotatedModels(ctx, project, pieces.filter((p) => p.home.kind === 'quick').map((p) => p.model))
  if (input.notes) {
    const bare = pieces.find((p) => !p.noteIds?.length)
    if (bare) throw new InvalidInputError(`piece "${bare.id}" routes no note; with \`notes: true\` each piece carries its noteIds.`)
  }
  requireNotes(ctx, projectId, pieces)
  seedFromTranscript(ctx, session.id)
  appendThreadEvent(session.id, { type: 'routing_proposed', routingId: newId('route'), pieces, notes: input.notes === true })
  return ROUTING_SHOWN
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
 * epic and its lead started, a new epic is a new chat seeded with the words (or
 * this chat itself, when it is the only piece not set aside), and notes set
 * aside are dismissed. Routed notes are marked handled. The New chat is then
 * kept hidden behind its quick features, thrown away (hidden, its agent
 * stopped) when it made none and did not become the epic. `launch` is the
 * lead start's test hook.
 */
export async function routeCard(ctx: AppCtx, input: RouteInput, launch: LaunchSessionOptions = {}): Promise<RouteResult> {
  const chat = threadRow(ctx, input.threadId)
  if (chat.kind !== 'project' || !chat.projectId) throw new GateError('only a New chat routes work.')
  const card = threadView(ctx, chat.id).routing
  if (!card || card.routingId !== input.routingId) {
    throw new GateError('that routing card is no longer open: a newer one replaced it, or it was accepted.')
  }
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

  return runAsActor('orchestrator', async () => {
    if (quick.length) await landFirst(ctx, project, chat, quick.map((p) => p.piece.title))
    const routed: RoutedPiece[] = []
    for (const { piece, home } of pieces) {
      const done = await routePiece(ctx, project, chat, piece, home, becomes?.piece === piece, open, launch)
      routed.push({ pieceId: piece.id, title: piece.title, home, ...done.place })
      if (piece.noteIds?.length) markNotes(ctx, piece.noteIds, home, done.outcome)
    }
    appendThreadEvent(chat.id, {
      type: 'routing_done',
      routingId: card.routingId,
      routed,
      ...(becomes ? { becameEpic: true } : {}),
    })
    if (quick.length) hideChat(ctx, chat, 'kept')
    else if (!becomes) {
      hideChat(ctx, chat, 'thrown')
      await agentHost(ctx).stop(chat.id, 'archived')
    }
    return { landing: routeLanding(routed, becomes ? chat.id : null), routed, notes: card.notes }
  })
}

/** The New chat's own commits land before a quick feature is cut, as `create_feature`'s do. */
async function landFirst(ctx: AppCtx, project: Project, chat: SessionRow, titles: string[]): Promise<void> {
  const landing = await landProjectBranchNow(ctx, project, chat.id)
  if (!landing.ok) {
    throw new GateError(`this chat's commits could not land first, so nothing was routed (${titles.join(', ')}): ${landing.reason}`)
  }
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
  launch: LaunchSessionOptions,
): Promise<{ place: Pick<RoutedPiece, 'chatId' | 'featureId'>; outcome: { name?: string; title?: string; featureId?: string } }> {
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
        ...(piece.model ? { model: piece.model } : {}),
        ...(piece.effort ? { effort: piece.effort } : {}),
      })
      recordFeatureAction(ctx, chat, feature.id, 'created')
      try {
        await launchLeadByLevel(ctx, feature, launch)
      } catch (e) {
        console.error(`routing: ${feature.slug}'s lead did not launch`, e)
      }
      return { place: { featureId: feature.id }, outcome: { title: feature.title, featureId: feature.id } }
    }
    case 'new': {
      const name = piece.epicName.replace(/\s+/g, ' ').trim()
      if (becomesThisChat) {
        const named = writeEpicName(chat.id, name)
        const shown = named.named ? named.name : named.humanName
        await host.prompt(chat.id, { text: becameEpicLine(shown) }, { source: 'runcastle', display: { summary: `Became the epic "${shown}"` } })
        return { place: { chatId: chat.id }, outcome: { name: shown } }
      }
      const row = await createProjectThread(ctx, project)
      writeEpicName(row.id, name)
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
