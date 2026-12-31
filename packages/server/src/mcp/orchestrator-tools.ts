import {
  EffortLevel,
  EPIC_ICON_IDS,
  type EpicIconId,
  type Feature,
  type FeatureAction,
  type Involvement,
  InvolvementSchema,
  isEpicIconId,
  type SessionRow,
  startPurposeFor,
} from '@runcastle/core'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { and, eq, ne } from 'drizzle-orm'
import * as z from 'zod'
import { features } from '../db/schema'
import type { AppCtx } from '../db/types'
import { GateError, InvalidInputError } from '../errors'
import type { LaunchSessionOptions } from '../launcher/launcher'
import { activeSessionsForFeature } from '../launcher/sessions'
import { type EpicAction, requireMayAct } from '../services/epic-acts'
import { offerCloseEpic } from '../services/epic-close'
import { type EpicParked, type EpicSibling, epicSiblingsInProgress } from '../services/epic-siblings'
import { joinEpic } from '../services/epic-take'
import { emit, runAsActor } from '../services/events'
import { blocksOf } from '../services/dependencies'
import { archiveFeature, type DraftEdit, editDraft, startDraft, unarchiveFeature } from '../services/features'
import { setInvolvement, setOpenInvolvement } from '../services/involvement'
import { launchLeadByLevel } from '../services/lead-start'
import { type MergeFlowResult, mergeFeatureFlow } from '../services/merge'
import { featureLink, STARTING_NOTE, startQuick } from '../services/orchestrator-work'
import { setProjectIcon } from '../services/project-icon'
import { getFeatureRow, projectForFeature, rowToFeature } from '../services/repo'
import { writeEpicIcon } from '../threads/epic-look'
import { EPIC_NAME_MAX, writeEpicName } from '../threads/epic-name'
import { appendThreadEvent } from '../threads/log'
import { reviveIfRunning } from '../threads/revive'
import { seedFromTranscript } from '../threads/read'
import type { HeaderCarrier } from './server'

/**
 * The orchestrator's tools (`one-orchestrator-no-mode`): every orchestrator
 * is the orchestrator. What it may act on is drawn by its instructions (decision
 * 2), and by one server rule (`autopilot-retires` decision 12): every acting
 * tool goes through {@link requireActableFeature}, so an epic starts, messages,
 * sets dependencies and levels of and merges only its own features, and edits or
 * archives one only while it is a draft. Beyond that each tool refuses what its service already
 * refuses, with a sentence saying why, as the human's buttons do.
 */

/** The caller of a session tool, or null when the request names no session. */
export type ResolveSession = (
  extra: HeaderCarrier,
) => Promise<{ ctx: AppCtx; session: SessionRow } | null>

/** What a process the host does not run hears when it calls an orchestrator tool (the-orchestrator-is-never-locked-out decision 4). */
export const NOT_THE_RUNNING_CHAT =
  'this process is not the orchestrator chat runcastle is running (it was stopped or replaced), so it cannot act. ' +
  'End your turn here: the open orchestrator chat carries on.'

/**
 * Refuse unless `session` is an orchestrator chat that is open; its project's
 * id. A row that says ended while the agent host runs its process is alive and
 * goes back to live (the-orchestrator-is-never-locked-out decision 2): only a
 * process the host does not run is refused.
 */
export function requireOrchestratorSession(ctx: AppCtx, session: SessionRow): string {
  if (session.kind !== 'project' || !session.projectId) {
    throw new GateError('only the orchestrator may do this: the orchestrator.')
  }
  if (session.status === 'ended' && !reviveIfRunning(ctx, session, 'tool call')) {
    throw new GateError(NOT_THE_RUNNING_CHAT)
  }
  return session.projectId
}

/** The feature `slug` names in `projectId`, or a refusal naming it. */
function featureBySlug(ctx: AppCtx, projectId: string, slug: string): Feature {
  const row = ctx.db
    .select()
    .from(features)
    .where(and(eq(features.projectId, projectId), eq(features.slug, slug)))
    .get()
  if (!row) throw new GateError(`there is no feature \`${slug}\` in this project.`)
  return rowToFeature(row)
}

/** {@link requireOrchestratorSession}, and the feature `slug` names in its project. */
export function requireProjectFeature(ctx: AppCtx, session: SessionRow, slug: string): Feature {
  return featureBySlug(ctx, requireOrchestratorSession(ctx, session), slug)
}

/**
 * {@link requireProjectFeature}, for a tool that does `action` to it: the
 * calling epic must be allowed to (`mayAct`): only its own features, and a
 * edit or an archive only on a draft.
 */
export function requireActableFeature(ctx: AppCtx, session: SessionRow, slug: string, action: EpicAction): Feature {
  return requireMayAct(ctx, session.id, requireProjectFeature(ctx, session, slug), action)
}

/**
 * Run a tool handler as the orchestrator: every event it emits carries
 * `data.actor: 'orchestrator'`, so the notifier does not repeat back what the
 * orchestrator's own call just caused and answered.
 */
export function orchestratorTool<A extends unknown[], R>(
  handler: (...args: A) => R,
): (...args: A) => R {
  return (...args) => runAsActor('orchestrator', () => handler(...args))
}

/**
 * Record in the calling chat's log that a tool changed a feature, so the chat
 * shows it as a row of the turn's features card. Called once the change landed:
 * a refused or failed call never reaches it. The title is the feature's now.
 * Only tools that change something call it, so it is also where the
 * orchestrator answers the lead's outstanding handback (the-status-tells-the-
 * truth decision 7); a tool that only reads leaves the handback standing.
 */
export function recordFeatureAction(
  ctx: AppCtx,
  session: SessionRow,
  featureId: string,
  action: FeatureAction,
  extra: { quote?: string; into?: string } = {},
): void {
  seedFromTranscript(ctx, session.id)
  appendThreadEvent(session.id, {
    type: 'feature_acted',
    featureId,
    title: getFeatureRow(ctx, featureId).title,
    action,
    ...extra,
  })
}

/** What `name_epic` applied: each of the name and the icon, or the human's own that it kept. */
export interface EpicNameResult {
  name: string
  /** False when the human renamed the chat: `name` is theirs, kept. */
  nameApplied: boolean
  icon: EpicIconId | null
  /** False when the human picked the icon: `icon` is theirs, kept. */
  iconApplied: boolean
  /** In words, what was applied and what was kept. */
  note: string
}

/**
 * Name this chat's epic and pick its icon (orchestrator-chats-become-epics
 * decision 12; epics-that-look-alive decision 1): the name trimmed, non-empty,
 * at most {@link EPIC_NAME_MAX} characters; the icon one of the curated ids.
 * Each applies unless the human set its own — the name after a rename, the
 * icon after a pick — and the other still applies. Refused, with nothing
 * changed, only when the human set both.
 */
export function toolNameEpic(ctx: AppCtx, session: SessionRow, input: { name: string; icon: string }): EpicNameResult {
  requireOrchestratorSession(ctx, session)
  const name = input.name.replace(/\s+/g, ' ').trim()
  if (!name) throw new InvalidInputError('name the epic: the name is empty.')
  if (name.length > EPIC_NAME_MAX) {
    throw new InvalidInputError(`an epic's name is at most ${EPIC_NAME_MAX} characters; "${name}" has ${name.length}. Use 1–3 words.`)
  }
  if (!isEpicIconId(input.icon)) {
    throw new InvalidInputError(`"${input.icon}" is not an epic icon; pick one of: ${EPIC_ICON_IDS.join(', ')}.`)
  }
  seedFromTranscript(ctx, session.id)
  const named = writeEpicName(session.id, name)
  const iconed = writeEpicIcon(ctx, session.id, input.icon)
  if (!named.named && !iconed.applied) {
    throw new GateError(`The human named this chat "${named.humanName}" and picked its icon; keep both.`)
  }
  const icon = iconed.applied ? input.icon : iconed.humanIcon
  const note = !named.named
    ? `Icon set. The human named this chat "${named.humanName}"; keep it.`
    : !iconed.applied
      ? 'Named. The human picked this epic’s icon; keep it.'
      : 'Named, and the icon set.'
  return { name: named.named ? named.name : named.humanName, nameApplied: named.named, icon, iconApplied: iconed.applied, note }
}

/**
 * Save the icon this project's agent drew from its logo, or note that the repo
 * has no logo (projects-show-their-own-logo). The drawing is checked before it
 * is stored; a refusal says what to fix.
 */
export function toolSetProjectIcon(
  ctx: AppCtx,
  session: SessionRow,
  input: { svg?: string; drawnFrom?: string },
): { note: string } {
  requireOrchestratorSession(ctx, session)
  if (!session.projectId) throw new GateError('This chat belongs to no project.')
  const { icon } = setProjectIcon(ctx, session.projectId, input)
  if (input.svg !== undefined) return { note: 'Saved. The project’s tile shows it now.' }
  return { note: icon?.svg ? 'The project already has an icon; it was left alone.' : 'Noted: no logo. The tile keeps its letters.' }
}

/** What `offer_close_epic` did: when the card went up, and what the agent tells the human. */
export interface OfferCloseResult {
  offeredAt: number
  /** The epic's parked features, when it has any: not built. */
  notBuilt?: EpicParked[]
  note: string
}

/**
 * Offer the human to complete this chat's epic (close-and-delete-epics decision
 * 8; an-epic-has-its-own-branch decision 13): runcastle draws the Complete card
 * at the end of the chat. Refused while the epic is completed or one of its
 * features is in progress. Parked features are named back to the agent, which
 * tells the human.
 */
export function toolOfferCloseEpic(ctx: AppCtx, session: SessionRow): OfferCloseResult {
  requireOrchestratorSession(ctx, session)
  const { offeredAt, notBuilt } = offerCloseEpic(ctx, session.id)
  const card = 'The Complete card is up at the end of this chat. Do not repeat what it says'
  if (notBuilt.length === 0) return { offeredAt, note: `${card}; end your turn.` }
  return {
    offeredAt,
    notBuilt,
    note:
      `${card}. This epic still has parked features that are NOT built (notBuilt): ` +
      'name each to the human in your reply and say Complete would leave them unbuilt, then end your turn.',
  }
}

/** What `start_feature` did: the feature as it is now, and its lead's chat. */
export interface StartFeatureResult extends Pick<Feature, 'slug' | 'status' | 'baseBranch'> {
  /** The lead's chat thread the start launched; absent while the lasting orchestrator's start runs behind the answer. */
  sessionId?: string
  /** For the lasting orchestrator's reply. */
  link?: string
  /** Set while the start runs on behind the answer. */
  note?: string
  /** How the lead started: `asksFirst` at "Everything", `plansAlone` below it. */
  lead: 'asksFirst' | 'plansAlone'
}

/**
 * Start a feature and launch its lead as its level says (`autopilot-retires`
 * decision 4): a draft is cut first, as Start does, from the epic's own
 * branch, which holds the epic's commits (an-epic-has-its-own-branch decision 2). A started
 * feature whose lead is not running just launches; one whose lead runs is
 * refused, pointing at `send_to_feature`.
 */
export const toolStartFeature = orchestratorTool(
  async (
    ctx: AppCtx,
    session: SessionRow,
    input: { slug: string; baseBranch?: string },
    launch: LaunchSessionOptions = {},
  ): Promise<StartFeatureResult> => {
    const feature = requireActableFeature(ctx, session, input.slug, 'start')
    if (feature.status === 'shipped') {
      throw new GateError(`\`${feature.slug}\` has shipped, so there is nothing to start.`)
    }
    if (feature.status === 'draft' && session.orchestrator) {
      const { branchedFrom } = await startQuick(ctx, session, feature, launch)
      recordFeatureAction(ctx, session, feature.id, 'started')
      return {
        slug: feature.slug,
        status: feature.status,
        baseBranch: branchedFrom,
        link: featureLink(feature.slug),
        note: STARTING_NOTE,
        lead: startPurposeFor(feature.involvement) ? 'plansAlone' : 'asksFirst',
      }
    }
    if (feature.status === 'draft') {
      await startDraft(ctx, feature.id, { baseBranch: input.baseBranch })
    } else if (activeSessionsForFeature(ctx, feature.id).some((s) => s.kind === 'chat')) {
      throw new GateError(
        `\`${feature.slug}\` has started and its lead is running, so there is nothing to start: ` +
          'tell it what you need with send_to_feature.',
      )
    }
    const started = getFeatureRow(ctx, feature.id)
    const { sessionId } = await launchLeadByLevel(ctx, started, launch)
    recordFeatureAction(ctx, session, feature.id, 'started')
    return {
      slug: started.slug,
      status: started.status,
      baseBranch: started.baseBranch,
      sessionId,
      ...(session.orchestrator ? { link: featureLink(started.slug) } : {}),
      lead: startPurposeFor(started.involvement) ? 'plansAlone' : 'asksFirst',
    }
  },
)

/** What `take_feature` answers: the feature as it is now its epic's. */
export interface TakeFeatureResult {
  slug: string
  status: Feature['status']
  /** Its base branch: null on a draft, which is cut from the epic's branch when it starts. */
  baseBranch: string | null
}

/**
 * Take a feature that belongs to no epic, when the human asked
 * (`an-epic-can-take-a-feature-that-has-no-epic`): it becomes this epic's,
 * through the same {@link joinEpic} as the human's "Move to an epic". A draft
 * is then the epic's in full; a started feature keeps its base branch.
 */
export const toolTakeFeature = orchestratorTool(
  (ctx: AppCtx, session: SessionRow, input: { slug: string }): TakeFeatureResult => {
    const found = requireProjectFeature(ctx, session, input.slug)
    const { feature } = joinEpic(ctx, found.id, session.id, 'orchestrator')
    recordFeatureAction(ctx, session, feature.id, 'taken')
    return { slug: feature.slug, status: feature.status, baseBranch: feature.baseBranch ?? null }
  },
)

/**
 * Merge through runcastle, as Merge does: the outcome doc, the shipped state
 * and the worktree clean-up all happen. A conflict comes back with its files so
 * the orchestrator can resolve it in the worktree and merge again (decision 8).
 *
 * A clean merge answers with the feature's epic's other features in progress
 * (`the-epic-hears-when-its-features-merge` decision 9), so the epic checks fit
 * in this turn. The merge still wakes it with the merge line, as every merge of
 * one of its features does (`autopilot-retires` decision 2).
 */
export const toolMergeFeature = orchestratorTool(
  async (
    ctx: AppCtx,
    session: SessionRow,
    input: { slug: string },
  ): Promise<MergeFlowResult & { inProgress?: EpicSibling[] }> => {
    const feature = requireActableFeature(ctx, session, input.slug, 'merge')
    const merged = await mergeFeatureFlow(ctx, feature.id, { by: session.id })
    if (!merged.ok || merged.conflict) return merged
    recordFeatureAction(ctx, session, feature.id, 'merged', { into: merged.base })
    // Only the epic's own feature merges here, so the epic checks fit with its own list.
    return { ...merged, inProgress: epicSiblingsInProgress(ctx, getFeatureRow(ctx, feature.id)) }
  },
)

/**
 * The parts a lead and runcastle grow below the human's words in a one-file
 * feature's brief (one-file-per-feature decision 6). What the orchestrator adds
 * belongs to the human's words, so it goes above the first of them.
 */
const LATER_BRIEF_PART = /^## (?:Decisions|Build notes|Review summary)[ \t]*$/m

/**
 * `prior` with `text` added as a dated orchestrator section: just above the
 * first `## Decisions`, `## Build notes` or `## Review summary` line when the
 * brief has one, appended at the end otherwise.
 */
export function withBriefSection(prior: string, text: string): string {
  const date = new Date().toISOString().slice(0, 10)
  const section = `## Added by the orchestrator, ${date}\n\n${text}\n`
  const later = LATER_BRIEF_PART.exec(prior)
  if (later) {
    const before = prior.slice(0, later.index).trimEnd()
    return `${before === '' ? '' : `${before}\n\n`}${section}\n${prior.slice(later.index)}`
  }
  const separator = prior === '' ? '' : prior.endsWith('\n') ? '\n' : '\n\n'
  return `${prior}${separator}${section}`
}

/**
 * Append what the human told the orchestrator later about a draft to its
 * brief, where the human's intent lives (decision 16). A draft has no branch
 * and keeps its brief on its row, so the section is appended there and Start
 * scaffolds it into `brief.md`. A started feature's brief is its lead's and
 * the human's (`autopilot-retires` decision 12), so it is refused.
 */
export const toolAddToBrief = orchestratorTool(
  (ctx: AppCtx, session: SessionRow, input: { slug: string; text: string }): { slug: string; relPath: string } => {
    const feature = requireActableFeature(ctx, session, input.slug, 'brief')
    const text = input.text.trim()
    if (!text) throw new InvalidInputError('there is nothing to add: the text is empty.')
    ctx.db
      .update(features)
      .set({ brief: withBriefSection(feature.brief ?? '', text) })
      .where(eq(features.id, feature.id))
      .run()
    emit(ctx, feature.id, {
      type: 'brief.added',
      message: `the orchestrator added to ${feature.slug}'s brief`,
    })
    recordFeatureAction(ctx, session, feature.id, 'brief')
    return { slug: feature.slug, relPath: 'brief.md' }
  },
)

/**
 * Change a draft's title, one-liner, whole brief, model or effort
 * (an-epic-s-agent-can-change-its-drafts decision 1). `add_to_brief` stays for
 * adding to the brief (decision 4), and `set_involvement` for the level.
 */
export const toolEditDraft = orchestratorTool(
  (
    ctx: AppCtx,
    session: SessionRow,
    input: { slug: string } & DraftEdit,
  ): Pick<Feature, 'slug' | 'title' | 'oneLiner'> & { changed: (keyof DraftEdit)[] } => {
    const { slug, ...edit } = input
    const draft = requireActableFeature(ctx, session, slug, 'edit')
    if (Object.values(edit).every((v) => v === undefined)) {
      throw new InvalidInputError('there is nothing to change: pass at least one of title, oneLiner, brief, model or effort.')
    }
    const { feature, changed } = editDraft(ctx, draft.id, edit)
    if (changed.length > 0) {
      recordFeatureAction(ctx, session, feature.id, changed.every((key) => key === 'brief') ? 'brief' : 'edited')
    }
    return { slug: feature.slug, title: feature.title, oneLiner: feature.oneLiner, changed }
  },
)

/** What `set_involvement` did: the features now at the level, and the started ones it left alone. */
export interface SetInvolvementResult {
  level: Involvement
  /** Slugs whose level changed; one already there is not listed. */
  changed: string[]
  /** Started features at another level, left alone because the human did not ask for them. */
  startedLeftAlone?: string[]
}

/**
 * Set "Involve me in" on one feature of the epic, or on all of them with no
 * slug. A started feature's level changes only when the agent states the human
 * asked (an-epic-s-agent-can-change-its-drafts decision 2): named alone it is
 * refused, and the whole epic covers drafts only.
 */
export const toolSetInvolvement = orchestratorTool(
  async (
    ctx: AppCtx,
    session: SessionRow,
    input: { level: Involvement; slug?: string; humanAsked?: boolean },
  ): Promise<SetInvolvementResult> => {
    const { level, slug, humanAsked = false } = input
    if (slug !== undefined) {
      const feature = requireActableFeature(ctx, session, slug, 'level')
      if (feature.status === 'active' && !humanAsked) {
        throw new GateError(
          `\`${slug}\` has started, so its level changes only when the human asks, and nothing was done. ` +
            'If they asked for it in this chat, call again with humanAsked: true.',
        )
      }
      const updated = await setInvolvement(ctx, feature.id, level, { by: 'epic' })
      const changed = updated.involvement !== feature.involvement
      if (changed) recordFeatureAction(ctx, session, feature.id, 'level')
      return { level, changed: changed ? [slug] : [] }
    }
    requireOrchestratorSession(ctx, session)
    if (session.orchestrator) throw new InvalidInputError('name the feature with `slug`: this chat holds no epic to set as a whole.')
    const changed = await setOpenInvolvement(ctx, session.id, level, humanAsked ? ['draft', 'active'] : ['draft'], 'epic')
    for (const feature of changed) recordFeatureAction(ctx, session, feature.id, 'level')
    const left = humanAsked
      ? []
      : ctx.db
          .select({ slug: features.slug })
          .from(features)
          .where(and(eq(features.chatId, session.id), eq(features.status, 'active'), ne(features.involvement, level)))
          .all()
          .map((f) => f.slug)
    return { level, changed: changed.map((f) => f.slug), ...(left.length > 0 ? { startedLeftAlone: left } : {}) }
  },
)

/** What `archive_draft` did: the draft as it is now, and the drafts an archived one still holds up. */
export interface ArchiveDraftResult {
  slug: string
  status: Feature['status']
  /** Drafts that wait on the archived one and cannot start until the edge goes (set_feature_dependencies). */
  stillWaitingOnIt?: string[]
}

/**
 * Archive one of the epic's drafts, or bring an archived one back to the
 * backlog (an-epic-s-agent-can-change-its-drafts decision 5). A feature that
 * ever started is the human's to archive.
 */
export const toolArchiveDraft = orchestratorTool(
  async (ctx: AppCtx, session: SessionRow, input: { slug: string; unarchive?: boolean }): Promise<ArchiveDraftResult> => {
    const draft = requireActableFeature(ctx, session, input.slug, 'archive')
    if (input.unarchive) {
      const { slug, status } = unarchiveFeature(ctx, draft.id)
      recordFeatureAction(ctx, session, draft.id, 'unarchived')
      return { slug, status }
    }
    const { slug, status } = await archiveFeature(ctx, draft.id)
    recordFeatureAction(ctx, session, draft.id, 'archived')
    const waiting = blocksOf(ctx, draft.id).map((d) => d.slug)
    return { slug, status, ...(waiting.length > 0 ? { stillWaitingOnIt: waiting } : {}) }
  },
)

export function ok(result: unknown): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(result) }] }
}

export function noSession(): CallToolResult {
  return {
    content: [
      { type: 'text', text: 'No active runcastle session. Launch a session from the runcastle UI first.' },
    ],
    isError: true,
  }
}

/** Registers one acting tool whose handler is a `tool*` function, when the audience wants it. */
export function registrar(server: McpServer, wants: (tool: string) => boolean, resolve: ResolveSession) {
  return function acting<S extends z.ZodRawShape>(
    name: string,
    config: { title: string; description: string; inputSchema: S },
    tool: (ctx: AppCtx, session: SessionRow, input: z.infer<z.ZodObject<S>>) => unknown,
  ): void {
    if (!wants(name)) return
    // The SDK's callback type is a conditional over the shape, which TypeScript
    // cannot resolve for a generic `S`; the handler's own signature is the check.
    server.registerTool(name, config, (async (args: z.infer<z.ZodObject<S>>, extra: HeaderCarrier) => {
      const rs = await resolve(extra)
      if (!rs) return noSession()
      return ok(await tool(rs.ctx, rs.session, args))
    }) as never)
  }
}

/**
 * Register the orchestrator's tools that are not headless runs on a feature.
 * `lasting`: for the project's one orchestrator chat, whose features are the
 * quick ones and drafts it started, with no epic and no branch of its own.
 */
export function registerOrchestratorTools(
  server: McpServer,
  wants: (tool: string) => boolean,
  resolve: ResolveSession,
  lasting = false,
): void {
  const acting = registrar(server, wants, resolve)

  acting(
    'name_epic',
    {
      title: 'Name your epic',
      description:
        'Name this chat, your epic: 1–3 words, Title Case, a noun phrase ("Payment System"), and pick its icon ' +
        'for the kind of work it is. The human’s rename or icon pick is kept; the other still applies.',
      inputSchema: {
        name: z.string().describe(`The epic's name, at most ${EPIC_NAME_MAX} characters.`),
        // The ids themselves reach the model as the schema's enum; the skill lists what each one shows.
        icon: z.enum(EPIC_ICON_IDS).describe("The epic's icon, by id: the one closest to the kind of work."),
      },
    },
    toolNameEpic,
  )

  acting(
    'set_project_icon',
    {
      title: 'Set the project’s icon',
      description:
        'Save the small one-colour icon you drew from this project’s logo; its tile shows it at once. Read the ' +
        'project skill’s `references/icon.md` first. A drawing that would not show is refused, with the reason. ' +
        'Call it with no `svg` when the repo has no logo: the tile keeps its letters.',
      inputSchema: {
        svg: z.string().optional().describe('The SVG text: viewBox="0 0 24 24", painted only with currentColor or none.'),
        drawnFrom: z.string().optional().describe('The logo’s path in the repo.'),
      },
    },
    toolSetProjectIcon,
  )

  acting(
    'offer_close_epic',
    {
      title: 'Offer to complete your epic',
      description:
        'Show runcastle’s Complete card: Complete merges your branch to main and closes the epic. Call it when ' +
        'nothing of the epic is in progress and the conversation reads finished, not when the human said more is ' +
        'coming. Features parked in the epic are not built: ask the human about them first unless they said to ' +
        'leave them. Refused while the epic is completed or a feature is in progress.',
      inputSchema: {},
    },
    toolOfferCloseEpic,
  )

  if (lasting) {
    acting(
      'start_feature',
      {
        title: 'Start a parked feature',
        description:
          'Start a draft you parked, from the settled branch for new work, or launch the agent of one you started that ' +
          'is not running. It starts in the background. Refused while no branch is settled, on an unmerged dependency, ' +
          'or while its agent runs (use send_to_feature). Returns the `link` for your reply.',
        inputSchema: { slug: SlugInput },
      },
      toolStartFeature,
    )
  } else acting(
    'start_feature',
    {
      title: 'Start a feature',
      description:
        'Start one of your features and launch its lead, as Start does: a draft is cut from your epic’s branch. ' +
        'At Everything the lead asks the human first; below it, it plans and builds alone. A started feature whose ' +
        'lead is not running just launches. Refused on an unmerged dependency, once ' +
        'shipped, or while its lead runs (use send_to_feature).',
      inputSchema: {
        slug: SlugInput,
        baseBranch: z
          .string()
          .min(1)
          .optional()
          .describe('The branch to cut it from. Omit for the checkout’s current branch.'),
      },
    },
    toolStartFeature,
  )

  acting(
    'take_feature',
    {
      title: 'Take a feature',
      description:
        'Make a feature that belongs to no epic one of yours, only when the human asked. A draft is then cut from ' +
        'your branch when it starts; a started one keeps its base branch and you follow it. Refused for a feature ' +
        'of another epic (moving between epics is the human’s), or one merged or archived.',
      inputSchema: { slug: SlugInput },
    },
    toolTakeFeature,
  )

  acting(
    'merge_feature',
    {
      title: 'Merge a feature',
      description:
        'Merge a feature into its base, as Merge does: it writes the outcome doc, marks it shipped and cleans up, ' +
        'which a hand merge would not. Only when the human asks. On a conflict it returns `conflict` and the ' +
        '`files`: resolve them in the worktree, commit, and call again. A clean merge returns `inProgress`, your ' +
        'other features still in progress, to check the merge fits with.',
      inputSchema: { slug: SlugInput },
    },
    toolMergeFeature,
  )

  acting(
    'add_to_brief',
    {
      title: 'Add to a feature’s brief',
      description:
        'Add what the human told you later about a draft to its brief, as a dated section. Refused once it has ' +
        'started: its brief is then its lead’s and the human’s, so tell its lead with send_to_feature.',
      inputSchema: {
        slug: SlugInput,
        text: z.string().min(1).describe('What the human said, in your words, as markdown.'),
      },
    },
    toolAddToBrief,
  )

  acting(
    'edit_draft',
    {
      title: 'Edit a draft',
      description:
        'Change one of your drafts: pass only what changes. `brief` replaces the whole brief, so read it first ' +
        '(read_feature_brief) and keep the human’s words; to add to it, use add_to_brief. A rename keeps the slug ' +
        'and branch. Refused once it has started. The level is set_involvement’s.',
      inputSchema: {
        slug: SlugInput,
        title: z.string().min(1).optional().describe('Its new name.'),
        oneLiner: z.string().min(1).optional().describe('One line saying what it is.'),
        brief: z.string().min(1).optional().describe('The whole new brief, as markdown.'),
        model: z
          .string()
          .nullable()
          .optional()
          .describe('An id from get_project_context’s annotatedModels; null for the Running a feature model.'),
        effort: EffortLevel.nullable().optional().describe('The effort to run it at; null for the default.'),
      },
    },
    toolEditDraft,
  )

  if (lasting) {
    acting(
      'set_involvement',
      {
        title: 'Set “Involve me in”',
        description:
          'Set the level of a quick feature or draft you started. `nothing` merges it with no look from the human: only ' +
          'when they said so, for this piece or as a standing rule. A started feature’s level changes only when they ' +
          'asked for it (`humanAsked: true`); its agent is told.',
        inputSchema: {
          level: InvolvementSchema.describe('The level.'),
          slug: SlugInput,
          humanAsked: z.boolean().optional().describe('True only when the human asked, in this chat, to change a started feature.'),
        },
      },
      toolSetInvolvement,
    )
  } else acting(
    'set_involvement',
    {
      title: 'Set “Involve me in”',
      description:
        'Set the level of one of your features, or of all of them when `slug` is left out, as the human’s “Set all ' +
        'to…” does. Drafts change freely. A started feature’s changes only when the human asked for it in this chat ' +
        '(`humanAsked: true`); its lead is told.',
      inputSchema: {
        level: InvolvementSchema.describe('The level.'),
        slug: z.string().min(1).optional().describe('The slug of the feature; omit for the whole epic.'),
        humanAsked: z
          .boolean()
          .optional()
          .describe('True only when the human asked, in this chat, to change started features too.'),
      },
    },
    toolSetInvolvement,
  )

  acting(
    'archive_draft',
    {
      title: 'Archive a draft',
      description:
        'Archive one of your drafts: it leaves the backlog and nothing is lost. `unarchive: true` brings it back to ' +
        'the backlog, no longer up next. Refused for a feature that ever started: archiving that is the human’s.',
      inputSchema: {
        slug: SlugInput,
        unarchive: z.boolean().optional().describe('Bring an archived draft back instead.'),
      },
    },
    toolArchiveDraft,
  )
}

/** The `slug` of the feature an orchestrator tool acts on. */
const SlugInput = z.string().min(1).describe('The slug of the feature.')
