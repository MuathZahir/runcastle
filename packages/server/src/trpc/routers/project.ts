import * as z from 'zod'
import { ProjectName } from '@runcastle/core'
import { drivePrerequisites } from '../../services/drive-prerequisites'
import { browseDir, listRoots } from '../../services/fsbrowse'
import * as git from '../../services/git'
import { prepView } from '../../services/prep'
import { launchProjectSession } from '../../launcher/launcher'
import { activeProjectSession } from '../../launcher/sessions'
import { conversationTranscript, listProjectConversations } from '../../services/conversations'
import {
  closeProject,
  initProjectRepo,
  listProjects,
  openProject,
  renameProject,
  reorderProjects,
} from '../../services/projects'
import { showProjectLetters } from '../../services/project-icon'
import { requireProjectById } from '../../services/repo'
import { chooseNewWorkBranch } from '../../services/routing'
import { epicDriveBranch } from '../../services/epic-branch'
import { catchUp, markCaughtUp } from '../../services/catch-up'
import { publicProcedure, router } from '../context'

export const projectRouter = router({
  list: publicProcedure.query(({ ctx }) => listProjects(ctx)),

  /**
   * The home's catch-up (a-catch-up-after-time-away): what merged without the
   * human since they last marked the project caught up, or across every open
   * project when none is named (Portfolio Home).
   */
  catchUp: publicProcedure
    .input(z.object({ projectId: z.string().optional() }))
    .query(({ ctx, input }) => catchUp(ctx, input.projectId)),

  /** "Mark caught up": the project's catch-up, or every open project's, starts empty from now. */
  markCaughtUp: publicProcedure
    .input(z.object({ projectId: z.string().optional() }))
    .mutation(({ ctx, input }) => ({ projects: markCaughtUp(ctx, { projectId: input.projectId }) })),

  // --- repo picker ----------------------------------------------------------
  // These two back the browse dialog in front of `open`. They live on the
  // project router (rather than a new top-level one) because they exist purely
  // to produce a `repoPath` for `project.open`. They read the *server's*
  // filesystem by design — see services/fsbrowse.ts for why a browser-side
  // picker cannot work here.

  /** Filesystem roots + home/common-code jump-off points for the picker rail. */
  roots: publicProcedure.query(() => listRoots()),

  /** Subdirectories of `dir` (default: home), each flagged if it is a git repo. */
  browse: publicProcedure
    .input(
      z
        .object({ dir: z.string().optional(), showHidden: z.boolean().optional() })
        .optional(),
    )
    .query(({ input }) => browseDir(input?.dir, input?.showHidden ?? false)),

  // Local branches for base and landing pickers. Feature creation keeps the
  // narrow default; project-chat landing may explicitly include feature branches.
  branches: publicProcedure
    .input(z.object({ projectId: z.string(), includeFeatureBranches: z.boolean().optional() }))
    .query(({ ctx, input }) =>
      git.listBranches(requireProjectById(ctx, input.projectId), {
        includeFeatureBranches: input.includeFeatureBranches,
      }),
    ),

  /**
   * The project's branch for new work, as the routing card shows it: the branch
   * (null while the human owes a pick), the candidates, and the branches its
   * menu offers. Reading never writes: accepting the card stores the pick.
   */
  newWorkBranch: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .query(({ ctx, input }) => git.newWorkBranch(requireProjectById(ctx, input.projectId))),

  /** The human's pick of that branch, from the orchestrator's top bar: saved as the project's. */
  chooseNewWorkBranch: publicProcedure
    .input(z.object({ projectId: z.string(), branch: z.string().min(1) }))
    .mutation(async ({ ctx, input }) => ({ branch: await chooseNewWorkBranch(ctx, input.projectId, input.branch) })),

  /**
   * Ask the remotes for branches pushed since the last fetch, for the routing
   * card's menu: it opens on what is known and reads `newWorkBranch` again once
   * this answers. Never fails; offline, it changes nothing.
   */
  fetchBranches: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .mutation(({ ctx, input }) => git.fetchRemotes(requireProjectById(ctx, input.projectId))),

  open: publicProcedure
    .input(z.object({ repoPath: z.string().min(1) }))
    .mutation(({ ctx, input }) => openProject(ctx, input.repoPath)),

  /**
   * Initialize a repository in a folder `open` refused as a non-repo, so the
   * open screen's failure note can offer the fix instead of naming it
   * (decisions 2–3). Returns the normalized path for the retry; refuses a
   * missing path and a folder that is already a repository.
   */
  initRepo: publicProcedure
    .input(z.object({ repoPath: z.string().min(1) }))
    .mutation(({ input }) => initProjectRepo(input.repoPath)),

  close: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .mutation(({ ctx, input }) => closeProject(ctx, input.projectId)),

  rename: publicProcedure
    .input(z.object({ projectId: z.string(), name: ProjectName }))
    .mutation(({ ctx, input }) => renameProject(ctx, input.projectId, input.name)),

  /** Show the project's letters, or the icon its agent already drew. */
  showLetters: publicProcedure
    .input(z.object({ projectId: z.string(), letters: z.boolean() }))
    .mutation(({ ctx, input }) => showProjectLetters(ctx, input.projectId, input.letters)),

  /**
   * Set the project rail's order: every open project's id, once each, in the
   * order the human dragged them into. A list that does not match the open
   * projects exactly is refused. Returns the open projects in the new order.
   */
  reorder: publicProcedure
    .input(z.object({ projectIds: z.array(z.string()).min(1) }))
    .mutation(({ ctx, input }) => reorderProjects(ctx, input.projectIds)),

  // `project.update` is retired (issue #46): devCommand (and model/sandbox) now
  // read/write through the `settings` router as per-project overrides.

  /**
   * Open a project intake CONVERSATION (decisions 17–20) — the session that
   * takes a lump of raw intent, grills it until it resolves into N features, and
   * creates them. It runs on a runcastle-owned branch and lands its commits on
   * the base branch when it ends; it never touches the human's checkout.
   *
   * Opens a NEW conversation by default (decision 5). `resumeSessionId` names a
   * row from {@link conversations} to pick back up instead; `fresh` says so
   * explicitly and overrules it.
   *
   * `purpose: 'triage'` is the Notes card's "Triage N notes" door: it briefs the
   * new conversation to work the project's open notes, and never resumes.
   *
   * `holdOpening` (here and on `talkToPrep`) keeps the opening for the human's
   * first message, which the web sends next: one prompt, one answer
   * (chat-as-web-components decision 12).
   */
  talkToProject: publicProcedure
    .input(
      z.object({
        projectId: z.string(),
        fresh: z.boolean().optional(),
        resumeSessionId: z.string().optional(),
        purpose: z.literal('triage').optional(),
        holdOpening: z.boolean().optional(),
      }),
    )
    .mutation(({ ctx, input: { holdOpening, ...input } }) => launchProjectSession(ctx, input, { holdOpening })),

  /** The live project conversation for this project, if one is open. */
  projectSession: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .query(({ ctx, input }) => activeProjectSession(ctx, input.projectId, 'project')),

  /**
   * Every project conversation, newest first (decision 5) — the workspace's
   * list. Includes the live one, so the list is the whole history rather than
   * "the ones that are over".
   */
  conversations: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .query(({ ctx, input }) => listProjectConversations(ctx, input.projectId)),

  /** One conversation's turns, for the read-only transcript pane; empty when its transcript is gone. */
  conversationTranscript: publicProcedure
    .input(z.object({ sessionId: z.string() }))
    .query(({ ctx, input }) => conversationTranscript(ctx, input.sessionId)),

  // --- preparation ----------------------------------------------------------
  // Repo facts the orchestrator establishes once (commands, test baseline, db
  // reset) so no burn agent re-derives them per ticket. See services/prep.ts.

  /**
   * The preparation surface the UI polls: what is still open, every established
   * finding with its provenance and staleness, and whether this project still
   * needs the call-to-action at all.
   */
  prep: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .query(({ ctx, input }) => prepView(ctx, requireProjectById(ctx, input.projectId))),

  /**
   * What this host is missing to offer a review a drive — agent-browser,
   * ffmpeg, the project's dev command — so the review page can say so before
   * the next round rather than on the trail after it. The host probe is cached.
   */
  drivePrerequisites: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .query(({ ctx, input }) => drivePrerequisites(requireProjectById(ctx, input.projectId))),

  /**
   * Tear down a preparation dry-run drive by hand (decision 9). The orchestrator
   * normally runs both halves itself, but it can die mid-run — and what it
   * leaves up is a dev server and a temp database on the human's machine, so the
   * stop half has to be reachable without it.
   */
  dryRunStop: publicProcedure
    .input(z.object({ projectId: z.string() }))
    .mutation(({ ctx, input }) =>
      git.dryRunDrive(ctx, requireProjectById(ctx, input.projectId), 'stop'),
    ),

  /**
   * Start or stop a project drive: the project's checkout driven as it is, with
   * no feature and no branch switch (project-level-test-drive decision 3). Its
   * live state is read through the one `feature.driveInfo` query.
   */
  testDrive: publicProcedure
    .input(
      z.object({
        projectId: z.string(),
        action: z.enum(['start', 'stop']),
        // A scenario file to land on once the app answers (drive-scenarios).
        scenario: z.string().optional(),
        // Started from an epic's page: drive the epic's branch (an-epic-has-its-own-branch decision 12).
        threadId: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const project = requireProjectById(ctx, input.projectId)
      const epicBranch = input.action === 'start' && input.threadId ? await epicDriveBranch(ctx, project, input.threadId) : undefined
      return git.projectDrive(ctx, project, input.action, {
        ...(input.scenario ? { scenario: input.scenario } : {}),
        ...(epicBranch ? { epicBranch } : {}),
      })
    }),
})
