import { newId, type RoutePiece, type SessionRow } from '@runcastle/core'
import type { AppCtx } from '../db/types'
import { GateError, InvalidInputError } from '../errors'
import { requireAnnotatedModels } from '../services/model-settings'
import { requireProjectById } from '../services/repo'
import { isEpic } from '../services/epic-branch'
import { openEpics } from '../services/new-work'
import { requireHome, requireNotes, startsByItself } from '../services/routing'
import { EPIC_NAME_MAX } from '../threads/epic-name'
import { seedFromTranscript } from '../threads/read'
import { appendThreadEvent } from '../threads/types'
import { requireOrchestratorSession } from './orchestrator-tools'

/**
 * `propose_routing` (new-work-finds-its-own-home decision 11): the New chat's
 * routing card. Kept apart from the routing service, which the tRPC router
 * imports, so the web's type graph never reaches the MCP server's.
 */

/** What `propose_routing` takes. */
export interface ProposeRoutingInput {
  pieces: RoutePiece[]
  notes?: boolean
}

/** What `propose_routing` tells the agent. */
export const ROUTING_SHOWN =
  'The routing card is shown: the human accepts it, or changes a row’s home first. End your turn here.'

/** What `propose_routing` tells the agent when the card starts by itself (a-one-piece-routing-starts-without-a-click). */
export const ROUTING_STARTS =
  'The work goes to one home, so it starts by itself when your turn ends, with no click. End your turn here.'

/**
 * `propose_routing`: show the routing card in this New chat (decision 11). A
 * newer card replaces the open one. Refused once the chat is an epic, for a
 * home that is no open epic of this project, a quick piece's model with no
 * note, or a note that is not open; with `notes`, every piece routes notes.
 * A card with one home starts by itself when the turn ends (`startsByItself`).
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
  const notes = input.notes === true
  const auto = startsByItself(project, pieces, notes)
  seedFromTranscript(ctx, session.id)
  appendThreadEvent(session.id, { type: 'routing_proposed', routingId: newId('route'), pieces, notes, ...(auto ? { auto: true } : {}) })
  return auto ? ROUTING_STARTS : ROUTING_SHOWN
}

