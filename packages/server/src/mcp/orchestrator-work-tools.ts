import type { SessionRow } from '@runcastle/core'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import * as z from 'zod'
import type { AppCtx } from '../db/types'
import { deleteFeature } from '../services/features'
import { setNewWorkBranch } from '../services/orchestrator-branch'
import { epicProgress, openNewEpic, requireOrchestrator, sendWorkToEpic } from '../services/orchestrator-work'
import { EPIC_NAME_MAX } from '../threads/epic-name'
import { seedFromTranscript } from '../threads/read'
import { appendThreadEvent } from '../threads/types'
import { registrar, requireActableFeature, requireOrchestratorSession, orchestratorTool, type ResolveSession } from './orchestrator-tools'

/**
 * The tools only the project's one lasting orchestrator has
 * (one-lasting-orchestrator-chat decisions 2, 5, 9): handing the human's words
 * to an epic, open or new, looking up how one is going, settling the branch
 * for new work, and deleting what it started itself.
 */

/** The calling session, live and the orchestrator. */
function requireCaller(ctx: AppCtx, session: SessionRow): SessionRow {
  requireOrchestratorSession(ctx, session)
  requireOrchestrator(session)
  return session
}

/** `send_to_epic`: the human's words to an open epic, as their message. */
export const toolSendToEpic = orchestratorTool(
  async (ctx: AppCtx, session: SessionRow, input: { epic: string; words: string; added?: string; noteIds?: string[] }) =>
    sendWorkToEpic(ctx, requireCaller(ctx, session), input),
)

/** `open_epic`: a new epic whose first message is the human's words. */
export const toolOpenEpic = orchestratorTool(
  async (ctx: AppCtx, session: SessionRow, input: { name: string; words: string; added?: string; noteIds?: string[] }) =>
    openNewEpic(ctx, requireCaller(ctx, session), input),
)

/** `read_epic`: how an epic is going. */
export function toolReadEpic(ctx: AppCtx, session: SessionRow, input: { epic: string }) {
  return epicProgress(ctx, requireCaller(ctx, session), input.epic)
}

/** `set_new_work_branch`: save the branch the human picked in the chat. */
export const toolSetNewWorkBranch = orchestratorTool(
  async (ctx: AppCtx, session: SessionRow, input: { branch: string }) => ({
    newWorkStartsFrom: await setNewWorkBranch(ctx, requireCaller(ctx, session), input.branch),
  }),
)

/** `delete_feature`: delete a quick feature or draft the orchestrator started, for good. */
export const toolDeleteFeature = orchestratorTool(
  async (ctx: AppCtx, session: SessionRow, input: { slug: string }): Promise<{ deleted: string }> => {
    const feature = requireActableFeature(ctx, requireCaller(ctx, session), input.slug, 'delete')
    const { slug } = await deleteFeature(ctx, feature.id)
    seedFromTranscript(ctx, session.id)
    appendThreadEvent(session.id, { type: 'notice', text: `Deleted “${feature.title}”.` })
    return { deleted: slug }
  },
)

const WORDS = z
  .string()
  .min(1)
  .describe('The human’s words, copied exactly from this chat or a note; a blank line between passages.')
const ADDED = z.string().optional().describe('What you add, if anything: delivered as from you, not the human.')
const NOTE_IDS = z.array(z.string().min(1)).optional().describe('The notes this work comes from: marked with where they went.')
const EPIC = z.string().min(1).describe('The epic’s chat id, from get_project_context’s openEpics.')

export function registerOrchestratorWorkTools(server: McpServer, wants: (tool: string) => boolean, resolve: ResolveSession): void {
  const acting = registrar(server, wants, resolve)

  acting(
    'send_to_epic',
    {
      title: 'Send work to an epic',
      description:
        'Give new work to an open epic it belongs to: the human’s own words arrive there as their message and start its ' +
        'agent. Words they did not write are refused. Returns the `link` for your reply. You do not follow it up.',
      inputSchema: { epic: EPIC, words: WORDS, added: ADDED, noteIds: NOTE_IDS },
    },
    toolSendToEpic,
  )

  acting(
    'open_epic',
    {
      title: 'Open an epic',
      description:
        'Open a new epic for big work, with its own chat and branch; the human’s own words are its first message and ' +
        'start its agent. Words they did not write are refused, and so is a start while no branch is settled. Returns ' +
        'the `link` for your reply. You do not follow it up.',
      inputSchema: {
        name: z.string().describe(`1–3 words, Title Case, a noun phrase; at most ${EPIC_NAME_MAX} characters.`),
        words: WORDS,
        added: ADDED,
        noteIds: NOTE_IDS,
      },
    },
    toolOpenEpic,
  )

  acting(
    'read_epic',
    {
      title: 'See how an epic is going',
      description:
        'An epic of this project now: open or completed, working or waiting on the human and for what, each feature’s ' +
        'state, and the end of its chat. For one of its features, use read_feature_chat.',
      inputSchema: { epic: z.string().min(1).describe('The epic’s chat id; a completed epic’s works too.') },
    },
    toolReadEpic,
  )

  acting(
    'set_new_work_branch',
    {
      title: 'Settle the branch for new work',
      description:
        'Save the branch new epics and quick features start from, when the human picked it in this chat or asked to ' +
        'change it. Never pick it yourself: ask with push_question, titled "Pick a branch", the likely branches as its options. Then start ' +
        'the work that waited.',
      inputSchema: { branch: z.string().min(1).describe('The branch the human named.') },
    },
    toolSetNewWorkBranch,
  )

  acting(
    'delete_feature',
    {
      title: 'Delete a feature you started',
      description:
        'Delete a quick feature or draft you started, with its branch and chat, for good. Only when the human asked to ' +
        'delete it; to set a draft aside, use archive_draft. Refused once merged.',
      inputSchema: { slug: z.string().min(1).describe('The slug of the feature.') },
    },
    toolDeleteFeature,
  )
}
