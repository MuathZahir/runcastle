import type {
  BlockRef,
  DependencyRef,
  Feature,
  FeatureSummary,
  Need,
  FeatureStatus,
  EffortLevel,
  Involvement,
  Project,
  ReadyDeclaration,
  ReadyScenario,
  Run,
  SessionRow,
  SessionStatus,
  Ticket,
} from '@runcastle/core'
import { DEFAULT_INVOLVEMENT, humanMerges, newId, READY_CHECK_MAX, READY_SCENARIOS_MAX, readyToTestWhy, START_FAILED } from '@runcastle/core'
import type { Busy, PullRequestView } from '@runcastle/core'
import { requestViewFor } from './pull-request-rows'
import { scenarioDataDir, sessionDir, featureWorktreeDir, featureFolderName, shortFeatureFolder, worktreeDir } from '@runcastle/core/paths'
import { asc, desc, eq, or, sql } from 'drizzle-orm'
import { existsSync, rmSync } from 'node:fs'
import type { AppCtx } from '../db/types'
import {
  events,
  featureDependencies,
  features,
  readyDeclarations,
  runs,
  sessions,
  tickets,
  workers,
} from '../db/schema'
import { GateError, InvalidInputError, NotFoundError } from '../errors'
import {
  blocksOf,
  dependencyMaps,
  dependentsOf,
  dependsOnOf,
  describeBlocker,
  waitingOn,
} from './dependencies'
import { emit, emitProject, latestEventTs, latestTsByFeature, startFailures, upNextProblems } from './events'
import { startFailureReason } from '../util/failure-line'
import { retireArchivedWorktree } from './feature-worktrees'
import { removeFeatureReviewCaptures } from './review-capture-expiry'
import * as git from './git'
import { listDocs, previewSummary, scaffoldDocs } from './knowledge'
import { briefAtLevel } from './involvement'
import { deliverToLead } from './lead-delivery'
import { requireAnnotatedModels } from './model-settings'
import { MERGED_BY_RUNCASTLE } from './epic-siblings'
import { reopenIfClosed } from './epic-close'
import { epicBaseFor } from './epic-branch'
import { requireNewWorkBranch } from './new-work-branch'
import { mergeFeatureFlow } from './merge'
import { openDefects } from './review-findings'
import { finishedReviewPasses } from './review-package'
import { composeSummary, decisionsDocAt, type ReadySummaryInput } from './feature-summary'
import { listFeatureScenarios, SCENARIOS_DIR } from './scenarios'
import { clearFeatureWaits, setWait, waitsByFeature } from './waits'
import { refreshFeatureTokens } from './usage'
import type { DocSummary, PreviewSummary, ScaffoldOptions } from './knowledge'
import { featureWorking, needOf } from './feature-need'
import {
  getFeatureRow,
  getProjectById,
  listRunsByFeature,
  listSessionsByFeature,
  neverStarted,
  projectForFeature,
  requireProjectById,
  rowToFeature,
  tryGetFeature,
} from './repo'
import { activeSessionsForFeature, featureSessions, limitHoldsByFeature, newestThread, projectSessions } from '../launcher/sessions'
import { dropEarlyAgents, endSession } from '../pty/end-session'
import { chatNameOf } from '../threads/chat-name'
import { closeOfferNeed, leadState, seedFromTranscript, threadListWorking, threadNeed } from '../threads/read'
import { appendThreadEvent } from '../threads/log'
import { agentHost } from '../threads/types'
import { listByFeature, ticketStatusCounts } from './tickets'
import { removeFeatureWorkers, stopFeatureWorkers, workerProgressByFeature, workersHoldingReady } from '../workers/service'
import { busyOf, cleanUpInBackground } from './busy'

/**
 * Feature service (SPEC §3/§4): create, aggregate read, rounds. Git branch
 * creation goes through `ensureFeatureBranch`.
 */

export interface TicketCounts {
  total: number
  pending: number
  burning: number
  done: number
  failed: number
  cancelled: number
}

/**
 * The `Feature` columns the list leaves out. The brief and the one-liner are
 * the long ones (the one-liners alone were a third of a big project's list),
 * and only the feature's own page shows them, from `feature.get`. The Stop
 * and message stamps feed the lead's own rules, which read the feature itself.
 */
type FeatureColumnsNotListed = 'brief' | 'oneLiner' | 'stoppedAt' | 'lastHumanMessageAt' | 'lastDispatchAt'

/**
 * A feature as the list carries it: what the sidebar, the project pages, the
 * portfolio and the tab title read off a row, and nothing more — the list is
 * resent whenever its shape can change, for every feature the project ever had.
 */
export interface FeatureListItem extends Omit<Feature, FeatureColumnsNotListed> {
  /** Every ticket of its frozen history, by status: the progress pie of a feature built before workers. */
  ticketCounts: TicketCounts
  /** Its build workers (with you, on its own) not dropped, and how many landed: the progress pie of a feature built with workers. */
  workerProgress: { counted: number; landed: number }
  /**
   * Something works on it (needs-you decision 15): the lead is mid-turn or its
   * background work runs, a round runs, or one of its workers has a turn
   * running. A need outranks it (decision 18).
   */
  working: boolean
  /**
   * When this feature last did anything — its newest event's `ts`, falling back
   * to `createdAt` when it has no events yet. The sidebar row's relative stamp
   * ("10m") reads this: `createdAt` alone answers when the feature was made,
   * which is not the question a triage rail is asked.
   */
  lastActivityAt: number
  /** What this feature waits on (ADR-0013), each with its derived `satisfied`. */
  dependsOn: DependencyRef[]
  /** The drafts this feature is still holding up — empty once it has merged. */
  blocks: BlockRef[]
  /** Why an up-next draft did not start by itself (newest since the mark was set), else null. */
  upNextProblem: string | null
  /** Its branch and folder are being made, after Accept answered (features-start-faster decision 1). */
  starting: boolean
  /** Why a backlog feature's last start after Accept failed, or null (features-start-faster decision 2). */
  startFailed: string | null
  /** What it needs from the human, or null (`services/feature-need.ts`). */
  need: Need | null
  /**
   * When the usage limit lets it carry on (ms): the earliest wake among its
   * lead chats and its workers in play the limit holds; null when nothing of
   * it is held. A need, a failure and a running turn outrank it on screen.
   */
  limitUntil: number | null
}

/** An epic ready to complete, as the rail, the tab title and the Projects home show it. */
export interface EpicOffer {
  /** The epic's chat. */
  threadId: string
  title: string
  /** Not opened since the offer, its chat's turn over, and no unseen question of its own (that one is in `chatsNeedYou`). */
  unseen: boolean
}

/**
 * A project at a glance, for the screens that show every open project at once
 * (the tab title, the project rail, the Projects home): its counts, and the
 * rows of its features in flight — the only ones that can wait on the human or
 * have something working. A few KB where the project's whole list is hundreds.
 */
export interface FeatureOverview {
  /** Every feature of the project, any status. */
  total: number
  shipped: number
  /** The active features' list rows, in the list's order. */
  active: FeatureListItem[]
  /**
   * How many of its epic chats wait on the human for something they have not
   * yet opened, and not while the chat's own turn runs
   * (dots-go-when-you-ve-seen-them decision 11): the rail and the tab title
   * light for these as for a feature.
   */
  chatsNeedYou: number
  /**
   * Its epics that are ready to complete (a-finished-epic-shows-on-the-project-rail):
   * the offer stands and none of the epic's features is in progress. Apart from
   * `chatsNeedYou`, which holds only questions: these show the green check.
   */
  epicOffers: EpicOffer[]
  /**
   * Whether one of its epic chats is working, by the sidebar's own rule. Kept
   * apart from the features' own `working`, whose rows the browser swaps in one
   * at a time: the project works when this or any of those is true.
   */
  chatsWorking: boolean
}

export interface FeatureFull {
  feature: Feature
  tickets: Ticket[]
  sessions: SessionRow[]
  runs: Run[]
  docs: DocSummary[]
  /** null when the feature's docs dir has no preview.html */
  preview: PreviewSummary | null
  dependsOn: DependencyRef[]
  blocks: BlockRef[]
  /** See {@link FeatureListItem.upNextProblem}. */
  upNextProblem: string | null
  /** See {@link FeatureListItem.startFailed}; also why a started feature's agent never launched. */
  startFailed: string | null
  /** See {@link FeatureListItem.working}: the header reads the sidebar's answer. */
  working: boolean
  /** See {@link FeatureListItem.need}: the header, the sidebar and the pings read one answer. */
  need: Need | null
  /** See {@link FeatureListItem.limitUntil}. */
  limitUntil: number | null
  /** What a merge or archive is doing right now, or null (merge-answers-right-away decision 2). */
  busy: Busy | null
  /**
   * The newest pull request opened for the feature (open-a-pull-request-instead-of-merging
   * decision 1), whatever became of it; null when none ever was. While its
   * `state` is `open` it has taken over from Merge. The branch it goes into is
   * `feature.baseBranch`, the real base whatever it is named.
   */
  pullRequest: PullRequestView | null
}

export interface CreateFeatureInput {
  /** The project the feature belongs to (multi-project, issue #43). */
  projectId: string
  title: string
  oneLiner: string
  /**
   * Branch to fork `feature/<slug>` off, and the branch it later merges back
   * into. Any existing local branch is valid (the current branch, a release
   * line, another feature). Every shipped caller states one; omitting it falls
   * back to the project checkout's current branch, never a stored default
   * (decision 2).
   */
  baseBranch?: string
  /**
   * Body for `brief.md`, verbatim instead of the generated title + one-liner
   * stub. The orchestrator passes the reasoning it just worked out with the
   * human (decision 19) — without it that reasoning evaporates when the intake
   * terminal closes, and the burner reads a restated one-liner instead.
   */
  brief?: string
  /**
   * Park the feature instead of starting it (decision 2): insert the row at
   * status `draft` and do no git or filesystem work at all — no branch, no docs,
   * no commit. `baseBranch` is ignored on this path; the base is chosen and
   * resolved later, when the human clicks Start (decision 3).
   */
  draft?: boolean
  /**
   * The orchestrator chat creating it: it becomes the feature's epic, and
   * `feature.created` names it as `createdBy`.
   * Absent for New feature, a quick feature and a draft a feature's agent parks.
   */
  chat?: { threadId: string }
  /**
   * The epic a draft a feature's agent parks joins: its own feature's
   * (new-work-finds-its-own-home decision 4). Only when `chat` is absent.
   */
  epicId?: string
  /** Where a feature with no epic came from: the hidden New chat it was routed from (decision 6), or the epic it remembers. */
  startedInThreadId?: string
  /** "Involve me in": the orchestrator's recommended level (how-involved-am-i); `everything` when absent. */
  involvement?: Involvement
  /** The epic's pick (a-models-page-you-can-scan decision 8), already checked against the noted models. */
  model?: string
  effort?: EffortLevel
}

export async function createFeature(
  ctx: AppCtx,
  input: CreateFeatureInput,
): Promise<Feature> {
  const project = requireProjectById(ctx, input.projectId)
  const slug = uniqueSlug(ctx, project.id, input.title)
  const branch = `feature/${slug}`
  const folder = uniqueFolder(ctx, project.id, slug)

  // An epic's feature is cut from the epic's own branch (an-epic-has-its-own-branch decision 2); a lone one keeps its base.
  const epicBase = input.draft ? undefined : await epicBaseFor(ctx, project, input.chat?.threadId ?? input.epicId)
  const { cut, baseBranch, status } = await parkOrCut(ctx, project, slug, { ...input, ...(epicBase ? { baseBranch: epicBase } : {}) })

  const row = {
    id: newId('feat'),
    projectId: project.id,
    slug,
    title: input.title,
    oneLiner: input.oneLiner,
    // Only a draft parks its brief in the column (decision 4); a live create
    // writes it straight to `brief.md`, the source of truth from then on.
    brief: cut ? null : (input.brief ?? null),
    // The branch NAME is recorded even for a draft (decision 2); `status:
    // 'draft'` alone means the branch does not exist in the repo yet.
    branch,
    baseBranch,
    status,
    createdAt: Date.now(),
    chatId: input.chat?.threadId ?? input.epicId ?? null,
    involvement: input.involvement ?? DEFAULT_INVOLVEMENT,
    model: input.model ?? null,
    effort: input.effort ?? null,
    startedInThreadId: input.startedInThreadId ?? null,
    folder,
  }
  const inserted = ctx.db.insert(features).values(row).returning().get()
  const feature = rowToFeature(inserted)

  emitFeatureCreated(ctx, feature, cut, input.chat?.threadId)

  // A draft is a DB row and nothing else (decision 4) — no docs on disk and no
  // commit until Start, so parked scribbles never land on the current branch.
  if (!cut) return feature

  await scaffoldDocsOnFeatureBranch(ctx, project, feature, { brief: input.brief })

  return feature
}

/** The branch a creation door cut: its resolved base, and whether git made it. */
type BranchCut = { branchReady: boolean; baseBranch: string }

/**
 * Park or cut — the one decision every creation door makes. A draft cuts nothing
 * (decision 3): its base is chosen and resolved later, at Start. Otherwise the
 * stored base is the RESOLVED local branch (a remote pick materialized a local
 * tracking branch), always a real merge target at ship time. `cut` is null for a
 * draft; `baseBranch` and `status` are the row's columns derived from it.
 */
async function parkOrCut(
  ctx: AppCtx,
  project: Project,
  slug: string,
  input: { draft?: boolean; baseBranch?: string },
): Promise<{ cut: BranchCut | null; baseBranch: string | null; status: 'active' | 'draft' }> {
  if (input.draft) return { cut: null, baseBranch: null, status: 'draft' }
  const cut = await ensureFeatureBranch(ctx, project, slug, await requestedBase(ctx, project, input.baseBranch))
  return { cut, baseBranch: cut.baseBranch, status: 'active' }
}

/**
 * The birth event every creation door emits — `cut` is the branch it cut, or
 * null for a draft, which cuts nothing until Start.
 */
function emitFeatureCreated(ctx: AppCtx, feature: Feature, cut: BranchCut | null, createdBy?: string): void {
  const { slug, branch } = feature
  emit(ctx, feature.id, {
    type: 'feature.created',
    message: !cut
      ? `feature.created (draft — ${branch} not cut yet)`
      : cut.branchReady
        ? `feature.created (${branch} ← ${cut.baseBranch})`
        : 'feature.created (branch pending)',
    data: {
      slug,
      branch,
      baseBranch: cut?.baseBranch,
      branchReady: cut?.branchReady ?? false,
      draft: !cut,
      // The chat that created it, on record for good (one-owner decision 24's move reads it).
      ...(createdBy ? { createdBy } : {}),
    },
  })
}

/**
 * The canonical draft refusal (decision 8). A draft, archived or not, has no
 * branch; every door that treats the feature as live calls this first, so the
 * human gets one consistent message pointing at the button that fixes it rather
 * than an incidental git failure about a branch that was never cut.
 */
export function requireNotDraft(feature: Feature): void {
  if (feature.status === 'draft') {
    throw new GateError(`\`${feature.slug}\` is in the backlog — click Start to cut its branch and begin`)
  }
  if (neverStarted(feature)) {
    throw new GateError(`\`${feature.slug}\` is an archived draft — unarchive it, then click Start to cut its branch and begin`)
  }
}

/** The draft, or a refusal: one already started, starting now (unless `routed` is that start), or waiting on others. */
export function requireStartable(ctx: AppCtx, featureId: string, opts: { routed?: boolean } = {}): Feature {
  const feature = getFeatureRow(ctx, featureId)
  if (feature.status !== 'draft') {
    throw new GateError(`feature ${feature.slug} is not in the backlog — it has already been started`)
  }
  if (!opts.routed) requireNotStarting(feature)
  // Merge-order dependencies (ADR-0013) gate exactly this click, before any git
  // work. No override: the way past an archived blocker is removing the edge.
  const blockers = waitingOn(ctx, featureId)
  if (blockers.length) {
    throw new GateError(`\`${feature.slug}\` waits on ${blockers.map(describeBlocker).join(', ')}`)
  }
  return feature
}

/**
 * Start a parked draft (decision 7): resolve the base AT THIS MOMENT (an
 * explicit pick, else the project's branch for new work — see {@link requestedBase}),
 * cut `feature/<slug>`, scaffold `brief.md` from the parked
 * column and auto-commit it, then flip the row to `active` with the resolved
 * base and emit `feature.started`.
 *
 * The git work, branch and folder both, happens BEFORE the db update on
 * purpose: no rollback machinery is needed because a failure propagates with
 * the draft untouched, still parked and still startable once the human resolves
 * the cause (a branch already cut is used again).
 *
 * A start already running after Accept (`routed` is that start's own call)
 * refuses a second one. When git refuses, the feature keeps the reason for its
 * page to say (features-start-faster decision 2); `routed` and `autoStartedBy`
 * callers record their own failure.
 */
export async function startDraft(
  ctx: AppCtx,
  featureId: string,
  opts: { baseBranch?: string; autoStartedBy?: string; routed?: boolean } = {},
): Promise<Feature> {
  const feature = requireStartable(ctx, featureId, opts)
  const project = projectForFeature(ctx, feature)
  const cut = async () => {
    // A draft of an epic starts on the epic's own branch (an-epic-has-its-own-branch decision 10).
    const base = (await epicBaseFor(ctx, project, feature.chatId)) ?? (await requestedBase(ctx, project, opts.baseBranch))
    const made = await ensureFeatureBranch(ctx, project, feature.slug, base)
    return { ...made, folder: await git.ensureTalkWorktree(project, { ...feature, baseBranch: made.baseBranch }) }
  }
  const { branchReady, baseBranch, folder } = await cut().catch((e: unknown) => {
    if (opts.routed || opts.autoStartedBy) throw e
    const error = startFailureReason(e)
    if (tryGetFeature(ctx, featureId)?.status === 'draft') {
      emit(ctx, featureId, { type: START_FAILED, message: `couldn't start: ${error}`, data: { error } })
    }
    if (e instanceof GateError || e instanceof InvalidInputError || e instanceof NotFoundError) throw e
    throw new Error(`couldn't start: ${error}`, { cause: e })
  })
  // Archived, deleted or started by someone else while git worked: theirs stands.
  if (getFeatureRow(ctx, featureId).status !== 'draft') {
    throw new GateError(`feature ${feature.slug} is not in the backlog any more, so it was not started`)
  }

  ctx.db
    .update(features)
    .set({ status: 'active', baseBranch, upNext: false })
    .where(eq(features.id, featureId))
    .run()
  const started: Feature = { ...feature, status: 'active', baseBranch, upNext: false }
  // Its epic has work in motion again (close-and-delete-epics decision 6): a closed one opens.
  reopenIfClosed(ctx, feature.chatId)

  emit(ctx, featureId, {
    type: 'feature.started',
    message: opts.autoStartedBy
      ? `feature ${feature.slug} started by itself: \`${opts.autoStartedBy}\` shipped (${feature.branch} ← ${baseBranch})`
      : branchReady
        ? `feature ${feature.slug} started (${feature.branch} ← ${baseBranch})`
        : `feature ${feature.slug} started (branch pending)`,
    data: {
      branch: feature.branch,
      baseBranch,
      branchReady,
      ...(opts.autoStartedBy ? { autoStartedBy: opts.autoStartedBy } : {}),
    },
  })

  // The brief parked in the column becomes the file, through the same verbatim
  // scaffold path create uses — and onto the feature branch, the same way.
  await commitScaffold(ctx, project, started, folder, { brief: feature.brief })

  return started
}

/**
 * The base a feature is cut from: what the caller named, else the project's
 * branch for new work (you-choose-the-branch-when-work-starts decision 3: the
 * checkout sitting on a side branch does not steer a quick feature). While the
 * human owes that pick the start is refused, never cut from the checkout's
 * branch (ADR-0026 decision 2).
 */
async function requestedBase(
  ctx: AppCtx,
  project: Project,
  picked: string | undefined,
): Promise<string> {
  return picked?.trim() || (await requireNewWorkBranch(ctx, project))
}

/** Create the feature's git branch off the resolved base. */
async function ensureFeatureBranch(
  ctx: AppCtx,
  project: Project,
  slug: string,
  base: string,
): Promise<BranchCut> {
  const reportHeal = (): void => {
    emitProject(ctx, project.id, {
      type: 'repo.head_healed',
      message: 'created runcastle: initial commit so branches can be cut',
    })
  }
  const baseBranch = await git.cutFeatureBranch(project, slug, base, reportHeal)
  return { branchReady: true, baseBranch }
}

/**
 * Scaffold the feature's docs and commit them onto the FEATURE branch — the one
 * step every creation door shares (create, Start a draft).
 *
 * The work happens inside the feature's talk worktree, which is git's own
 * checkout of `feature/<slug>`, and never in the human's checkout. Committing at
 * `project.repoPath` landed the scaffold on whatever branch the human happened
 * to be standing on — in practice `main` — so `feature/<slug>` reached its grill
 * session carrying no `brief.md`, and the ideation agent re-derived a design the
 * intake conversation had already settled.
 *
 * Ensuring the worktree first is also what puts the docs where the rest of the
 * app looks for them: `featureDocsDir` prefers the worktree when it exists, so
 * the scaffold, the docs list and every later session read one copy of the docs,
 * on the branch that owns them.
 *
 * Best-effort throughout, like every other docs checkpoint: neither a worktree
 * that cannot be created nor a commit hiccup may cost the human their feature.
 */
async function scaffoldDocsOnFeatureBranch(
  ctx: AppCtx,
  project: Project,
  feature: Feature,
  opts: ScaffoldOptions,
): Promise<void> {
  let worktreePath: string
  try {
    worktreePath = await git.ensureTalkWorktree(project, feature, () => {
      emit(ctx, feature.id, {
        type: 'repo.head_healed',
        message: 'created runcastle: initial commit so branches can be cut',
      })
    })
  } catch (e) {
    emit(ctx, feature.id, {
      type: 'docs.scaffold_failed',
      message: `docs not scaffolded onto ${feature.branch}: ${e instanceof Error ? e.message : String(e)}`,
    })
    return
  }
  await commitScaffold(ctx, project, feature, worktreePath, opts)
}

/** Write the feature's docs in its folder and commit them on its branch; a commit that fails is skipped. */
async function commitScaffold(
  ctx: AppCtx,
  project: Project,
  feature: Feature,
  worktreePath: string,
  opts: ScaffoldOptions,
): Promise<void> {
  scaffoldDocs(ctx, feature, opts)
  try {
    await git.commitDocs(
      worktreePath,
      git.docsCommitMessage(`scaffold ${feature.slug} docs`, project.docsCommitPrefix),
    )
  } catch {
    // best-effort — the docs sit in the worktree; only the auto-commit is skipped
  }
}

/** How often reading a feature may recount its conversations' tokens, at most. */
export const TOKEN_RECOUNT_EVERY_MS = 30_000

/** When each feature's read last scheduled a recount; in-process, so a restart only recounts once more. */
const lastTokenRecount = new Map<string, number>()

/**
 * Bring a feature's token counts up to date after its read has answered, at
 * most once per {@link TOKEN_RECOUNT_EVERY_MS}. Telemetry only (decision 25):
 * every conversation's tokens are recorded as it works, never returned, and a
 * turn's end already counts its own. Run inline, the recount could re-read
 * whole transcripts while the page waited, and the `session.tokens_counted`
 * events it emits sent the browser back for the feature again.
 */
function recountTokensSoon(ctx: AppCtx, id: string): void {
  const now = Date.now()
  if (now - (lastTokenRecount.get(id) ?? 0) < TOKEN_RECOUNT_EVERY_MS) return
  lastTokenRecount.set(id, now)
  const timer = setTimeout(() => {
    try {
      refreshFeatureTokens(ctx, id, { mode: 'lazy' })
    } catch (err) {
      console.error(`token recount for feature ${id} failed`, err)
    }
  }, 0)
  timer.unref?.()
}

export function getFeatureFull(ctx: AppCtx, id: string): FeatureFull {
  const feature = getFeatureRow(ctx, id)
  recountTokensSoon(ctx, id)
  const lead = leadState(ctx, id)
  const busy = busyOf({ featureId: id })
  return {
    feature,
    tickets: listByFeature(ctx, id),
    sessions: listSessionsByFeature(ctx, id).map((session) =>
      session.kind === 'chat' && session.status === 'ended' && !session.ccSessionId
        ? { ...session, title: null, transcriptMissing: true }
        : session,
    ),
    runs: listRunsByFeature(ctx, id),
    docs: listDocs(ctx, feature),
    preview: previewSummary(ctx, feature),
    dependsOn: dependsOnOf(ctx, id),
    blocks: blocksOf(ctx, id),
    upNextProblem: feature.upNext && feature.status === 'draft'
      ? (upNextProblems(ctx, [id]).get(id) ?? null)
      : null,
    startFailed: startFailedOf(feature, busy, () => startFailures(ctx, [id])),
    working: feature.status === 'active' && featureWorking(ctx, feature.id, lead),
    need: needOf(ctx, feature),
    limitUntil: feature.status === 'active' ? (limitHoldsByFeature(ctx, [id]).get(id) ?? null) : null,
    busy,
    pullRequest: featureRequest(ctx, feature),
  }
}

/** Why the feature's last start failed; null while one runs, and once it has started and launched, or shipped. */
function startFailedOf(feature: Pick<Feature, 'id' | 'status'>, busy: Busy | null, failures: () => Map<string, string>): string | null {
  if (busy?.kind === 'starting' || (feature.status !== 'draft' && feature.status !== 'active')) return null
  return failures().get(feature.id) ?? null
}

/** The newest pull request opened for the feature, as its page reads it; null when none ever was. */
function featureRequest(ctx: AppCtx, feature: Feature): PullRequestView | null {
  const project = getProjectById(ctx, feature.projectId)
  return project ? requestViewFor(ctx, project.repoPath, feature.id) : null
}

/**
 * The project's feature list, newest first. `ids` narrows it to those
 * features' rows (the live update that moved one feature resends only its
 * row); `activeOnly` to the features in flight. Either way every row is
 * computed exactly as the full list computes it, so a row swapped into a list
 * the browser already holds is the row the full list would carry.
 */
export function list(
  ctx: AppCtx,
  projectId: string,
  opts: { ids?: readonly string[]; activeOnly?: boolean } = {},
): FeatureListItem[] {
  const rows = ctx.db
    .select()
    .from(features)
    .where(eq(features.projectId, projectId))
    .orderBy(desc(features.createdAt))
    .all()

  const projectFeatures = rows.map(rowToFeature)
  const wanted = opts.ids ? new Set(opts.ids) : null
  const listed = projectFeatures.filter((f) => (!wanted || wanted.has(f.id)) && (!opts.activeOnly || f.status === 'active'))
  if (listed.length === 0) return []

  const lastActivity = latestTsByFeature(ctx, projectId)
  // Blocks and satisfied marks read every feature of the project, not only the listed ones.
  const deps = dependencyMaps(ctx, projectId, projectFeatures)
  const drafts = listed.filter((f) => f.status === 'draft')
  const problems = upNextProblems(ctx, drafts.filter((f) => f.upNext).map((f) => f.id))
  const failures = startFailures(ctx, drafts.map((f) => f.id))
  const ticketStatuses = ticketStatusCounts(ctx, projectId)
  const workerShares = workerProgressByFeature(ctx, projectId)
  const active = listed.filter((f) => f.status === 'active').map((f) => f.id)
  const waits = waitsByFeature(ctx, active)
  const holds = limitHoldsByFeature(ctx, active)

  return listed.map((full) => {
    const { brief: _brief, oneLiner: _oneLiner, stoppedAt: _stopped, lastHumanMessageAt: _human, lastDispatchAt: _dispatch, ...feature } = full
    const byStatus = ticketStatuses.get(feature.id)
    const counts: TicketCounts = {
      total: [...(byStatus?.values() ?? [])].reduce((sum, n) => sum + n, 0),
      pending: byStatus?.get('pending') ?? 0,
      burning: byStatus?.get('burning') ?? 0,
      done: byStatus?.get('done') ?? 0,
      failed: byStatus?.get('failed') ?? 0,
      cancelled: byStatus?.get('cancelled') ?? 0,
    }
    const inFlight = feature.status === 'active'
    const busy = feature.status === 'draft' ? busyOf({ featureId: feature.id }) : null
    // Only a feature in flight has a lead, a need or work running: nothing
    // reads these of the others, and asking would read the log of every
    // feature ever shipped.
    return {
      ...feature,
      ticketCounts: counts,
      workerProgress: workerShares.get(feature.id) ?? { counted: 0, landed: 0 },
      working: inFlight && featureWorking(ctx, feature.id, leadState(ctx, feature.id)),
      lastActivityAt: lastActivity.get(feature.id) ?? feature.createdAt,
      dependsOn: deps.dependsOn.get(feature.id) ?? [],
      blocks: deps.blocks.get(feature.id) ?? [],
      upNextProblem: feature.upNext && feature.status === 'draft' ? (problems.get(feature.id) ?? null) : null,
      starting: busy?.kind === 'starting',
      startFailed: feature.status === 'draft' ? startFailedOf(feature, busy, () => failures) : null,
      need: inFlight ? needOf(ctx, full, waits.get(feature.id) ?? []) : null,
      limitUntil: holds.get(feature.id) ?? null,
    }
  })
}

/** A project at a glance ({@link FeatureOverview}). */
export function overview(ctx: AppCtx, projectId: string): FeatureOverview {
  const counts = ctx.db
    .select({
      total: sql<number>`count(*)`,
      shipped: sql<number>`coalesce(sum(case when ${features.status} = 'shipped' then 1 else 0 end), 0)`,
    })
    .from(features)
    .where(eq(features.projectId, projectId))
    .get()
  const chats = projectSessions(ctx, projectId, 'project').filter((row) => !row.hidden && !row.archivedAt)
  const active = list(ctx, projectId, { activeOnly: true })
  const unseen = (need: Need | null) => !!need && !need.seen && !need.busy
  const asking = new Set(chats.filter((row) => unseen(threadNeed(ctx, row))).map((row) => row.id))
  return {
    total: Number(counts?.total ?? 0),
    shipped: Number(counts?.shipped ?? 0),
    active,
    chatsNeedYou: asking.size,
    epicOffers: chats.flatMap((row) => {
      const offer = closeOfferNeed(ctx, row)
      if (!offer || active.some((f) => f.chatId === row.id)) return []
      return [{ threadId: row.id, title: chatNameOf(ctx, row.id), unseen: unseen(offer) && !asking.has(row.id) }]
    }),
    chatsWorking: chats.some((row) => threadListWorking(ctx, row.id)),
  }
}

export { markHumanMessage } from './lead-status'

/** Refuse the lead's starts while the human's Stop stands: nothing starts until they reply (decision 15). */
export function requireNotStopped(feature: Pick<Feature, 'stoppedAt' | 'lastHumanMessageAt'>): void {
  if (feature.stoppedAt !== null && !((feature.lastHumanMessageAt ?? 0) > feature.stoppedAt)) {
    throw new GateError('Stopped by the human — wait for their reply')
  }
}

/**
 * The human's Stop (burns-become-workers decision 15): end the lead's turn,
 * cancel the turn of every working or queued worker (they stay where they are,
 * enterable), set the stopped
 * mark so nothing new starts until the human replies, and tell the lead with
 * that reply. The feature reads idle: the human did it, so nothing needs them
 * (needs-you decision 10), and the Stop clears what its chats waited on.
 *
 * The mark lands and emits first: cancelling turns and killing a round's
 * sandboxes can take seconds, and the status the human just pressed beside
 * must not wait them out.
 */
export async function stopFeature(ctx: AppCtx, featureId: string): Promise<Feature> {
  const feature = getFeatureRow(ctx, featureId)
  requireNotDraft(feature)
  ctx.db.update(features).set({ stoppedAt: Date.now() }).where(eq(features.id, featureId)).run()
  emit(ctx, featureId, {
    type: 'feature.stopped',
    message: 'stopped by the human',
  })
  clearFeatureWaits(ctx, featureId, 'stopped')
  await stopFeatureWorkers(ctx, featureId)
  for (const chat of featureSessions(ctx, featureId, ['chat'])) {
    await agentHost(ctx)
      .cancel(chat.id)
      .catch((err) => console.error(`chat ${chat.id}: stop`, err))
  }
  const updated = getFeatureRow(ctx, featureId)
  await deliverToLead(ctx, updated, {
    text:
      `[runcastle] The human pressed Stop: your turn and every working worker's were cancelled. ` +
      'Start, message or send back no worker until the human replies.',
    source: 'runcastle',
    // Its turn is over: the note rides the human's reply and wakes nothing.
    reason: 'news',
  })
  return updated
}

/** The feature's ready declarations, oldest first. */
export function listReadyDeclarations(ctx: AppCtx, featureId: string): ReadyDeclaration[] {
  return ctx.db
    .select()
    .from(readyDeclarations)
    .where(eq(readyDeclarations.featureId, featureId))
    .orderBy(asc(readyDeclarations.createdAt), asc(readyDeclarations.id))
    .all()
}

/** What runcastle did with a ready declaration at "Involve me in: Nothing": merged it, or why not. */
export type ReadyAutoMerge = { merged: true; base: string } | { merged: false; why: string }

/**
 * A ready call's input: the scenarios it hands the human, in order, whether the
 * lead's checks passed, and its part of the finished feature's summary (what
 * the human got, what was left undone).
 */
export interface DeclareReadyInput {
  scenarios: readonly ReadyScenario[]
  checksPassed?: boolean
  summary: ReadySummaryInput
}

/**
 * The lead declares the feature ready for the human: the record goes on the
 * trail and the lead's chat (`leadSessionId`, its newest chat when absent)
 * waits on the human with "Ready to test · <first scenario>", which clears like
 * any wait — on their next message in that chat. The declaration carries the
 * scenarios the lead hands over, each with one line on what to check
 * (ready-hands-you-what-to-test decision 8): the first is what Start test drive
 * opens, and an empty list means the opening page. Each file must be one the
 * branch's committed scenario listing holds. A declaration, never a gate.
 *
 * Runcastle composes the finished feature's one summary from the call's words
 * and the decisions in the branch's brief, stores it on the declaration, and
 * posts it in the lead's chat as its last word, with the newest review's
 * package as the card's lower half when a review ran
 * (a-finished-feature-tells-you-what-matters-in-one-summary decision 5; it
 * takes the place of ready-hands-you-what-to-test's repost of the package).
 *
 * At "Involve me in: Nothing" (how-involved-am-i) nobody drives, so the
 * scenarios are ignored, and runcastle merges it instead, once the record is
 * written, when the review is clean (`autopilot-retires` decision 11): the lead
 * says its checks passed (`checksPassed`) and no defect of any severity is
 * open, whoever reported it; no review worker is required. A merge that is
 * refused or fails falls back to the wait above, and the lead is told why;
 * `autoMerge` says which happened.
 */
export async function declareReady(
  ctx: AppCtx,
  featureId: string,
  input: DeclareReadyInput,
  leadSessionId?: string,
): Promise<{ declaration: ReadyDeclaration; autoMerge?: ReadyAutoMerge }> {
  const feature = getFeatureRow(ctx, featureId)
  requireNotDraft(feature)
  if (feature.status === 'shipped') throw new GateError(`\`${feature.slug}\` has already shipped`)
  const human = humanMerges(feature.involvement)
  // At "Nothing" nobody drives, so the hand-off is skipped (decision 3).
  const handed = human ? await handedScenarios(ctx, feature, input.scenarios) : []
  refuseWhileWorkersOpen(ctx, featureId)

  const scenario = handed[0]?.name ?? ''
  const scenarios = handed.map(({ file, check }) => ({ file, check }))
  const summary = composeSummary(input.summary, await decisionsDocAt(projectForFeature(ctx, feature).repoPath, feature.branch, feature.slug))
  if (!summary.got) throw new InvalidInputError('say what the human got, in a line or two (summary.got)')
  const declaration = ctx.db
    .insert(readyDeclarations)
    .values({
      id: newId('ready'),
      featureId,
      runId: null,
      scenario,
      scenarios,
      summary,
      createdAt: Date.now(),
    })
    .returning()
    .get()
  emit(ctx, featureId, {
    type: 'feature.ready_declared',
    message: scenario ? `ready for you · test drive ▸ ${scenario}` : 'ready for you',
    data: { declarationId: declaration.id, runId: null, scenario, scenarios },
  })
  if (human) {
    waitForTheHuman(ctx, feature, scenario, leadSessionId)
    postSummary(ctx, feature, summary, leadSessionId)
    return { declaration }
  }
  // Before the merge, so its line follows the summary in the chat.
  postSummary(ctx, feature, summary, leadSessionId)
  const autoMerge = await mergeOnReady(ctx, feature, input.checksPassed === true)
  if (autoMerge.merged) return { declaration, autoMerge }
  waitForTheHuman(ctx, getFeatureRow(ctx, featureId), scenario, leadSessionId)
  await deliverToLead(ctx, getFeatureRow(ctx, featureId), {
    source: 'runcastle',
    reason: 'news',
    text: `"Involve me in" is Nothing, but runcastle did not merge it: ${autoMerge.why}. It waits for the human as Ready to test instead.`,
  }).catch((err) => console.error(`telling ${feature.slug}'s lead why it did not merge failed`, err))
  return { declaration, autoMerge }
}

/**
 * The scenarios a ready call hands over, checked against the branch's committed
 * scenario listing (decision 8) and named as the listing names them. A file
 * may be given with or without its `.runcastle/scenarios/` prefix; each check
 * is one line, its whitespace collapsed.
 */
async function handedScenarios(
  ctx: AppCtx,
  feature: Feature,
  given: readonly ReadyScenario[],
): Promise<{ file: string; name: string; check: string }[]> {
  if (given.length === 0) return []
  if (given.length > READY_SCENARIOS_MAX) {
    throw new InvalidInputError(`hand the human at most ${READY_SCENARIOS_MAX} scenarios; split the rest into a later ready`)
  }
  const { scenarios: listed } = await listFeatureScenarios(projectForFeature(ctx, feature), feature)
  const byFile = new Map(listed.map((entry) => [entry.file, entry]))
  const seen = new Set<string>()
  return given.map(({ file: raw, check: rawCheck }) => {
    const trimmed = raw.trim().replace(/^\.\//, '')
    const file = trimmed.startsWith(`${SCENARIOS_DIR}/`) ? trimmed : `${SCENARIOS_DIR}/${trimmed}`
    const entry = byFile.get(file)
    if (!entry) {
      throw new InvalidInputError(
        `${file} is not a scenario on ${feature.branch}: commit it first (runcastle lists scenarios from the branch's commits)` +
          (listed.length ? `. The branch holds: ${listed.map((e) => e.file).join(', ')}` : ', which holds none yet'),
      )
    }
    if (seen.has(file)) throw new InvalidInputError(`${file} is listed twice; hand each scenario once`)
    seen.add(file)
    const check = rawCheck.replace(/\s+/g, ' ').trim()
    if (!check) throw new InvalidInputError(`${file} needs a line on what to check`)
    if (check.length > READY_CHECK_MAX) {
      throw new InvalidInputError(`the check for ${file} is ${check.length} characters; keep it to one line of at most ${READY_CHECK_MAX}`)
    }
    return { file, name: entry.name, check }
  })
}

/** Today's "ready": the lead's chat waits on the human (needs-you decision 8), until they write in it. */
function waitForTheHuman(ctx: AppCtx, feature: Feature, scenario: string, leadSessionId?: string): void {
  const lead = leadSessionId ?? newestThread(ctx, { featureId: feature.id }, 'chat')?.id
  if (lead) setWait(ctx, lead, readyToTestWhy(scenario), 'agent')
}

/**
 * Post the finished feature's summary in the lead's chat, as its last word,
 * with the newest review pass's package as the card's lower half when a review
 * ran (ready-hands-you-what-to-test decisions 6, 14): the chat's fold hides a
 * copy of that package posted just before it.
 */
function postSummary(ctx: AppCtx, feature: Feature, summary: FeatureSummary, leadSessionId?: string): void {
  const lead = leadSessionId ?? newestThread(ctx, { featureId: feature.id }, 'chat')?.id
  if (!lead) return
  const pass = finishedReviewPasses(ctx, feature.id)[0]
  seedFromTranscript(ctx, lead)
  appendThreadEvent(lead, { type: 'feature_summary', summary, featureId: feature.id, ...(pass ? { ticketId: pass.id } : {}) })
  emit(ctx, feature.id, {
    type: 'feature.summary_posted',
    message: pass ? 'summary posted with the review package' : 'summary posted',
    ...(pass ? { ticketId: pass.id } : {}),
  })
}

/**
 * Merge a ready feature at "Involve me in: Nothing", as runcastle: refused
 * unless the lead's checks passed and no defect is open. The merge's own news
 * reaches the feature's epic as any merge's does; the feature's chat gets a
 * line naming the merge commit and how to undo it (decision 7).
 */
async function mergeOnReady(ctx: AppCtx, feature: Feature, checksPassed: boolean): Promise<ReadyAutoMerge> {
  if (!checksPassed) {
    return {
      merged: false,
      why: 'the call did not say your checks passed (declare_ready with checksPassed: true once your tests and checks pass)',
    }
  }
  const open = openDefects(ctx, feature.id)
  if (open.length) {
    const titles = open.map((d) => `"${d.title}"`).join(', ')
    return { merged: false, why: `${open.length} defect${open.length === 1 ? ' is' : 's are'} still open (${titles}): fix or dismiss each with resolve_finding` }
  }
  try {
    const res = await mergeFeatureFlow(ctx, feature.id, { by: MERGED_BY_RUNCASTLE })
    if (res.ok) {
      noteSelfMerge(ctx, feature, res.base, res.sha ?? null)
      return { merged: true, base: res.base }
    }
    const files = res.files.length ? ` in ${res.files.join(', ')}` : ''
    return { merged: false, why: res.conflict ? `merging into ${res.base} stopped on a conflict${files}` : `the merge into ${res.base} did not land` }
  } catch (err) {
    // The merge flow marks the feature shipped before its cleanup (design
    // server, workers, worktree): a throw after that point still merged.
    const now = getFeatureRow(ctx, feature.id)
    if (now.status === 'shipped') {
      console.error(`${feature.slug} merged, but the cleanup after it failed`, err)
      return { merged: true, base: now.baseBranch ?? 'its base branch' }
    }
    return { merged: false, why: `the merge failed (${err instanceof Error ? err.message : String(err)})` }
  }
}

/** The line runcastle's own merge leaves in the feature's chat: what it merged, and the command that undoes it. */
export function selfMergeNotice(base: string, sha: string | null): string {
  return sha
    ? `Runcastle merged this into ${base} as ${sha.slice(0, 12)}. To undo it: git revert -m 1 ${sha}`
    : `Runcastle merged this into ${base}. To undo it, revert the merge commit with git revert -m 1 <sha>.`
}

/** Post {@link selfMergeNotice} in the lead's chat, when it has one: the human reads it there. */
function noteSelfMerge(ctx: AppCtx, feature: Feature, base: string, sha: string | null): void {
  const lead = newestThread(ctx, { featureId: feature.id }, 'chat')
  if (!lead) return
  seedFromTranscript(ctx, lead.id)
  appendThreadEvent(lead.id, { type: 'notice', text: selfMergeNotice(base, sha) })
}

/**
 * No "ready" while a worker works or holds work that has not landed
 * (interactive-workers decision 19): the refusal names each and what to do.
 */
function refuseWhileWorkersOpen(ctx: AppCtx, featureId: string): void {
  const open = workersHoldingReady(ctx, featureId)
  if (!open.length) return
  const named = open.map((w) => `"${w.label}" (${w.id}, ${w.status})`).join(', ')
  throw new GateError(
    `not ready while workers are open: ${named}. Land or drop each handed-back worker, ` +
      'and wait for (or drop) the ones still working, then declare ready again.',
  )
}



/** Refuse while a start after Accept is making the feature's branch and folder, which would be left behind. */
function requireNotStarting(feature: Feature): void {
  if (busyOf({ featureId: feature.id })?.kind === 'starting') {
    throw new GateError(`\`${feature.slug}\` is already starting. Try again in a moment.`)
  }
}

/**
 * Archive a feature (decision #8): allowed from any status except an
 * already-archived one. A draft has nothing on disk, so only its row changes,
 * and it is no longer up next (an-epic-s-agent-can-change-its-drafts decision 5). Ends any live session first (the same PTY-killing
 * teardown the End-session button uses), flips status to `archived`, and emits
 * `feature.archived`. All data is kept — archiving only hides the feature behind
 * the sidebar's show-archived filter; `unarchiveFeature` reverses it. The talk
 * worktree goes too when it is clean (a relaunch after unarchive re-adds it);
 * the branch is never touched.
 */
/**
 * End every session still up on the feature. Not just one: side sessions
 * (several-sessions-per-feature) run beside the main chat, and each holds a
 * terminal of its own.
 */
function endLiveSessions(ctx: AppCtx, featureId: string): void {
  for (const session of activeSessionsForFeature(ctx, featureId)) endSession(ctx, session.id)
}

export async function archiveFeature(ctx: AppCtx, featureId: string): Promise<Feature> {
  const feature = getFeatureRow(ctx, featureId)
  if (feature.status === 'archived') {
    throw new GateError(`feature ${feature.slug} is already archived`)
  }
  requireNotStarting(feature)

  // End any live session — an archived feature must not keep a terminal alive.
  endLiveSessions(ctx, featureId)

  ctx.db.update(features).set({ status: 'archived', upNext: false }).where(eq(features.id, featureId)).run()
  clearFeatureWaits(ctx, featureId)
  emit(ctx, featureId, {
    type: 'feature.archived',
    message: `feature ${feature.slug} archived`,
    data: { from: feature.status },
  })
  if (feature.status === 'draft') return { ...feature, status: 'archived', upNext: false }
  // Each stopped worker keeps a whole copy of the repo; nothing else would clean it up (decision 18).
  // After the answer (merge-answers-right-away decision 6).
  const project = projectForFeature(ctx, feature)
  void cleanUpInBackground(ctx, { featureId }, [
    { step: 'Removing workers…', run: () => removeFeatureWorkers(ctx, featureId, 'archived') },
    { step: 'Removing the feature folder…', run: () => retireArchivedWorktree(ctx, project, feature) },
  ])
  return { ...feature, status: 'archived', upNext: false }
}

/**
 * Unarchive a feature (decision #8): restore its pre-archive status, derived
 * from the record of its merge — a feature whose merge landed (`feature.shipped`)
 * is restored to `shipped`, one that never started to `draft`, everything else
 * to `active`. Emits `feature.unarchived`.
 */
export function unarchiveFeature(ctx: AppCtx, featureId: string): Feature {
  const feature = getFeatureRow(ctx, featureId)
  if (feature.status !== 'archived') {
    throw new GateError(`feature ${feature.slug} is not archived`)
  }

  const merged = latestEventTs(ctx, featureId, 'feature.shipped') !== undefined
  const restored: FeatureStatus = merged ? 'shipped' : neverStarted(feature) ? 'draft' : 'active'
  ctx.db.update(features).set({ status: restored }).where(eq(features.id, featureId)).run()
  emit(ctx, featureId, {
    type: 'feature.unarchived',
    message: `feature ${feature.slug} unarchived (${restored})`,
    data: { status: restored },
  })
  return { ...feature, status: restored }
}

/** What {@link editDraft} changes: only the keys given. A null model or effort clears the pick. */
export interface DraftEdit {
  title?: string
  oneLiner?: string
  /** The whole brief, replacing the one parked on the row. */
  brief?: string
  model?: string | null
  effort?: EffortLevel | null
}

/**
 * Change a draft in place (an-epic-s-agent-can-change-its-drafts): everything it
 * was created with but its level (`setInvolvement`) and its dependencies. A
 * rename keeps the slug and branch (decision 3), so links and edges hold.
 * Returns the draft and the keys that really changed; none changed emits nothing.
 */
export function editDraft(ctx: AppCtx, featureId: string, edit: DraftEdit): { feature: Feature; changed: (keyof DraftEdit)[] } {
  const feature = getFeatureRow(ctx, featureId)
  if (feature.status !== 'draft') throw new GateError(`\`${feature.slug}\` is not a draft, so it cannot be edited`)
  const text = (value: string | undefined, label: string): string | undefined => {
    if (value !== undefined && !value.trim()) throw new InvalidInputError(`the ${label} cannot be empty`)
    return value
  }
  const brief = text(edit.brief, 'brief')
  const next: DraftEdit = {
    title: text(edit.title, 'title')?.trim(),
    oneLiner: text(edit.oneLiner, 'one-liner')?.trim(),
    brief: brief === undefined ? undefined : briefAtLevel(brief, feature.involvement),
    model: edit.model === undefined ? undefined : edit.model?.trim() || null,
    effort: edit.effort,
  }
  if (next.model) requireAnnotatedModels(ctx, projectForFeature(ctx, feature), [next.model])
  const changed = (Object.keys(next) as (keyof DraftEdit)[]).filter(
    (key) => next[key] !== undefined && next[key] !== (feature[key] ?? null),
  )
  if (changed.length === 0) return { feature, changed }
  const set = Object.fromEntries(changed.map((key) => [key, next[key]]))
  ctx.db.update(features).set(set).where(eq(features.id, featureId)).run()
  emit(ctx, featureId, {
    type: 'feature.edited',
    message: `draft ${feature.slug} edited (${changed.map((key) => (key === 'oneLiner' ? 'one-liner' : key)).join(', ')})`,
    data: { changed },
  })
  return { feature: getFeatureRow(ctx, featureId), changed }
}

/**
 * Permanently delete a NON-SHIPPED feature (decision #8), cleaning up everything
 * runcastle created for it. Shipped features are refused — their branch is merged
 * into the base, so deleting their rows would orphan the record of shipped work
 * (archive covers those). Committed `docs/features/<slug>/` history is left
 * untouched: no removal commit, no history rewrite — branch deletion orphans the
 * branch-side doc commits naturally, and anything already on the base stays.
 *
 * Cleanup order stops live things first and deletes DB rows LAST, so a failure
 * mid-cleanup (e.g. a locked talk worktree on Windows) throws with the feature
 * row still present and the whole operation retryable:
 *   1. (none: rounds are frozen)   2. end a live session   3. stop THIS feature's test
 *   drive   4. remove the talk worktree (throws on a locked/failed removal)
 *   5. delete feature + runcastle temp branches   6. emit a PROJECT-scoped
 *   `feature.deleted` (a feature-scoped event would die with the rows)
 *   7. remove session artifact dirs + delete all DB rows keyed by the feature.
 */
export async function deleteFeature(
  ctx: AppCtx,
  featureId: string,
): Promise<{ ok: true; slug: string }> {
  const feature = getFeatureRow(ctx, featureId)
  if (feature.status === 'shipped') {
    throw new GateError(
      `feature ${feature.slug} is shipped — archive it instead (delete is for non-shipped features)`,
    )
  }
  requireNotStarting(feature)
  const project = projectForFeature(ctx, feature)

  // (1) Nothing is in flight outside the workers (removed in step 2): rounds are frozen history.
  // (2) End the live sessions (the same PTY-killing teardown Archive uses), and
  // remove the workers' containers and branches (interactive-workers decision 18).
  endLiveSessions(ctx, featureId)
  await dropEarlyAgents(ctx, featureId)
  await removeFeatureWorkers(ctx, featureId)

  // (3) Stop a test drive of THIS feature — it holds the main checkout on the
  // feature branch, which would block the branch delete (a drive of another
  // feature is left alone).
  if (git.activeTestDriveFeatureId(project.id) === featureId) {
    await git.testDrive(ctx, project, feature, 'stop')
  }

  // (4) Remove the talk worktree — throws on a locked/failed removal so DB rows
  // stay put below and the delete is retryable rather than half-applied.
  await git.removeTalkWorktree(project.repoPath, featureWorktreeDir(project.id, feature))

  // (5) Delete feature/<slug> + matching runcastle temp branches (best-effort;
  // an orphaned branch never fails the delete).
  await git.deleteFeatureBranches(project.repoPath, feature.slug)

  // (6) Announce on the PROJECT stream BEFORE the rows go — a feature-scoped
  // event would be deleted along with the feature it describes.
  emitProject(ctx, project.id, {
    type: 'feature.deleted',
    message: `feature ${feature.slug} deleted`,
    data: { featureId, slug: feature.slug },
  })

  // Each dependent's timeline records the edge the delete is about to cascade
  // away — otherwise a draft would silently stop waiting.
  for (const dependent of dependentsOf(ctx, featureId)) {
    emit(ctx, dependent.id, {
      type: 'feature.dependency.deleted',
      message: `dependency \`${feature.slug}\` deleted`,
      data: { featureId, slug: feature.slug },
    })
  }

  // (7) Remove per-session artifact dirs and the feature's scenario-data
  // folder, then delete all DB rows LAST.
  for (const s of listSessionsByFeature(ctx, featureId)) {
    try {
      rmSync(sessionDir(s.id), { recursive: true, force: true })
    } catch {
      // best-effort — a stray artifact dir is harmless; the DB rows still go
    }
  }
  try {
    rmSync(scenarioDataDir(featureId), { recursive: true, force: true })
  } catch {
    // best-effort, as above
  }
  removeFeatureReviewCaptures(ctx.db, featureId)
  deleteFeatureRows(ctx, featureId)

  return { ok: true, slug: feature.slug }
}

/**
 * Delete every DB row keyed by `featureId` — tickets, sessions, runs, events,
 * dependency edges in both directions — then the feature row itself.
 * Feature-scoped events die here; the project-scoped `feature.deleted`
 * (featureId null) survives. Edges are deleted explicitly rather than left to
 * the FK cascade, which only fires where `foreign_keys` is on.
 */
function deleteFeatureRows(ctx: AppCtx, featureId: string): void {
  ctx.db
    .delete(featureDependencies)
    .where(
      or(
        eq(featureDependencies.dependentId, featureId),
        eq(featureDependencies.dependencyId, featureId),
      ),
    )
    .run()
  ctx.db.delete(tickets).where(eq(tickets.featureId, featureId)).run()
  ctx.db.delete(sessions).where(eq(sessions.featureId, featureId)).run()
  ctx.db.delete(workers).where(eq(workers.featureId, featureId)).run()
  ctx.db.delete(runs).where(eq(runs.featureId, featureId)).run()
  ctx.db.delete(events).where(eq(events.featureId, featureId)).run()
  ctx.db.delete(features).where(eq(features.id, featureId)).run()
}

function uniqueSlug(ctx: AppCtx, projectId: string, title: string): string {
  const base = slugify(title)
  const existing = new Set(
    ctx.db
      .select({ slug: features.slug })
      .from(features)
      .where(eq(features.projectId, projectId))
      .all()
      .map((r) => r.slug),
  )
  if (!existing.has(base)) return base
  let n = 2
  while (existing.has(`${base}-${n}`)) n += 1
  return `${base}-${n}`
}

/**
 * A new feature's folder name (shorter-feature-folder-paths decisions 1, 2):
 * its slug cut short, past every folder name another feature of the project
 * holds and every folder already on disk (a deleted feature's leftover, an old
 * feature's long name).
 */
function uniqueFolder(ctx: AppCtx, projectId: string, slug: string): string {
  const held = new Set(
    ctx.db
      .select({ slug: features.slug, folder: features.folder })
      .from(features)
      .where(eq(features.projectId, projectId))
      .all()
      .map(featureFolderName),
  )
  return shortFeatureFolder(slug, (name) => held.has(name) || existsSync(worktreeDir(projectId, name)))
}

/** lowercase, non-alphanumeric runs → single hyphen, trimmed. */
function slugify(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || 'feature'
}
