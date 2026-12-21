import { bunHookCommand, bunSpawn } from '../../util/bun-launch'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join, resolve } from 'node:path'
import type { RuncastleConfig, SessionKind, SessionRow } from '@runcastle/core'
import { sessionDir } from '@runcastle/core/paths'
import { RUNTIME_SPECS } from '../../doctor/doctor'
import { codexAuthFile } from '../../services/codex-auth'
import { cliNeedsMissingNode, resolveTool } from '../../util/resolve-executable'
import { hookClientPath, renderSessionPrompt, serverUrlFor } from '../artifacts'
import { PRE_TOOL_MATCHER } from '../install-guard'
import { resolvePluginDir } from '../skills-root'
import { kickoffLinesFor } from './skills'
import type {
  AcpLaunchSpec,
  AgentRuntimeAdapter,
  RuntimeLaunchInput,
  RuntimeLaunchSpec,
  RuntimeReadiness,
} from './types'
import { assertHeadlessKickoff, assertKickoffArgv, autoCompactWindow } from './types'

/**
 * The Codex adapter (decision 9) — the same session, driven by the other CLI.
 *
 * Codex takes no per-launch configuration flags, so where the Claude adapter
 * passes `--settings`/`--mcp-config`/`--append-system-prompt-file` against the
 * human's real home, this one BUILDS a home: `<sessionDir>/codex-home`, handed
 * over as `CODEX_HOME`. Everything a session needs is a file in there —
 * `config.toml` (model, sandbox, approvals, project trust, the runcastle MCP
 * server), `hooks.json` (the same five lifecycle events invoking the same
 * runtime-neutral hook client), `AGENTS.md` (the per-kind system prompt) and a
 * copy of the human's own `auth.json`.
 *
 * That is the asymmetry decision 8 permits, and it is safe here for the reason
 * `CLAUDE_CONFIG_DIR` is not: Codex auth is one copyable file, and every
 * first-run and trust gate is bypassable through config we author ourselves.
 * Everything on the SERVER side — the hook routes, the edit guard, the MCP
 * server and its identity header — is untouched, because Codex's hook protocol
 * is Claude-shaped: the same stdin JSON, the same `hookSpecificOutput` verdicts.
 */

/** The CLI name, as `resolveTool` and the doctor's `codex` probe both spell it. */
const CODEX_BIN = 'codex'

/** The doctor probe that knows where this runtime installs and authenticates. */
const CODEX = RUNTIME_SPECS.codex

/** The synthetic per-session `CODEX_HOME` (decision 9): config, hooks, prompt, auth. */
export function codexHomeDir(sessionId: string): string {
  return join(sessionDir(sessionId), 'codex-home')
}

/**
 * Seed a new synthetic home with the conversation store from the runcastle
 * session being resumed. Codex discovers both `resume <id>` and the interactive
 * `/resume` picker exclusively through `$CODEX_HOME/sessions`; previously every
 * relaunch selected a new, empty home keyed by the new runcastle row, so the
 * recorded id pointed at a rollout the process could not see and Codex started
 * cold. Copying only `sessions/` preserves decision 9's per-launch config/hook
 * isolation while making the rollout chain durable across relaunches.
 */
function carryResumeRollouts(resumeSourceSessionId: string | undefined, home: string): void {
  if (!resumeSourceSessionId) return
  const source = join(codexHomeDir(resumeSourceSessionId), 'sessions')
  if (!existsSync(source)) return
  cpSync(source, join(home, 'sessions'), { recursive: true })
}

/**
 * The human's REAL `auth.json`, which an interactive session borrows (decision
 * 5). Resolved through the one shared predicate every surface reads — the
 * doctor's `auth` check, the burner's precheck and this launcher — so nothing
 * can disagree about where credentials live.
 */
function realCodexAuthFile(env: NodeJS.ProcessEnv = process.env): string {
  return codexAuthFile(env)
}

// --- config.toml ------------------------------------------------------------

/**
 * A TOML basic string. JSON's escaping rules are TOML's, which matters most for
 * Windows: a bare `C:\wt\feature` in a basic string reads `\w` as an invalid
 * escape and the whole config fails to parse.
 */
function toml(value: string): string {
  return JSON.stringify(value)
}

interface CodexConfigInput {
  session: SessionRow
  config: RuncastleConfig
  /** The model resolved for this session's step — never the CLI's own default. */
  model: string
  /** The session's working directory, trusted so Codex never asks at startup. */
  worktreePath: string
  /** `[mcp_servers.*]` tables lifted from the human's own config (`sessionMcp: 'inherit'`). */
  inheritedMcpServers?: string
  /**
   * The session's permission posture in the launcher's Claude-shaped vocabulary
   * ({@link RuntimeLaunchInput.permissionMode}). Omitted = the `acceptEdits`
   * default every worktree-scoped kind runs under.
   */
  permissionMode?: string
  /** The host the CLI runs on — injectable so the win32 sandbox is testable anywhere. */
  platform?: NodeJS.Platform
}

/**
 * `permissionMode` → Codex's `approval_policy` (its `AskForApproval` enum, whose
 * wire values are pinned against the live CLI — the config struct is
 * `deny_unknown_fields`, so an invented value fails the whole parse rather than
 * degrading to a default).
 *
 * `acceptEdits`, the posture every worktree-scoped kind runs under, is `never`:
 * the agent writes inside its own checkout without stopping to ask. `default`
 * (once the orchestrator's, before it became the orchestrator) is
 * `on-request`, the CLI's own default, where the
 * model decides when to ask — the closest prompting analogue config.toml still
 * accepts. Not `untrusted`, the stricter "always ask": current Codex demotes it
 * to an internal policy for projects it marks untrusted (reached through
 * `trust_level`, not through this key) and rejects it outright on config load —
 * `approval_policy = "untrusted" is no longer supported; remove this setting` —
 * which killed every interactive orchestrator before it started.
 *
 * `bypassPermissions`, the orchestrator's and a feature lead's posture
 * (`one-orchestrator-no-mode` decision 1; `small-fixes-before-publish` decision 3),
 * is `never` too: both work while the human is away. Host-side kinds
 * (`drive-fix`, `scenario`) pass no mode and stay in the sandbox.
 */
function approvalPolicyFor(permissionMode: string | undefined): 'never' | 'on-request' {
  return permissionMode === undefined ||
    permissionMode === 'acceptEdits' ||
    permissionMode === 'bypassPermissions'
    ? 'never'
    : 'on-request'
}

/**
 * The `sandbox_mode` a session runs in: `workspace-write` everywhere but one
 * case. On Windows, Codex can only enforce `workspace-write` through its own
 * Windows sandbox, which needs a one-time setup a generated home never ran — so
 * it silently degrades the session to read-only. Paired with `never`, that is a
 * session that can write nothing and is never asked: driven for real on
 * codex-cli 0.155.1, a self-planning run met "writing is blocked by read-only
 * sandbox" on its first patch and its first shell command, and saved no plan.
 *
 * So a `never` session on win32 runs unsandboxed, which is the posture every
 * Claude session already has: what bounds its writes is runcastle's edit guard
 * on `apply_patch` and the install guard on the shell (`renderCodexHooks`), not
 * the CLI's sandbox. A session that asks (`on-request`) keeps `workspace-write`:
 * a downgraded write there is a question to the human, not a dead end.
 *
 * The orchestrator and a feature's lead (`bypassPermissions`) run unsandboxed
 * on every platform: the orchestrator resolves conflicts in other features'
 * worktrees outside its own workspace, and the lead installs dependencies
 * (network and package cache), both of which `workspace-write` would refuse.
 * Their bounds are runcastle's edit, install and line guards, as on Claude.
 */
function sandboxModeFor(
  permissionMode: string | undefined,
  platform: NodeJS.Platform,
): 'workspace-write' | 'danger-full-access' {
  if (permissionMode === 'bypassPermissions') return 'danger-full-access'
  return platform === 'win32' && approvalPolicyFor(permissionMode) === 'never'
    ? 'danger-full-access'
    : 'workspace-write'
}

/**
 * `$CODEX_HOME/config.toml` — everything the Claude adapter passes as flags.
 *
 * - `sandbox_mode = "workspace-write"` is the sandbox every kind runs in (bar
 *   the win32 case in {@link sandboxModeFor}); the approval gate beside it is
 *   the `--permission-mode` analogue, mapped per session by
 *   {@link approvalPolicyFor}.
 * - `[features] hooks = true` turns hook discovery ON: `list_hooks` returns
 *   nothing at all while the feature is off — "suppressing all hooks.json file
 *   discovery" — so the `hooks.json` beside this file would be read by nobody.
 *   `hooks` is the canonical feature key (`FeatureSpec { key: "hooks" }`) and a
 *   plain boolean in `[features]`, pinned against the live CLI because the
 *   config struct is `deny_unknown_fields`. Stated rather than inherited: the
 *   feature is `stable`/default-on as of `codex-cli` 0.150.1 (verified — `codex
 *   features list` reports `hooks stable true` against a generated home with
 *   and without this line, and `hooks = false` stops SessionStart firing), so
 *   this is a pin against a default that moves and against a `--disable hooks`
 *   or user-config entry, not the thing that makes hooks work today. The flag
 *   that IS load-bearing is `--dangerously-bypass-hook-trust` in the argv
 *   ({@link buildCodexArgs}): without it no hook fires at all.
 *
 *   WHAT THIS DOES NOT FIX, verified end-to-end against codex-cli 0.150.1 in a
 *   real PTY. An interactive Codex session does not go `live` when its terminal
 *   opens, because Codex's TUI does not emit `SessionStart` then — it emits it
 *   with the FIRST TURN, alongside that turn's `UserPromptSubmit`. Sat idle at a
 *   settled Codex prompt for 30s with hook discovery on, trust granted and the
 *   update prompt pre-dismissed, no `SessionStart` fired; typing one prompt
 *   produced `SessionStart` and `UserPromptSubmit` together. That used to
 *   deadlock runcastle, back when going live was what delivered the kickoff that
 *   would have submitted the first turn. The kickoff rides the argv at spawn
 *   now ({@link buildCodexArgs}), so the first turn happens on its own and the
 *   hooks follow it.
 * - `[projects."<worktree>"] trust_level = "trusted"` answers the first-run
 *   "do you trust this folder?" prompt before it can block the session — a
 *   dialog fires BEFORE the SessionStart hook, so it would strand the terminal
 *   with no `live` row and no kickoff.
 * - `[mcp_servers.runcastle]` is the same Streamable-HTTP server every Claude
 *   session gets, with session identity on the same `X-Runcastle-Session`
 *   header (`http_headers` is Codex's spelling of Claude's `headers`).
 *   `default_tools_approval_mode = "approve"` pre-approves its tools, the
 *   analogue of the Claude allow rules (`RUNCASTLE_MCP_ALLOW_RULES`): under
 *   `approval_policy = "never"` Codex refuses any MCP call it would otherwise
 *   ask about ("MCP tool call requires approval, but approval policy is
 *   never"), which cut every worktree-scoped session — the headless
 *   self-planning run and the chat resumed after it alike — off from
 *   `get_feature_context`, `complete_phase` and `emit_tickets`. The variants
 *   (`auto | prompt | writes | approve`) are pinned against codex-cli 0.155.1.
 *   Only our own server is granted; the human's inherited servers keep theirs.
 *   The server already gates each tool on the calling session's kind.
 */
export function renderCodexConfig(input: CodexConfigInput): string {
  const { session, config, model, worktreePath, inheritedMcpServers, permissionMode } = input
  const platform = input.platform ?? process.platform
  const compactAt = autoCompactWindow(session, config)
  return [
    `# Generated by runcastle for session ${session.id} — rewritten at every launch.`,
    `model = ${toml(model)}`,
    `sandbox_mode = ${toml(sandboxModeFor(permissionMode, platform))}`,
    `approval_policy = ${toml(approvalPolicyFor(permissionMode))}`,
    // A synthetic home otherwise stops at Codex's blocking update dialog,
    // whose highlighted default performs a global npm install.
    'check_for_update_on_startup = false',
    // A feature lead, an orchestrator chat or a worker compacts a long turn at its kind's ceiling, as on Claude Code
    // (lead-chats-stay-small decision 8). A top-level key of Codex's config,
    // pinned against codex-cli 0.164.0; the app server codex-acp starts reads
    // this home's config like the CLI does.
    ...(compactAt ? [`model_auto_compact_token_limit = ${compactAt}`] : []),
    '',
    '[features]',
    'hooks = true',
    '',
    `[projects.${toml(worktreePath)}]`,
    'trust_level = "trusted"',
    '',
    // The human's own servers come FIRST: TOML wants a parent table declared
    // before its sub-tables, and `[mcp_servers]` is one of the shapes a hand
    // written config uses.
    ...(inheritedMcpServers ? [inheritedMcpServers, ''] : []),
    '[mcp_servers.runcastle]',
    `url = ${toml(`${serverUrlFor(config)}/mcp`)}`,
    `http_headers = { "X-Runcastle-Session" = ${toml(session.id)} }`,
    'default_tools_approval_mode = "approve"',
    '',
  ].join('\n')
}

/**
 * The `[mcp_servers…]` tables of the human's own `config.toml`, for
 * `sessionMcp: 'inherit'` — a Codex session keeps the servers it would have had
 * outside runcastle, exactly as a Claude session does without
 * `--strict-mcp-config`.
 *
 * Lifted as TEXT rather than parsed and re-emitted: a server entry can carry
 * anything from a command line to OAuth settings, and copying the lines through
 * verbatim cannot lose a field we did not think to model. Our own entry is
 * dropped if the human happens to have one, so the generated table always wins.
 */
export function mcpServerTables(userConfigToml: string): string {
  const sections: string[] = []
  let keep = false
  for (const line of userConfigToml.split(/\r?\n/)) {
    const header = /^\s*\[\[?([^\]]+)\]\]?/.exec(line)
    if (header) {
      const path = header[1].trim()
      keep = path === 'mcp_servers' || path.startsWith('mcp_servers.')
      if (keep && /^mcp_servers\.["']?runcastle["']?$/.test(path)) keep = false
    }
    if (keep) sections.push(line)
  }
  return sections.join('\n').trim()
}

/** The `[mcp_servers…]` tables of the human's real Codex home, when it has any. */
function readInheritedMcpServers(env: NodeJS.ProcessEnv = process.env): string {
  const path = join(dirname(realCodexAuthFile(env)), 'config.toml')
  if (!existsSync(path)) return ''
  try {
    return mcpServerTables(readFileSync(path, 'utf8'))
  } catch {
    // A config we cannot read is not a launch we should refuse — the session
    // still gets runcastle's own server, which is the one it needs.
    return ''
  }
}

// --- hooks.json -------------------------------------------------------------

interface CodexCommandHook {
  type: 'command'
  command: string
  /** The win32 spelling; Codex prefers it over `command` there. */
  commandWindows?: string
}

interface CodexMatcherGroup {
  /** A regex matched against the tool name. Omitted = every call of the event. */
  matcher?: string
  hooks: CodexCommandHook[]
}

export interface CodexHooksFile {
  hooks: {
    SessionStart: CodexMatcherGroup[]
    UserPromptSubmit: CodexMatcherGroup[]
    Stop: CodexMatcherGroup[]
    SessionEnd: CodexMatcherGroup[]
    /** The talk-session edit guard; absent for the one kind that may write code. */
    PreToolUse?: CodexMatcherGroup[]
  }
}

/**
 * `$CODEX_HOME/hooks.json` — the same five lifecycle events as `renderSettings`,
 * invoking the same hook client. `hook-client.ts` is runtime-neutral (stdin JSON
 * → `POST /api/hooks/<event>`), so the whole server side of the lifecycle —
 * `launching → live` on SessionStart, `awaiting-input` on Stop, `ended` on
 * SessionEnd, the kickoff delivery receipt on UserPromptSubmit, and the edit and
 * install guards' deny verdicts on PreToolUse — works with nothing changed.
 *
 * Two deliberate differences from the Claude settings. `SessionStart` takes no
 * per-source matcher: Claude Code needs one entry per source, and Codex's
 * matcher is a tool-name regex, so a matcher here would be a filter that never
 * matches. And no `timeout` is declared — Codex's per-event defaults apply
 * rather than a field whose unit we have not pinned against the live CLI.
 *
 * `commandWindows` carries the same invocation on win32; the hook client is a
 * `bun run` of a path this process computed with `node:path`, so the two
 * spellings agree, but Codex takes the platform-specific field when it is there
 * and the launch should not depend on which one it happens to prefer.
 */
export function renderCodexHooks(
  hookClient: string,
  kind?: SessionKind,
  platform: NodeJS.Platform = process.platform,
): CodexHooksFile {
  const cmd = (event: string): CodexCommandHook => {
    const command = bunHookCommand(hookClient, event)
    return platform === 'win32'
      ? { type: 'command', command, commandWindows: command }
      : { type: 'command', command }
  }
  return {
    hooks: {
      SessionStart: [{ hooks: [cmd('session-start')] }],
      UserPromptSubmit: [{ hooks: [cmd('user-prompt')] }],
      Stop: [{ hooks: [cmd('stop')] }],
      SessionEnd: [{ hooks: [cmd('session-end')] }],
      PreToolUse: [{ matcher: PRE_TOOL_MATCHER, hooks: [cmd('pre-tool')] }],
    },
  }
}

// --- skills -----------------------------------------------------------------

/** Where Codex discovers skills, relative to the session's working directory. */
const CODEX_SKILLS_REL = join('.agents', 'skills')

/** The ignore entry that keeps the rendered pack out of the human's diff. */
const CODEX_SKILLS_IGNORE = '.agents/'

/**
 * Render the runcastle skill pack into the session's worktree in Codex's format
 * (`.agents/skills/<name>/SKILL.md`, discovered from the working directory up).
 *
 * One content source, two rendered formats: the pack's frontmatter is already
 * `name`/`description`, which is exactly what Codex reads, so this is a copy
 * rather than a translation — the day a skill's prose changes, both runtimes get
 * it.
 *
 * The whole skill DIRECTORY travels, not just its `SKILL.md`: several skills
 * send the session to an on-demand `./references/<name>.md` (the project skill's
 * triage procedure, its charter rules, its preparation recipes), and a reference the
 * worktree never received is an instruction Codex cannot follow. A directory
 * with no `SKILL.md` is not a skill and is skipped, as before.
 *
 * The worktree is a real checkout of the feature branch, so the rendered files
 * must never become part of the human's diff. They are excluded through
 * `.git/info/exclude` — the repo's own `.gitignore` is the human's file and
 * belongs to their PR, and runcastle writing to it would be a change they never
 * asked for.
 *
 * Best-effort throughout: a worktree that is not on disk (the `spawn:false`
 * smoke path computes one without creating it) renders nothing and returns
 * nothing, rather than making a directory out of a path nobody checked out.
 */
function writeCodexSkills(worktreePath: string, packDir: string): string[] {
  if (!existsSync(worktreePath)) return []
  const source = join(packDir, 'skills')
  if (!existsSync(source)) return []

  const written: string[] = []
  for (const name of readdirSync(source)) {
    const skillDir = join(source, name)
    if (!existsSync(join(skillDir, 'SKILL.md'))) continue
    const target = join(worktreePath, CODEX_SKILLS_REL, name)
    cpSync(skillDir, target, { recursive: true })
    written.push(...filesUnder(target))
  }
  if (written.length > 0) excludeFromGit(worktreePath, CODEX_SKILLS_IGNORE)
  return written
}

/** Every file under `dir`, recursively, as absolute paths. */
function filesUnder(dir: string): string[] {
  const paths: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) paths.push(...filesUnder(path))
    else paths.push(path)
  }
  return paths
}

/**
 * Add `entry` to this checkout's `.git/info/exclude`, once. Linked worktrees
 * keep `info/` in the repository's COMMON git dir (their own `.git` is a file
 * naming `…/.git/worktrees/<name>`), which is where git reads the file from —
 * so resolving it is not the same as joining `.git/info` to the worktree.
 */
function excludeFromGit(worktreePath: string, entry: string): void {
  try {
    const info = gitInfoDir(worktreePath)
    if (!info) return
    mkdirSync(info, { recursive: true })
    const path = join(info, 'exclude')
    const existing = existsSync(path) ? readFileSync(path, 'utf8') : ''
    if (existing.split(/\r?\n/).some((line) => line.trim() === entry)) return
    const head = existing.length > 0 && !existing.endsWith('\n') ? `${existing}\n` : existing
    writeFileSync(path, `${head}${entry}\n`, 'utf8')
  } catch {
    // An unwritable git dir costs the human a dirty-tree entry, not a session.
  }
}

/** The `info/` dir git reads `exclude` from for this checkout, or null. */
function gitInfoDir(worktreePath: string): string | null {
  const dotGit = join(worktreePath, '.git')
  if (!existsSync(dotGit)) return null
  if (statSync(dotGit).isDirectory()) return join(dotGit, 'info')

  const named = /^gitdir:\s*(.+)$/m.exec(readFileSync(dotGit, 'utf8'))
  if (!named) return null
  const gitDir = resolve(worktreePath, named[1].trim())
  // `<common>/worktrees/<name>` → `<common>`; anything else IS the git dir.
  const parent = dirname(gitDir)
  return basename(parent) === 'worktrees' ? join(dirname(parent), 'info') : join(gitDir, 'info')
}

// --- argv -------------------------------------------------------------------

/**
 * The `codex` argv AFTER the program name. Everything else about the launch is
 * in `CODEX_HOME`, so this is only the two things a file cannot say.
 *
 * `resume <id>` reopens the conversation the SessionStart hook recorded as
 * `ccSessionId`, which is how reopening a terminal after runcastle restarts
 * continues it rather than starting cold from the docs.
 * `--dangerously-bypass-hook-trust` is required because we AUTHOR the hooks: a
 * freshly-generated `hooks.json` has no persisted trust, and without the flag
 * every lifecycle event is silently skipped — no `live` row, no kickoff, no
 * edit guard.
 *
 * `headless` is a run with no terminal (self-plan, relay):
 * `exec` runs the kickoff as its prompt to completion, and `exec resume <id>`
 * sends it to the recorded conversation instead (`codex exec resume [OPTIONS]
 * [SESSION_ID] [PROMPT]`, checked against codex-cli 0.155.1).
 */
export function buildCodexArgs(input: {
  resumeSessionId?: string
  kickoffLine?: string
  headless?: boolean
}): string[] {
  assertKickoffArgv(input.kickoffLine)
  assertHeadlessKickoff(input.headless, input.kickoffLine)
  if (input.headless) {
    return [
      'exec',
      ...(input.resumeSessionId ? ['resume'] : []),
      '--dangerously-bypass-hook-trust',
      ...(input.resumeSessionId ? [input.resumeSessionId] : []),
      input.kickoffLine as string,
    ]
  }
  return [
    ...(input.resumeSessionId ? ['resume', input.resumeSessionId] : []),
    '--dangerously-bypass-hook-trust',
    ...(input.kickoffLine ? [input.kickoffLine] : []),
  ]
}

/**
 * The kickoff lines a Codex session is opened with — the shared per-kind table
 * (see {@link kickoffLinesFor}), spelled `$skill` because that is how Codex
 * invokes a skill it discovered under `.agents/skills`.
 */
export const KICKOFF_LINES: Record<SessionKind, string> = kickoffLinesFor('codex')

export const codexRuntime: AgentRuntimeAdapter = {
  id: 'codex',
  binary: CODEX_BIN,

  /**
   * `RUNCASTLE_CODEX_BIN` overrides; otherwise PATH is scanned for `codex` with
   * Windows extensions, then the well-known install dirs. Falls back to the bare
   * name so the spawn can make a final attempt.
   */
  resolveBinary(): string {
    return resolveTool(CODEX_BIN)
  },

  /**
   * Ready when the CLI is visible AND the human has logged in. The second half
   * is what makes this different from the Claude adapter: a Codex session runs
   * on a copy of the human's own `auth.json` (decision 5), so a missing one is
   * not a session that logs in — it is a synthetic home with no credentials at
   * all, which fails inside a terminal that closes as fast as it opened.
   */
  checkReady(): RuntimeReadiness {
    const resolved = this.resolveBinary()
    if (resolved === CODEX_BIN) {
      return {
        ok: false,
        reason:
          'the Codex CLI (`codex`) is not on the PATH this runcastle server inherited, nor in ' +
          'the usual install locations',
        doctorHint:
          'Run `runcastle doctor` and fix its "Codex CLI" probe, then restart runcastle from a ' +
          'terminal where `codex --version` works.',
      }
    }
    if (cliNeedsMissingNode(resolved)) {
      return {
        ok: false,
        reason: `the Codex CLI at ${resolved} is a Node script, and this machine has no Node`,
        doctorHint:
          'Run `runcastle doctor` for its standalone installer, which needs no Node, then restart runcastle.',
      }
    }
    if (!existsSync(realCodexAuthFile())) {
      return {
        ok: false,
        reason:
          'Codex is installed but not logged in — runcastle copies your own credentials into ' +
          `each session's home, and there are none at ${realCodexAuthFile()}`,
        doctorHint: `Run \`${CODEX.loginCommand}\` (the wizard and Settings can run it for you), then relaunch.`,
      }
    }
    return { ok: true }
  },

  async writeArtifacts(input: RuntimeLaunchInput): Promise<RuntimeLaunchSpec> {
    const { home, files } = writeCodexHome(input)
    return {
      files,
      argv: buildCodexArgs({
        ...(input.resumeSessionId ? { resumeSessionId: input.resumeSessionId } : {}),
        ...(input.kickoffLine ? { kickoffLine: input.kickoffLine } : {}),
        ...(input.headless ? { headless: true } : {}),
      }),
      env: {
        CODEX_HOME: home,
        RUNCASTLE_SESSION_ID: input.session.id,
        RUNCASTLE_SERVER_URL: input.serverUrl,
      },
      envScrub: [],
    }
  },

  /**
   * codex-acp (ADR-0015) starts `$CODEX_PATH app-server` with its own env, so
   * the synthetic per-session `CODEX_HOME` written above is the one the app
   * server reads config, hooks, AGENTS.md and auth from — same files, same
   * home, only the entry point differs. The kickoff is the thread's first
   * prompt and nothing is headless, so neither is read; the model and approval
   * policy stay in `config.toml`.
   */
  async acpLaunch(input: RuntimeLaunchInput): Promise<AcpLaunchSpec> {
    const { home, files } = writeCodexHome(input)
    return {
      files,
      ...bunSpawn([codexAcpEntry()]),
      env: {
        CODEX_HOME: home,
        CODEX_PATH: this.resolveBinary(),
        RUNCASTLE_SESSION_ID: input.session.id,
        RUNCASTLE_SERVER_URL: input.serverUrl,
        NO_BROWSER: '1',
        // codex-acp opens every session, new or resumed, in its "Auto review"
        // mode (on-request approvals), sent with each turn over config.toml's
        // `approval_policy="never"`. A host session runs with approvals off
        // (agents-never-stop-for-approval decision 1), so it opens in full access.
        INITIAL_AGENT_MODE: CODEX_HOST_MODE,
        ...input.hostWorker?.env,
      },
      envScrub: [],
      sessionMeta: {},
      trustHooks: true,
    }
  },

  kickoffLine(kind: SessionKind): string {
    return KICKOFF_LINES[kind]
  },
}

/** codex-acp's mode with approvals off and full access: what `approval_policy="never"` means on the host. */
export const CODEX_HOST_MODE = 'agent-full-access'

/** codex-acp's executable entry (`dist/index.js`), run by the current Bun — it starts under Bun as it does under node. */
function codexAcpEntry(): string {
  return createRequire(import.meta.url).resolve('@agentclientprotocol/codex-acp')
}

/**
 * Write the session's Codex home — config.toml, hooks.json, AGENTS.md, the auth
 * copy, the carried rollouts — and the worktree's skills. Shared by the argv
 * launch and the ACP launch: both run the same CLI against the same home.
 */
function writeCodexHome(input: RuntimeLaunchInput): { home: string; files: string[] } {
  const home = codexHomeDir(input.session.id)
  mkdirSync(home, { recursive: true })
  carryResumeRollouts(input.resumeSourceSessionId, home)

  const configPath = join(home, 'config.toml')
  const hooksPath = join(home, 'hooks.json')
  const agentsPath = join(home, 'AGENTS.md')

  writeFileSync(
    configPath,
    renderCodexConfig({
      session: input.session,
      config: input.config,
      model: input.model,
      worktreePath: input.worktreePath,
      ...(input.permissionMode ? { permissionMode: input.permissionMode } : {}),
      // 'runcastleOnly' is isolation by construction — a synthetic home the
      // human's servers were never written into.
      ...(input.config.sessionMcp === 'inherit'
        ? { inheritedMcpServers: readInheritedMcpServers() }
        : {}),
    }),
    'utf8',
  )
  writeFileSync(
    hooksPath,
    JSON.stringify(renderCodexHooks(hookClientPath(), input.session.kind), null, 2),
    'utf8',
  )
  // The adapter names the runtime the briefing is rendered for, so the prompt's
  // skill spelling can never disagree with the CLI that is about to read it.
  writeFileSync(agentsPath, renderSessionPrompt({ ...input, runtime: 'codex' }), 'utf8')

  const files = [configPath, hooksPath, agentsPath]

  // Auth is borrowed, not managed: `checkReady` already refused a launch with
  // no credentials, and the smoke path (which skips it) simply gets a home
  // without them.
  const auth = realCodexAuthFile()
  if (existsSync(auth)) {
    const copied = join(home, 'auth.json')
    copyFileSync(auth, copied)
    files.push(copied)
  }

  files.push(...writeCodexSkills(input.worktreePath, resolvePluginDir()))

  return { home, files }
}
