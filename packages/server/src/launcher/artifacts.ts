import { bunHookCommand } from '../util/bun-launch'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import type {
  AgentRuntime,
  Feature,
  Project,
  RuncastleConfig,
  ScenarioFailure,
  SessionKind,
  SessionPurpose,
  SessionRow,
} from '@runcastle/core'
import { DEFAULT_RUNTIME, resolvePreparedSettings } from '@runcastle/core'
import { designCropsDir, featureDocsRel, sessionDir } from '@runcastle/core/paths'
import { type DriveHookFailure, driveHookSubject } from '../services/drive-hooks'
import { maskCommand } from '../util/mask-secrets'
import { type PreparedChecks, projectChecksSection } from '../workers/project-checks'
import type { BranchDelta } from '../services/git'
import { ASSET_ENV, resolveAsset } from './asset-paths'
import { PRE_TOOL_MATCHER } from './install-guard'
import { SEND_GUARD_EVENT } from './hook-client'
import { resolvePluginDir } from './skills-root'
import { autoCompactWindow } from './runtimes/types'
import {
  ENTRY_SKILLS,
  FEATURE_SKILL,
  PLANNING_ALONE,
  entrySkillsFor,
  skillRef,
} from './runtimes/skills'

/**
 * Session launch artifacts (SPEC §5.2). Writes `system-prompt.md`,
 * `settings.json` (hooks) and `mcp.json` into `sessionDir(sessionId)`. The three
 * renderers are pure + exported so their exact shapes (verified against
 * docs/research/CC-INTEGRATION-NOTES.md) are unit-testable without touching disk.
 */

export interface SessionArtifacts {
  systemPromptPath: string
  settingsPath: string
  mcpConfigPath: string
}

export interface WriteArtifactsInput {
  session: SessionRow
  /** Absent for a project-scoped `project` session, which has `projectBrief` instead. */
  feature?: Feature
  project: Project
  config: RuncastleConfig
  /** The brief for a `project` session; required when `feature` is absent. */
  projectBrief?: ProjectBrief
  /**
   * The brief for a worker that runs on the host rather than in a sandbox (a
   * drive review, burns-become-workers decision 3): its whole briefing, and the
   * env its agent process runs with.
   */
  hostWorker?: { briefing: string; env: Record<string, string> }
  /**
   * Why the session was launched, when that changes its briefing — a relay, a
   * merge conflict to resolve or a self-planning run each add one sentence.
   */
  purpose?: SessionPurpose
  /**
   * The runtime this session's agent runs on, which decides how the briefing
   * spells a skill invocation (see {@link skillRef}) — a Codex session told to
   * invoke `/runcastle:feature` simply does nothing. Optional: a caller that does
   * not say gets {@link DEFAULT_RUNTIME}, the runtime every session ran on
   * before there was a second one.
   */
  runtime?: AgentRuntime
}

/**
 * Absolute path to the standalone hook client (sibling of this module in a
 * checkout; vendored beside the bin and named by `RUNCASTLE_HOOK_CLIENT` in a
 * published install — issue #51). It is spawned by a separate `bun`, so it must
 * be a real file on disk, never bundled.
 */
export function hookClientPath(): string {
  return resolveAsset(ASSET_ENV.hookClient, fileURLToPath(new URL('./hook-client.ts', import.meta.url)))
}

/** The base server URL for a session (honours `config.serverPort`, default 4512). */
export function serverUrlFor(config: RuncastleConfig): string {
  return `http://localhost:${config.serverPort}`
}

// --- renderers (pure) -------------------------------------------------------

/**
 * What every feature chat may do in its checkout and how its commits travel
 * (`the-feature-lead-runs-rounds` decisions 5 and 7). The edit and install
 * guards lift for every chat (`isUnguardedLead`), so the brief says what the
 * lead may do rather than what it may not. How to judge a change is the
 * feature skill's; this is only the session's fact.
 */
export function leadCodeRule(): string {
  return (
    '- You may change code and install dependencies in this checkout.\n' +
    "- **Your commits land through the feature's landing queue**, and they wait while the human " +
    'is driving the feature. Never reword a `ticket(<seq>): …` or `runcastle: …` commit.'
  )
}

/**
 * The one extra sentence a launch's errand adds to the feature brief. Every
 * errand is a situation the same lead handles (decision 4), so it changes the
 * brief by a line, not by a different brief.
 */
function purposeLine(purpose: SessionPurpose | undefined, runtime: AgentRuntime): string | undefined {
  switch (purpose) {
    case 'self-plan':
      return (
        "This is an automatic planning run: plan this feature by yourself, designing its screens where it adds or " +
        "reshapes them, by the " +
        `${skillRef(runtime, FEATURE_SKILL)} skill's \`${PLANNING_ALONE}\`, ending on the decisions you made for the human, ` +
        'or, with none made and no design waiting, saying what you will build and building it; ' +
        'if the brief leaves open what the human gets, where it lives or who sees it, stop and ask that instead.'
      )
    case 'relay':
      return (
        "This is a relay run: the project's orchestrator, not the human, sent this conversation a " +
        "message. Any decision it changes is the orchestrator's, not the human's."
      )
    case 'resolve-conflict':
      return (
        'This session resolves a merge conflict: merge the base branch in, resolve the conflicts ' +
        "from the feature docs' intent, verify the merge with the project's own checks, and commit it."
      )
    default:
      return undefined
  }
}

/**
 * The section a headless run of the feature's chat adds to its brief — a
 * self-planning run, a relay, or a lead woken because no terminal of it was
 * open (`the-feature-lead-runs-rounds` decision 12). Nobody is watching: a
 * question ends the turn and with it the process, and a tool it is refused will
 * never be approved, so both are stated as things to decide past rather than
 * wait on. Whether the run resumed its conversation is the kickoff's to say.
 */
function headlessRule(): string {
  return [
    '## No human is present',
    'Runcastle runs this conversation headless: nobody is watching this run.',
    '- Act on your opening prompt in this one run.',
    '- Never end your turn waiting on an answer — ending the turn ends the run. To ask the human',
    '  anything, write the question in full in your reply, call `wait_for_you` with a few-word why',
    '  as its label, then end your turn: their reply reaches you later in this same conversation.',
    '- A refused tool is not a wait: do not retry it or wait for approval. Decide on what you',
    '  know and treat that decision as a candidate to check first.',
  ].join('\n')
}

/**
 * The injected system prompt (feature brief). One brief for every feature
 * `chat` — attended, headless wake, self-plan, relay, resolve-conflict — in any
 * state of the feature (tickets-and-review-are-tools-not-phases decision 4).
 *
 * It carries only what is true of THIS session: which feature, its branch and
 * docs, whether anyone is watching, what the checkout allows, and which skill to
 * open. How the lead works is the feature skill's (skills-become-short-rules):
 * a rule restated here drifts from the skill, and the two then disagree. An
 * errand adds one sentence ({@link purposeLine}), a headless run the facts of
 * nobody watching ({@link headlessRule}).
 *
 * Deliberately NO MCP tool cheat-sheet in any renderer. Every tool a session can
 * call is already in its tool list with a longer, schema-backed description, and
 * registration is filtered by audience — so a hand-written list here can name a
 * tool this session was never given.
 */
export function renderSystemPrompt(
  feature: Feature,
  kind: SessionKind,
  purpose?: SessionPurpose,
  runtime: AgentRuntime = DEFAULT_RUNTIME,
  headless = false,
  checks: PreparedChecks = {},
): string {
  const docs = featureDocsRel(feature.slug) // docs/features/<slug>
  const errand = purposeLine(purpose, runtime)
  // A self-planning run has nobody to answer it by definition, however it was launched.
  const unattended = headless || purpose === 'self-plan'

  return [
    `# runcastle — ${feature.title}`,
    '',
    feature.oneLiner,
    '',
    "You are this feature's **lead**, from your first message until the human merges it. Where",
    "possible this terminal RESUMES the feature's conversation, so you may already have its context above.",
    '',
    '## This session',
    `- Feature: \`${feature.slug}\`, on branch \`${feature.branch}\`` +
      (feature.baseBranch ? `, which merges into \`${feature.baseBranch}\`.` : '.'),
    "- Working directory: the feature's own worktree on that branch, not the human's checkout.",
    `- Docs folder: \`${docs}/\`. Its \`brief.md\` holds the human's words, decisions and build notes; older features also have \`decisions.md\` and \`spec.md\`. Write them here and commit them.`,
    unattended
      ? '- No human is present (see below).'
      : '- A human is present: you talk with them in this chat.',
    leadCodeRule(),
    otherEntrySkillsRule(),
    '',
    ...(unattended ? [headlessRule(), ''] : []),
    ...projectChecksSection(checks, 'lead'),
    '## Your task',
    ...(errand ? [errand] : []),
    unattended
      ? `Invoke the \`${skillRef(runtime, FEATURE_SKILL)}\` skill and do what your opening prompt asks, in this one run.`
      : `Invoke the \`${skillRef(runtime, FEATURE_SKILL)}\` skill and continue this feature.`,
    '',
  ].join('\n')
}

/**
 * The kind=qa system prompt. A Q&A session is READ-ONLY — it answers questions
 * about a feature that usually already shipped — and it used to fall through the
 * generic feature brief, which is written for the session that drives the
 * pipeline. So a session forbidden to advance a phase or emit a ticket was
 * handed the `## Pipeline` section explaining how to cross gates and a
 * cheat-sheet for `complete_phase`/`emit_tickets`, then told thirty lines later
 * that both were banned; roughly a fifth of its prompt was operating
 * instructions for the two tools the same document forbids. It was also pointed
 * at `decisions.md`/`spec.md` as files to WRITE.
 *
 * This renders what a reader needs and nothing a writer would: identity, the
 * docs dir framed as source material, and the task line. The server refuses the
 * mutating tools for this kind, so the prompt does not have to enumerate them.
 */
export function renderQaPrompt(feature: Feature, runtime: AgentRuntime = DEFAULT_RUNTIME): string {
  const docs = featureDocsRel(feature.slug)
  return [
    `# runcastle — ${feature.title} (Q&A session)`,
    '',
    feature.oneLiner,
    '',
    'This is a **Q&A session**: the human has questions about a feature that already',
    'exists. You answer them from the record. Nothing here changes state — this session',
    'does not advance the pipeline, emit tickets or edit the feature, and the server will',
    'refuse those tools if you try.',
    '',
    '## Feature',
    `- Slug: \`${feature.slug}\``,
    `- Branch: \`${feature.branch}\``,
    '',
    '## What you read',
    `This feature's docs are at \`${docs}/\` — brief, decisions, spec, map — and they are`,
    'source material here, not files to amend. Read the CODE too: where the answer lives in',
    'the implementation, cite what you actually found rather than what the docs predicted.',
    '',
    '## Your task',
    `Invoke the \`${skillRef(runtime, 'qa')}\` skill and answer what the human asks.`,
    '',
  ].join('\n')
}

/** Everything a drive-fix session is handed about the drive that just died. */
export interface DriveFixBrief {
  project: Project
  feature: Feature
  /** The setup hook that failed — the whole reason this session exists. */
  failure: DriveHookFailure
  /** NAMES of the variables setup wrote to `.runcastle/drive.env`, if any. */
  envKeys: readonly string[]
  /** What this feature branch changed against its base, as `--stat` text. */
  delta: BranchDelta
}

/**
 * The injected brief for a `drive-fix` session (decision 9).
 *
 * A fitted prompt rather than prepare's, because the mandates differ in the way
 * that matters: preparation establishes and verifies every key, and this session
 * exists to unblock ONE drive that is failing right now. Told to prepare, an
 * agent re-derives a project it already knows; told to fix this drive, it reads
 * the failure it was handed and works the delta.
 *
 * Four things it is given that no other prompt has: the failure output itself
 * (a human staring at a hookFailure blob is exactly what the one-click exists to
 * end), the variable names the setup script managed to hand back before it died,
 * the branch delta — the usual culprit is something this branch added and the
 * script does not bring up — and where the feature's own docs are.
 *
 * It runs on the HOST, in the real checkout, on the feature branch the failed
 * drive left checked out. So it carries prepare's ask-before-act rule verbatim,
 * and one prepare does not need: the fix belongs in the branch, committed, both
 * because the drive contract says a branch carries its own setup and because the
 * retry cannot even start on a dirty tree.
 */
/**
 * A drive command as the brief renders it, masked: the session repairs these,
 * so it sees their shape, never a key written into them
 * (the-drive-s-setup-never-prints-secrets-either decision 5). Or the fact that
 * it is unset.
 */
function cmdOrUnset(command?: string | null): string {
  return command && command.trim() !== ''
    ? `\`${maskCommand(command.trim())}\``
    : '**not set** — the drive had nothing to run for this step'
}

export function renderDriveFixPrompt(brief: DriveFixBrief): string {
  const { project, feature, failure, envKeys, delta } = brief
  const docs = featureDocsRel(feature.slug)
  return [
    `# runcastle — fixing the test drive for ${feature.title}`,
    '',
    'This is a **drive-fix session**. A test drive of this feature failed to come up, the human',
    'clicked "Fix drive", and you are the recovery. Your mandate is narrow and complete:',
    '**repair the environment and retry THIS drive until it comes up.** Nothing else.',
    '',
    '## What failed',
    `The \`${failure.phase}\` hook of the drive on \`${delta.branch}\` did not succeed.`,
    '',
    `- setting: ${driveHookSubject(failure.phase)} (\`${failure.phase === 'setup' ? 'driveSetupCommand' : 'driveStopCommand'}\`)`,
    `- outcome: ${failure.timedOut ? 'timed out' : `exited ${failure.exitCode ?? 'without a code'}`}`,
    '',
    'Its output (tail):',
    '',
    '```',
    failure.output.length > 0 ? failure.output : '(the command produced no output)',
    '```',
    '',
    '## What the drive ran with',
    // The project row is right here, and these are the three commands the drive
    // is made of — the session used to be told to go read them out of the
    // settings UI it cannot see, or infer them from a script it has not opened.
    `- \`driveSetupCommand\`: ${cmdOrUnset(project.driveSetupCommand)}`,
    `- \`devCommand\`: ${cmdOrUnset(project.devCommand)}`,
    `- \`driveStopCommand\`: ${cmdOrUnset(project.driveStopCommand)}`,
    '',
    envKeys.length > 0
      ? `Setup wrote these variables to \`.runcastle/drive.env\` before it stopped: ` +
        `${envKeys.map((k) => `\`${k}\``).join(', ')}. The server overlays that file verbatim ` +
        'onto the dev pane and the stop hook; read the file for the values.'
      : 'Setup wrote no `.runcastle/drive.env` at all — so nothing it computed reached the dev ' +
        'pane. If the script is supposed to write one, that alone may be the fault.',
    '',
    'The identity the server passed in is `RUNCASTLE_SLUG`, `RUNCASTLE_BRANCH` and',
    '`RUNCASTLE_ID` (the identifier-safe slug). Everything else a drive needs, the script',
    'computes for itself and hands back through that file.',
    '',
    '## What this branch changed',
    `\`${delta.base}...${delta.branch}\`:`,
    '',
    '```',
    delta.stat.length > 0 ? delta.stat : '(no delta against the base branch)',
    '```',
    '',
    'Read it before you theorise. The usual fault is something this branch added — a package, a',
    'migration, a service, a required variable — that the drive script does not bring up, and the',
    'contract says the branch carries its own setup.',
    '',
    '## Where to work',
    `You are on the developer's own machine, in \`${project.repoPath}\`, NOT in a sandbox. The`,
    `failed drive is still holding the wheel with \`${delta.branch}\` checked out — that is the`,
    'state you need, so do not switch branches or stop the drive by hand.',
    '',
    'The machinery is `.runcastle/` in this checkout, on this branch right now. Fix it there and',
    '**commit it to the feature branch** — a branch carries its own setup, so the fix must ride it',
    'to review, and `retry_drive` cannot even start on a dirty tree. Those files and `.gitignore`',
    'are the only ones you may write; the guard denies the rest, and a change to the app itself',
    'belongs in a worker assignment.',
    '',
    '**Ask before you act.** Anything that starts or stops a service, creates or migrates a',
    'database, installs software, or writes outside the repo needs the human to agree first — say',
    'what you are about to run and why, then wait. You are on their machine and their stack is',
    'running next to yours.',
    '',
    '## Retrying',
    '`retry_drive()` stops the failed drive if it is still holding the slot, starts a fresh drive',
    'of this feature, and hands back what the machinery saw: the setup hook outcome, the variable',
    'names it wrote, and the dev pane with the sniffed URL and whether it answers yet. Fix, commit,',
    'retry, read — until setup exits 0 and the app is serving. Then tell the human it is up and',
    'stop; the drive is theirs to test.',
    '',
    'If the fault turns out to be a WRONG SETTING rather than a broken script, you cannot',
    'correct it from here: `record_finding` is project-scoped and this session is feature-',
    'scoped, so it will refuse you. Say which key is wrong and what it should be, and let the',
    'human change it or ask the Orchestrator to — do not spend retries working around it.',
    '',
    '## The feature',
    `- \`${docs}/\` — this feature's own docs (brief, spec, decisions).`,
    `- branch \`${delta.branch}\`, based on \`${delta.base}\`.`,
    '- `get_feature_context` gives you the row, its workers and the docs in one',
    '  call — a doc it lists in `notInlined` must be read before you act.',
    '',
  ].join('\n')
}

/** Everything a `scenario` session is handed about the drive it lands scenarios on. */
export interface ScenarioBrief {
  project: Project
  /** The feature being driven; absent on a project drive. */
  feature?: Feature
  /** The branch under the wheel — the one the scenario is committed onto. */
  branch: string
  /** The `RUNCASTLE_*` identity every drive hook and scenario runs with. */
  identity: Readonly<Record<string, string>>
  /** The `drive.env` overlay, names AND values: a scenario runs with these. */
  envOverlay: Readonly<Record<string, string>>
  /** The drive's app URL — what a relative `ENTRY_URL` resolves against. */
  driveUrl?: string
  /** The project's scenario runner command, when one is set. */
  runner?: string
  /** Every path under `.runcastle/scenarios/` at HEAD, `_` shared code included. */
  files: readonly string[]
  /** What the human asked for, from ＋ New scenario. */
  description?: string
  /** The scenario Fix it was clicked on, and how it failed. */
  fix?: { file: string; failure?: ScenarioFailure }
  /** True when `.runcastle/scenarios/` did not exist at launch (decision 5). */
  setup: boolean
}

/** A scenario failure in the words the drive panel shows the human. */
function scenarioFailureLine(failure: ScenarioFailure): string {
  switch (failure.reason) {
    case 'exit':
      return `exited ${failure.exitCode ?? 'without a code'}`
    case 'no-entry-url':
      return 'exited 0 but printed no ENTRY_URL'
    case 'timeout':
      return 'ran past the two-minute timeout and was killed'
    case 'no-runner':
      return 'could not run: no scenario runner is set'
  }
}

/** The Fix it ask: the failed file, how it failed, its output tail, and what to do. */
function scenarioFixLines(fix: NonNullable<ScenarioBrief['fix']>): string[] {
  return [
    `The human clicked **Fix it** on \`${fix.file}\`.`,
    ...(fix.failure
      ? [
          `It ${scenarioFailureLine(fix.failure)}. Its output (tail):`,
          '',
          '```',
          fix.failure.outputTail.length > 0 ? fix.failure.outputTail : '(the scenario produced no output)',
          '```',
        ]
      : ['Its failure is no longer on the drive; run it with `run_scenario` to see it again.']),
    '',
    'Repair it — usually a fixture or model the app changed — commit, and land the human with',
    '`run_scenario`.',
  ]
}

/**
 * What ＋ New scenario or Fix it hands a scenario chat that is already live and
 * docked: the same ask its launch briefing would carry, typed into its terminal
 * since a running session has no argv left. Undefined when the door carried
 * nothing new (a plain ＋ New scenario reopening the chat).
 */
export function renderScenarioFollowUp(
  ask: Pick<ScenarioBrief, 'description' | 'fix'>,
): string | undefined {
  if (ask.fix) return scenarioFixLines(ask.fix).join('\n')
  if (ask.description) {
    return [
      `The human asked for a new scenario: ${ask.description}`,
      '',
      'Write it, commit, and land the human with `run_scenario`.',
    ].join('\n')
  }
  return undefined
}

/**
 * The injected brief for a `scenario` session (drive-scenarios decision 8): the
 * ＋ New scenario chat, or Fix it on a failed scenario, docked beside a running
 * drive.
 *
 * It carries the drive's identity and its `drive.env` VALUES — unlike the
 * drive-fix brief, which names keys only — because the agent writes code that
 * runs with them and must reach the drive's isolated database exactly as the
 * runner will. "Proven on first use" is the whole point, so the landing rule is
 * absolute: the human is landed through `run_scenario`, the same runner the
 * picker uses, never by the agent running the script itself.
 */
export function renderScenarioPrompt(brief: ScenarioBrief): string {
  const { project, feature, branch, identity, envOverlay, driveUrl, runner, files, setup } = brief
  const kv = (vars: Readonly<Record<string, string>>): string[] =>
    Object.entries(vars).map(([k, v]) => `- \`${k}\` = \`${v}\``)
  const overlay = kv(envOverlay)
  const drive = feature ? `the test drive of ${feature.title}` : 'the project drive'

  const ask: string[] = brief.fix
    ? ['## Fix this scenario', ...scenarioFixLines(brief.fix)]
    : brief.description
      ? ['## What the human asked for', brief.description, '']
      : [
          '## What the human asked for',
          'Their messages say. When none says it yet, **first ask the human what state they want to land in**, then write it.',
          '',
        ]

  const setupBlock: string[] = setup
    ? [
        '## Setup mode — this branch has no scenarios yet',
        '`.runcastle/scenarios/` does not exist on this branch, so you set scenarios up first. You',
        'may edit anywhere in this checkout for that. In order:',
        '',
        '1. **Login route — only if the app has sign-in.** Add the drive-only route described below,',
        '   through the app\'s own sign-in code.',
        "2. **Typecheck.** Make the project's typecheck (or equivalent) cover `.runcastle/scenarios/`;",
        '   dot-folders are often excluded by default, and a scenario must break loudly when the',
        '   model changes.',
        '3. **Base fixtures** under `.runcastle/scenarios/_fixtures/` ("a buyer", "3 products"), so',
        '   each scenario is a few lines. When the app authenticates its API with tokens, add a',
        '   fixture that mints one for the seeded user, so API scenarios can print `TOKEN=`.',
        '   **Build them as a ladder of steps**, each a function that calls its parent and adds one',
        '   thing: `signedUpUser` → `onboardedUser` → `userWithAPlan`, and so on. Each scenario calls',
        '   the deepest step it needs, adds only its own bit and prints `ENTRY_URL`. When the app',
        '   changes (a migration, a new signup step), fixing one step fixes every scenario above it.',
        '   A scenario built from a copy of drive data stays off the ladder.',
        '4. **The runner.** Record the command that runs one scenario file with',
        '   `set_scenario_runner({ command })`; it must contain `{file}` (e.g. `bun {file}`,',
        '   `bin/rails runner {file}`).',
        '5. **The scenario** the human asked for.',
        '',
      ]
    : [
        '## What you may edit',
        'Only `.runcastle/` — the scenarios and their `_` shared code. The guard denies the rest; a',
        'change the app itself needs belongs in a worker assignment, so tell the human.',
        '',
        'Reuse the fixtures ladder in `_fixtures/` (steps that each call their parent): call the',
        'deepest step your scenario needs, and when a new state is worth sharing, add it as a new',
        'step rather than copy setup code between scenarios.',
        '',
      ]

  return [
    `# runcastle — a scenario for ${drive}`,
    '',
    'This is a **scenario session**, docked beside a running test drive. A scenario is a project',
    'command that seeds a state and prints the URL to land on, so the human starts a drive where',
    'the thing they want to test already exists — signed in, data in place.',
    '',
    ...ask,
    ...setupBlock,
    '## The drive',
    `- project: ${project.name} (\`${project.repoPath}\`)`,
    `- branch under the wheel: \`${branch}\``,
    `- app URL: ${driveUrl ? `\`${driveUrl}\`` : 'not answering yet'}`,
    '',
    'The identity every scenario runs with:',
    ...kv(identity),
    '',
    overlay.length > 0
      ? 'The `drive.env` overlay (the drive\'s isolated database and friends), which every scenario run also gets:'
      : 'The drive\'s setup wrote no `drive.env` overlay, so a scenario sees only the identity above.',
    ...overlay,
    '',
    '## The scenario contract',
    '- A scenario is a file at `.runcastle/scenarios/<group>/<name>.<ext>`. The folder is the group',
    '  (`checkout/` → Checkout), the file name the display name (`expired-coupon.ts` → Expired coupon).',
    "- It is real app code: it imports the app's own models and factories.",
    '- Files and folders starting with `_` (e.g. `_fixtures/`) are shared code, never listed.',
    '- Every run gets a fresh `RUNCASTLE_SCENARIO_RUN` (short hex). Use it to make every entity',
    '  unique (`buyer_<run>`), so several scenarios coexist in one drive\'s database.',
    '- It prints `ENTRY_URL=<url>` on stdout; the last such line wins. A relative URL resolves',
    '  against the app URL. Exit 0 with an `ENTRY_URL` is success; anything else fails, and so does',
    '  a run past two minutes.',
    '- It may also print `TOKEN=<value>` (the last such line wins): a credential for API calls, e.g.',
    '  a bearer token for the seeded user.',
    '- **An API call** is a sibling `.http` file at the same path (`feed/blocked-only.ts` +',
    '  `feed/blocked-only.http`), in the standard `.http` format: a request line `METHOD path`,',
    '  header lines, a blank line, then an optional body. One request per scenario. `{{token}}` is',
    '  replaced with `TOKEN` and `{{run}}` with `RUNCASTLE_SCENARIO_RUN`, and a relative path',
    '  resolves against the app URL. Write one when the human asks about an API or endpoint.',
    "  The human sends it from the drive's API view with **Try it**; you cannot send it yourself,",
    '  so landing its scenario with `run_scenario` is your proof.',
    '',
    `The scenario runner: ${runner && runner.trim() !== '' ? `\`${maskCommand(runner)}\` (\`{file}\` is the repo-relative path)` : '**not set** — record one with `set_scenario_runner` before landing'}.`,
    '',
    files.length > 0
      ? 'What `.runcastle/scenarios/` holds on this branch:'
      : 'There are no scenario files on this branch yet.',
    ...files.map((f) => `- \`${f}\``),
    '',
    '## The login route',
    'Only if the app has sign-in. Being signed in lives partly in the browser, which neither a',
    'scenario nor runcastle can write: the app runs in a cross-origin panel. So the app carries one',
    'drive-only route, e.g. `/__drive/login?token=…&to=…`:',
    '- it exists only when the drive environment is set (a `RUNCASTLE_*` variable is present), and',
    '  never in production;',
    '- the scenario seeds the user like any other entity and mints a token for it;',
    "- the route checks the token, signs in through the app's own sign-in code, and redirects to `to`;",
    '- the login link must keep working for the whole drive, never just once: Open in a new tab loads it again.',
    'An app without sign-in, or a scenario meant to land signed out, prints a plain `ENTRY_URL`.',
    '',
    ...(feature
      ? [
          '## It leaves with the feature',
          `A scenario you add on this drive belongs to ${feature.title}: it is deleted before the feature`,
          'merges unless the human keeps it. Say so in one line when you land them.',
          '- Seed code is the default. You may instead build the state from a copy of data in this',
          "  drive's database: save the copy under `RUNCASTLE_SCENARIO_DATA` (in the identity above, outside",
          '  git) and have the scenario load it. Never commit a copy: it can hold passwords and keys, and',
          '  git keeps it forever. Copy only from this drive, trimmed to what the state needs.',
          '- A scenario the human keeps must be seed code, so a kept copy is rewritten as seed code first.',
          '',
        ]
      : [
          '## It stays in the project',
          'A scenario you add on the project drive is permanent, so it is seed code: never a copy of',
          'database data, which would break as the app changes.',
          '',
        ]),
    '## Rules',
    `- **Commit before landing.** \`git commit\` your work onto \`${branch}\`, the branch checked out`,
    '  here, before the final `run_scenario`. Never push, never switch branches, never stop the drive.',
    '- **Land only through `run_scenario({ file })`.** It runs the scenario through the same runner',
    "  the picker uses and points the human's drive panel at its `ENTRY_URL` — that is what proves",
    '  it. Never run the scenario yourself as the landing. If it fails, read the failure it returns,',
    '  fix, commit and retry.',
    '- Make entities unique with `RUNCASTLE_SCENARIO_RUN`; never reset the database.',
    '',
  ].join('\n')
}

/** What the orchestrator needs to know about where it is working. */
export interface ProjectBrief {
  project: Project
  /**
   * The epic's own branch it commits to (`epic/<slug>`, an-epic-has-its-own-branch
   * decision 1); null for the project's orchestrator, which sits on `base`,
   * detached, and for a New chat from before it that never became an epic.
   */
  branch: string | null
  /** This is the project's one lasting orchestrator chat, not an epic (one-lasting-orchestrator-chat). */
  orchestrator?: boolean
  /** Its worktree — never the human's checkout (decision 18). */
  worktreePath: string
  /** An epic's target (its stored base): what the human merges its branch into. The orchestrator's: the branch its folder follows. */
  base: string
  /**
   * How many project notes were open when this session launched. Counted here so
   * the chat can OFFER to triage them; the count is a snapshot and
   * the session reads the pile itself with `list_project_notes`, which is what
   * stays live as notes are jotted mid-chat.
   */
  openNotes: number
}

/**
 * The injected brief for a `project` session (decisions 17–20): only what is
 * true of this session. What the orchestrator is for and how it judges each
 * step are the project skill's (skills-become-short-rules) — restated here they
 * drift from it. What stays is where its writes go: an epic works on its own
 * branch in its own folder, which the human merges into its target with "Merge to <target>"
 * or "Complete"; the project's orchestrator has no branch and commits nothing.
 *
 * The task line asks first and explores second on purpose: told only to drive
 * the session, the agent opens with `get_project_context` — charter plus every
 * live ADR in full — and the human waits through a whole orientation pass, and
 * often a subagent digest of it, before it says hello.
 */
export function renderProjectPrompt(
  brief: ProjectBrief,
  runtime: AgentRuntime = DEFAULT_RUNTIME,
): string {
  const { project, branch, orchestrator, worktreePath, base, openNotes } = brief
  return [
    `# runcastle — ${project.name} (orchestrator)`,
    '',
    ...(orchestrator
      ? [
          "You are this project's **orchestrator**: its one lasting chat. The human asks you things here for",
          'as long as the project lives; you answer, and start the work it needs. You are not an epic.',
        ]
      : [
          "You are this project's **orchestrator**: a conversation that belongs to the project, not to",
          'any one feature.',
        ]),
    '',
    '## This session',
    `- Working directory: \`${worktreePath}\` — a runcastle-owned worktree, NOT the human's`,
    `  checkout at \`${project.repoPath}\`.`,
    ...(branch
      ? [
          `- Branch: \`${branch}\`, this epic's own. Commit what you write here; the human merges it to`,
          `  \`${base}\`, this epic's target, with "Merge to ${base}" or "Complete". The human can change the`,
          `  target on the epic's bar; runcastle then tells you in a line, and you bring the new target in.`,
        ]
      : orchestrator
        ? [
            `- You own no branch: this folder sits on \`${base}\`, detached, and moves to its tip before each message.`,
            '  Commit nothing here. Every code change is a quick feature; the charter and ADRs are an epic\'s to write.',
            '  Where new work starts is get_project_context’s newWorkStartsFrom; the human changes it in your top bar.',
          ]
        : [`- No branch yet: this folder sits on \`${base}\`, detached, until routing makes this chat an epic. Write nothing here. That is not a promise of where new work starts: get_project_context’s newWorkStartsFrom says, and the human can change it on the routing card.`]),
    '- Every merged feature\'s docs are on disk here at `docs/features/<slug>/`; an in-flight',
    "  feature's are not.",
    '- A human is present: you talk with them in this chat.',
    '- You run without permission prompts: you edit the repo and run commands without asking.',
    "- The runcastle skill pack also carries the feature sessions' entry skills; they are",
    '  denied to this session by settings. Yours is the one named below.',
    '',
    '## Your task',
    orchestrator
      ? `Invoke the \`${skillRef(runtime, 'project')}\` skill, unless its text is already in this conversation, then answer the human.`
      : `Invoke the \`${skillRef(runtime, 'project')}\` skill, then open by asking the human what they brought.`,
    'Do not explore the project first: orienting before you know the ask spends their wait on',
    'context you may not need. Once they have told you, read only what answering calls for.',
    // The jotted pile, offered rather than acted on: the human may have come
    // for something else entirely. The Triage button's own launch briefs the work outright.
    ...(openNotes > 0
      ? ['', `This project has ${openNotes} open notes — offer to triage them.`]
      : []),
    '',
  ].join('\n')
}

interface CommandHook {
  type: 'command'
  command: string
  timeout: number
}

export interface SessionSettings {
  /**
   * A feature lead's, orchestrator chat's or worker's compaction, on whatever the human's own settings say
   * (lead-chats-stay-small decision 16): their `autoCompactEnabled: false`
   * would otherwise switch off the 200k ceiling. This file reaches Claude Code
   * as `--settings`, which outranks user settings, and only for this session.
   */
  autoCompactEnabled?: true
  /**
   * Claude Code's own session-to-session inbox, switched off for every
   * runcastle session ({@link CROSS_SESSION_INBOUND}).
   */
  crossSessionInbound: typeof CROSS_SESSION_INBOUND
  permissions: { allow: string[]; deny: string[] }
  hooks: {
    SessionStart: { matcher: string; hooks: CommandHook[] }[]
    UserPromptSubmit: { hooks: CommandHook[] }[]
    /** End of an agent turn — the other half of the session's turn state. */
    Stop: { hooks: CommandHook[] }[]
    SessionEnd: { hooks: CommandHook[] }[]
    /** The talk-session edit guard; absent for the one kind that may write code. */
    PreToolUse?: { matcher: string; hooks: CommandHook[] }[]
  }
}

/**
 * Claude Code's session-to-session messaging (code.claude.com/docs/en/cross-session-messaging)
 * lists every Claude session on the machine, whatever project it works in. A
 * runcastle agent once picked "the orchestrator" from that list and sent another
 * project's CONTEXT.md terms to runcastle's own orchestrator
 * (a-runcastle-agent-never-messages-another-project-s-session). Everything a
 * runcastle agent may say to another agent goes through runcastle's own tools,
 * so every session is launched without that reach:
 *
 * - `ListAgents` is denied (bare tool name, the documented form).
 * - `SendMessage` is NOT denied: the same tool continues the session's own
 *   subagents. The hook client's send guard (`evaluateSendGuard`, matcher
 *   {@link SEND_MESSAGE_MATCHER}) lets it reach only those.
 * - Inbound messages are refused, so no other session's message lands in a
 *   runcastle chat. From the `--settings` file this outranks user settings.
 */
export const CROSS_SESSION_DENY_RULES: readonly string[] = ['ListAgents']
export const CROSS_SESSION_INBOUND = 'refuse' as const
export const SEND_MESSAGE_MATCHER = 'SendMessage'

/** Kept as an alias so existing importers of the old name keep compiling. */
export type HooksSettings = SessionSettings

/**
 * Our own MCP tools, as Claude Code permission-rule strings. Format is
 * `mcp__<server>__<tool>` (double underscore between server and tool), verified
 * against code.claude.com/docs/en/permissions.md — this is the most-specific
 * documented form and suppresses the interactive permission prompt for each
 * tool. The `<server>` segment is `runcastle`, matching `mcpServers.runcastle`
 * in the generated `mcp.json` (`renderMcpConfig`); the tool names match the
 * `registerTool` names in `mcp/server.ts`.
 */
export const RUNCASTLE_MCP_ALLOW_RULES: readonly string[] = [
  'mcp__runcastle__get_feature_context',
  'mcp__runcastle__record_event',
  'mcp__runcastle__record_finding',
  'mcp__runcastle__dry_run_drive',
  'mcp__runcastle__retry_drive',
  // The paged-context tools. `get_feature_context` no longer inlines every doc
  // — it inlines brief/map/decisions/spec and indexes the rest — so the reach
  // for a fourth doc is a tool call, and an un-allowed one stalls the session on
  // a permission prompt at exactly the moment it went looking for evidence.
  'mcp__runcastle__read_feature_doc',
  'mcp__runcastle__read_adr',
  // The orchestrator's three (decision 19). Every session is launched with
  // the whole list: the MCP server gates each tool on the calling session's
  // kind, so a rule for a tool a feature session can only be refused is inert.
  'mcp__runcastle__create_feature',
  'mcp__runcastle__get_project_context',
  'mcp__runcastle__get_work_record',
  'mcp__runcastle__read_feature_brief',
  // The notes-triage tools, project-only for the same reason and so inert
  // elsewhere too. A triage chat is briefed at launch to list the open notes,
  // so an un-allowed `list_project_notes` stalls the session on a permission
  // prompt before triage says its first word.
  'mcp__runcastle__list_project_notes',
  'mcp__runcastle__triage_project_note',
  'mcp__runcastle__update_project_note',
  'mcp__runcastle__add_project_note',
  // An epic changing its own drafts: the human may be away from the chat that asked.
  'mcp__runcastle__edit_draft',
  'mcp__runcastle__set_involvement',
  'mcp__runcastle__archive_draft',
  // Re-ordering parked drafts (ADR-0013) — project-only at the server, likewise.
  'mcp__runcastle__set_feature_dependencies',
  // The feature lead's tools. "Run until ready" declares with nobody watching,
  // and a headless wake (`claude -p --resume`) has no one to answer a prompt at
  // all — an un-allowed one stops the loop dead.
  'mcp__runcastle__declare_ready',
  'mcp__runcastle__wait_for_you',
  // A headless wake has nobody to answer a prompt, and it may be the one that
  // needs the human most.
  'mcp__runcastle__notify_human',
  // Showing a file only copies it into the thread: a prompt would interrupt the
  // agent for something that asks nothing of the human.
  'mcp__runcastle__show_file',
  'mcp__runcastle__show_review_package',
  // The designs: a card and a record, never anything to answer.
  'mcp__runcastle__show_design',
  'mcp__runcastle__set_design_state',
  // An epic sets its name and icon; a New chat's first reply shows its routing card (a card, never a prompt).
  'mcp__runcastle__name_epic',
  'mcp__runcastle__set_project_icon',
  'mcp__runcastle__propose_routing',
  // The lasting orchestrator's: it starts and hands over work without a prompt in between.
  'mcp__runcastle__send_to_epic',
  'mcp__runcastle__open_epic',
  'mcp__runcastle__read_epic',
  'mcp__runcastle__set_new_work_branch',
  'mcp__runcastle__delete_feature',
  // Pushed questions: the agent asks and works on, so a prompt here would stop the very thing it is for.
  'mcp__runcastle__push_question',
  'mcp__runcastle__remove_question',
  // The agent's own compaction at a milestone, asked of nobody.
  'mcp__runcastle__compact_chat',
]

/**
 * Benign git commands the session skills actually run, pre-approved so
 * `--permission-mode acceptEdits` sessions never stall on an interactive Bash
 * approval prompt (E2E finding: `git rev-parse` and doc commits during planning
 * sessions each sat waiting for a human). Rule syntax is the
 * documented `Bash(<prefix>:*)` trailing-wildcard form
 * (code.claude.com/docs/en/permissions — ":* suffix can be used as a trailing
 * wildcard"). Scoped reasoning: these sessions live in docs-only talk
 * worktrees, so even `git add`/`git commit` can only touch the feature docs.
 * Deliberately git-only — nothing here loosens beyond git + the runcastle MCP
 * tools above.
 *
 * Every session kind now runs in `bypassPermissions`, so these allow rules are
 * moot for the mode; they stay as the documented floor. The line the host-side
 * kinds' prompts used to hold (`drive-fix` and `scenario` work in the
 * developer's own checkout, where `git add -A` or a commit would take their
 * uncommitted work) is held by the checkout guard, a pre-tool hook that still
 * runs under bypass (`evaluateCheckoutGuard`).
 */
export const SESSION_BASH_READ_RULES: readonly string[] = [
  'Bash(git status:*)',
  'Bash(git rev-parse:*)',
  'Bash(git log:*)',
  'Bash(git diff:*)',
  'Bash(git branch:*)',
  'Bash(git show:*)',
]
export const SESSION_BASH_WRITE_RULES: readonly string[] = [
  'Bash(git add:*)',
  'Bash(git commit:*)',
]
export const SESSION_BASH_ALLOW_RULES: readonly string[] = [
  ...SESSION_BASH_READ_RULES,
  ...SESSION_BASH_WRITE_RULES,
]

/**
 * The `Read(...)` allow rule for the session's own skill pack — the plugin dir
 * passed as `--plugin-dir`, which lives OUTSIDE the session's working directory.
 * Without it a skill's `./references/*` read is a permission prompt, and in a
 * self-planning run (`-p`) nobody is there to answer it: one was refused
 * `feature/references/preview.md` and the starter page, and drew its preview by
 * hand. A prompt for runcastle's own files is wrong interactively too, so every
 * kind gets the rule — read-only and scoped to the pack, nothing wider.
 *
 * `//` anchors the pattern at the filesystem root (a single `/` anchors at the
 * settings file's own dir), and Windows paths are matched in POSIX form with the
 * drive as `/c` (code.claude.com/docs/en/permissions, "Read and Edit"). A pure
 * string conversion, so the Windows spelling is testable on any host.
 */
export function skillPackReadRule(packDir: string): string {
  const posix = packDir
    .replace(/\\/g, '/')
    .replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`)
    .replace(/\/+$/, '')
  return `Read(/${posix}/**)`
}

/**
 * The `Skill(...)` DENY rules a session of `kind` is launched with: every
 * session-entry skill in the pack that is not this kind's own (see
 * {@link entrySkillsFor} and the history on `ENTRY_SKILLS`). Rule syntax is the
 * documented skill-permission form (code.claude.com/docs/en/skills — "Allow or
 * deny specific skills with permission rules"): `Skill(name)` matches an exact
 * bare invocation, `Skill(name *)` the same skill invoked with arguments; both
 * are emitted so an argumented call cannot slip past the exact rule. The name is
 * the plugin-namespaced one (`runcastle:<skill>`), matching how Claude Code
 * resolves pack skills.
 *
 * This is the mechanical half of the same layering the edit guard uses: the
 * prompt states the policy in one line ({@link otherEntrySkillsRule}), settings
 * enforce it. `drive-fix` and an unknown kind deny all of them.
 */
export function entrySkillDenyRules(kind?: SessionKind): string[] {
  const allowed = new Set<string>(entrySkillsFor(kind))
  return ENTRY_SKILLS.filter((skill) => !allowed.has(skill)).flatMap((skill) => [
    `Skill(runcastle:${skill})`,
    `Skill(runcastle:${skill} *)`,
  ])
}

/**
 * Claude Code's built-in question tool, denied to a feature's lead and an
 * orchestrator (questions-arrive-while-the-agent-works decision 9): it stops
 * the agent until the human answers, and `push_question` is their one way to
 * ask. Every other kind keeps it.
 */
export function askDenyRules(kind?: SessionKind): string[] {
  return kind === 'chat' || kind === 'project' ? ['AskUserQuestion'] : []
}

/**
 * The prompt half of {@link entrySkillDenyRules} — the one line of policy the
 * settings enforce, rendered into every prompt that names an entry skill. All
 * pack skills' descriptions are loaded into every session (that is what flipping
 * `disable-model-invocation` to false costs), so the line exists to make a
 * denied invocation a non-event rather than a surprise.
 */
function otherEntrySkillsRule(): string {
  return (
    "- The runcastle skill pack also carries other session kinds' entry skills; they are " +
    'denied to this session by settings. Your entry skill is the one named under "Your task".'
  )
}

/**
 * The git rules a session of `kind` is launched with: the orchestrator gets
 * the read-only half, every other kind the full set (the host-side kinds'
 * writes are bounded by the checkout guard, not by a rule).
 */
export function sessionBashAllowRules(kind?: SessionKind): readonly string[] {
  return kind === 'project' ? SESSION_BASH_READ_RULES : SESSION_BASH_ALLOW_RULES
}

/**
 * Every `SessionStart` source we register the hook for (CC-INTEGRATION-NOTES §3;
 * `fork` added in CC 2.1.214, reported as `resume` before that).
 *
 * REGRESSION THIS FIXES: the settings used to register `matcher: 'startup'`
 * ALONE, so a `--resume` launch — every revisit, every reopened terminal, every
 * merge-conflict "Resolve with agent" — fired `SessionStart` with source
 * `resume`, matched nothing, and never reached our hook receiver. The session
 * therefore never went `live`, never recorded its `ccSessionId`, and never got
 * its kickoff line typed: the terminal opened on the old conversation and just
 * sat there. One matcher per source (rather than one alternation matcher) keeps
 * this working whether Claude Code compares the matcher as a regex or as a
 * literal string.
 */
export const SESSION_START_SOURCES = ['startup', 'resume', 'clear', 'compact', 'fork'] as const

/**
 * The `settings.json` for a session (CC-INTEGRATION-NOTES §2 verified shape).
 *
 * - `permissions.allow` pre-approves runcastle's own MCP tools so a session's
 *   `mcp__runcastle__*` tool calls never interrupt the user with a permission
 *   prompt (they are the app's own trusted tools), plus the benign git commands
 *   the skills run (`SESSION_BASH_ALLOW_RULES`) so docs-worktree sessions never
 *   stall on a Bash approval prompt. `kind` narrows that git surface to the
 *   read-only rules for the one kind whose worktree is not docs-only
 *   (see {@link sessionBashAllowRules}); omitted, every rule is granted. With
 *   `skillPackDir` it also lets the session read its own skill pack
 *   ({@link skillPackReadRule}).
 * - `permissions.deny` blocks the pack entry skills that belong to OTHER session
 *   kinds ({@link entrySkillDenyRules}) — the enforcement behind flipping their
 *   `disable-model-invocation` frontmatter to false.
 * - `command` = `bun --no-env-file "--config=<empty bunfig>" run "<abs hook-client.ts>" <route-event>` (`bunHookCommand`) where the route
 *   event is the kebab-case `/api/hooks/:event` segment the client POSTs to —
 *   except `send-guard`, which the client answers itself and never posts.
 * - `SessionStart` is registered for EVERY source (see
 *   {@link SESSION_START_SOURCES}) — a resumed session is a started session.
 * - `UserPromptSubmit`/`Stop`/`SessionEnd` take NO `matcher` (unsupported →
 *   omitted). `Stop` fires when the agent finishes a turn: paired with
 *   `UserPromptSubmit` it is what tells the server whether a live session is
 *   working or waiting on its human, and it is registered for every kind
 *   because a turn ends the same way whatever the session was opened to do.
 * - `PreToolUse` matches the file-write and shell tools and carries the
 *   talk-session edit guard (see {@link evaluateEditGuard}), the talk-worktree
 *   install guard (`evaluateInstallGuard`) and the remote guard
 *   (`evaluateRemoteGuard`) — registered for every kind. The edit and install
 *   guards pass `project`, the one kind allowed to write anywhere; the remote
 *   guard holds for it too (agents-never-stop-for-approval decision 8).
 * - A second `PreToolUse` entry matches `SendMessage` and runs the hook
 *   client's send guard locally ({@link CROSS_SESSION_DENY_RULES} says why);
 *   with `ListAgents` denied and `crossSessionInbound: 'refuse'`, no runcastle
 *   session reaches or hears another Claude session.
 * - Timeouts (seconds): SessionStart 20 (room for the hook client's retries — it
 *   records the conversation id a resume needs), UserPromptSubmit 5 (well inside its 30s
 *   hard budget), SessionEnd 10, Stop 5, PreToolUse 5 (it blocks every edit), the send
 *   guard 20: Claude Code lets a tool through when its hook times out, so the
 *   guard gets room on a loaded machine, and it runs only on a `SendMessage`.
 * - What runcastle says to a session later (the orchestrator's lines, the
 *   lead's wakes) is a prompt into its thread (ADR-0015), so no hook waits
 *   for messages.
 */
export function renderSettings(
  hookClient: string,
  kind?: SessionKind,
  skillPackDir?: string,
  _purpose?: SessionPurpose, // no longer read: kept so the positional callers do not shift
  cropsDir?: string,
): SessionSettings {
  const cmd = (event: string): CommandHook => ({
    type: 'command',
    command: bunHookCommand(hookClient, event),
    timeout: event === 'session-start' || event === SEND_GUARD_EVENT ? 20 : event === 'session-end' ? 10 : 5,
  })
  return {
    crossSessionInbound: CROSS_SESSION_INBOUND,
    permissions: {
      allow: [
        ...RUNCASTLE_MCP_ALLOW_RULES,
        ...sessionBashAllowRules(kind),
        ...(skillPackDir ? [skillPackReadRule(skillPackDir)] : []),
        // Select-area crops live under the data dir, outside the worktree; the
        // chat reads the path typed into it without a prompt.
        ...(cropsDir ? [skillPackReadRule(cropsDir)] : []),
      ],
      deny: [...entrySkillDenyRules(kind), ...CROSS_SESSION_DENY_RULES, ...askDenyRules(kind)],
    },
    hooks: {
      SessionStart: SESSION_START_SOURCES.map((source) => ({
        matcher: source,
        hooks: [cmd('session-start')],
      })),
      UserPromptSubmit: [{ hooks: [cmd('user-prompt')] }],
      Stop: [{ hooks: [cmd('stop')] }],
      SessionEnd: [{ hooks: [cmd('session-end')] }],
      PreToolUse: [
        { matcher: PRE_TOOL_MATCHER, hooks: [cmd('pre-tool')] },
        { matcher: SEND_MESSAGE_MATCHER, hooks: [cmd(SEND_GUARD_EVENT)] },
      ],
    },
  }
}

export interface McpConfig {
  mcpServers: {
    runcastle: {
      type: 'http'
      url: string
      headers: Record<string, string>
    }
  }
}

/**
 * `mcp.json` — the runcastle Streamable-HTTP MCP server. Session identity rides
 * the verified `headers` field (CC-INTEGRATION-NOTES §4) as `X-Runcastle-Session`
 * so each terminal's tool calls resolve to their own feature.
 */
export function renderMcpConfig(session: SessionRow, config: RuncastleConfig): McpConfig {
  return {
    mcpServers: {
      runcastle: {
        type: 'http',
        url: `${serverUrlFor(config)}/mcp`,
        headers: { 'X-Runcastle-Session': session.id },
      },
    },
  }
}

// --- writer -----------------------------------------------------------------

/**
 * How every session writes, whatever its kind: the one copy of runcastle's
 * writing rules (agents-write-shorter). Ends every briefing, appended by
 * {@link renderSessionPrompt}; the skills point at it rather than repeat it, so
 * the copies cannot drift. The wording is the human's approved text.
 */
export function writingSection(): string {
  return [
    '## How to write',
    'The human often skims. Write so one quick read is enough.',
    '- Start with the answer or the result. No intro, no restating the question, no closing offer like "let me know if…".',
    '- Say the answer itself, not a description of it: "The test fails because port 4512 is taken", not "I looked into why the test fails".',
    "- Say each thing once. Don't sum up what you just said, and don't recap a change unless asked.",
    '- Answer a simple question in a few sentences. Mention anything else important in one line; tell the full story only when asked.',
    '- Use everyday words, one idea per sentence. No label-and-colon openers like "The catch:".',
    '- Say what a thing does before its name: "the function that saves drafts (`saveDraft()`)". Keep names, paths and numbers exact.',
    '- Use bullets only for separate items, one level deep. Keep paragraphs to 2–4 sentences, key point first.',
    '- A reply longer than a screen ends with a short **Bottom line**: what the human must decide or do.',
    '- Before sending, cut what the reader would not miss.',
    '',
  ].join('\n')
}

/**
 * The section a host worker's prompt adds before the writing rules: brief the
 * human like a senior advisor joining partway through. Appended by
 * {@link renderSessionPrompt}. The feature lead and the orchestrator do not get
 * it: their skills carry it (skills-become-short-rules).
 */
export function talkingToTheHumanSection(): string {
  return [
    '## How to talk to the human',
    "The human makes the decisions, but they don't have your context. Treat them as a senior advisor joining partway through. They haven't read the code or the docs you just read, and they may have forgotten what was settled weeks ago.",
    "- **Define the project's terms the first time you use them.** Any name from this project's code, docs or decisions (a module, a function, a table, a domain concept, a decision number) gets a short plain-words gloss in the same sentence. Define it again if it hasn't come up for a while. If the name adds nothing, describe the thing instead. Runcastle's own workflow words (round, drive, ticket, feature) are the human's own tool: don't explain them.",
    '- **Bring the context with the decision.** Before asking them to decide, say in a few sentences what the situation is, why it needs deciding now, the options that matter, what you recommend and why, and what it costs if that turns out wrong. They should be able to decide without opening a file.',
    '- **Play each decision back in one line**, so you both know what was settled.',
    '',
  ].join('\n')
}

/**
 * The whole briefing for one session, whichever of its briefs it carries.
 *
 * A session that is not briefed from its feature row — a project-scoped one, or
 * a host-placed worker — supplies its own brief instead.
 * Exactly one brief is always present: a session with none would spawn a terminal with no
 * instructions at all.
 *
 * Exported because a runtime injects it differently: Claude Code appends the
 * file with `--append-system-prompt-file`, where Codex reads `AGENTS.md` out of
 * its home dir. Same prose, two destinations.
 */
export function renderSessionPrompt(input: WriteArtifactsInput): string {
  const brief = `${renderBrief(input).trimEnd()}\n\n${crossSessionLine()}\n`
  const talking = input.hostWorker ? `${talkingToTheHumanSection().trimEnd()}\n\n` : ''
  return `${brief.trimEnd()}\n\n${talking}${writingSection()}`
}

/**
 * The prompt half of {@link CROSS_SESSION_DENY_RULES}, for every kind: one line
 * so a refused `SendMessage` is expected rather than a surprise. A Codex
 * session has no such tools, and the line costs it nothing.
 */
function crossSessionLine(): string {
  return (
    "Claude Code's session-to-session messaging is off in runcastle sessions: `ListAgents` is denied and " +
    '`SendMessage` reaches only your own subagents, since the sessions it would list may be another ' +
    "project's. Reach another agent only through runcastle's own tools (a lead its epic with `hand_back`)."
  )
}

/** The kind-specific brief {@link renderSessionPrompt} carries, before a host worker's closing section. */
function renderBrief(input: WriteArtifactsInput): string {
  const {
    session,
    feature,
    projectBrief,
    purpose,
    runtime,
    hostWorker,
  } = input
  if (hostWorker) return hostWorker.briefing
  if (feature) {
    return renderSystemPrompt(feature, session.kind, purpose, runtime, session.headless, resolvePreparedSettings(input.config, input.project))
  }
  if (projectBrief) return renderProjectPrompt(projectBrief, runtime)
  throw new Error(`session ${session.id} has no feature and no project-session brief`)
}

/** `pluginDir` is the pack the session is launched with, made readable in its settings. */
export async function writeSessionArtifacts(
  input: WriteArtifactsInput,
  pluginDir: string = resolvePluginDir(),
): Promise<SessionArtifacts> {
  const { session, config } = input
  const dir = sessionDir(session.id)
  mkdirSync(dir, { recursive: true })

  const systemPromptPath = join(dir, 'system-prompt.md')
  const settingsPath = join(dir, 'settings.json')
  const mcpConfigPath = join(dir, 'mcp.json')

  writeFileSync(systemPromptPath, renderSessionPrompt(input), 'utf8')
  writeFileSync(
    settingsPath,
    JSON.stringify(
      {
        ...(autoCompactWindow(session, config) ? { autoCompactEnabled: true } : {}),
        ...renderSettings(
          hookClientPath(),
          session.kind,
          pluginDir,
          session.purpose,
          session.kind === 'chat' && session.featureId ? designCropsDir(session.featureId) : undefined,
        ),
      } satisfies SessionSettings,
      null,
      2,
    ),
    'utf8',
  )
  writeFileSync(mcpConfigPath, JSON.stringify(renderMcpConfig(session, config), null, 2), 'utf8')

  return { systemPromptPath, settingsPath, mcpConfigPath }
}
