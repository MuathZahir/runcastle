import { bunSpawn, sdkExecutableArgs } from '../../util/bun-launch'
import { createRequire } from 'node:module'
import type { SessionKind } from '@runcastle/core'
import { createSystemExec } from '../../doctor/system-exec'
import { cliNeedsMissingNode, resolveTool, unwrapLauncherScript } from '../../util/resolve-executable'
import { writeSessionArtifacts } from '../artifacts'
import { resolvePluginDir } from '../skills-root'
import { kickoffLinesFor } from './skills'
import {
  assertHeadlessKickoff,
  assertKickoffArgv,
  autoCompactWindow,
  type AcpLaunchSpec,
  type AgentRuntimeAdapter,
  type BackgroundSession,
  type RuntimeLaunchInput,
  type RuntimeLaunchSpec,
  type RuntimeReadiness,
} from './types'

/**
 * The Claude Code adapter (SPEC §5 / UI-SPEC §5) — today's launch behaviour,
 * unchanged, behind the {@link AgentRuntimeAdapter} contract.
 *
 * Claude Code takes its whole per-session configuration through FLAGS against
 * the human's real `~/.claude` (decision 8). We deliberately do not relocate it
 * with `CLAUDE_CONFIG_DIR`: on Windows the credentials live inside the config
 * dir, so a per-session one would force a re-login on every spawn, fire the
 * first-run onboarding in the terminal, and orphan the human's real state.
 */

/**
 * The auto-compact window of a feature lead (lead-chats-stay-small decision 8),
 * an orchestrator chat or a worker (workers-compact-like-leads):
 * Claude Code compacts a long turn at its kind's ceiling rather than running on to its
 * model's whole window. The env var outranks every settings file, and reaches
 * only the processes runcastle spawns.
 */
function leadCompactEnv(input: RuntimeLaunchInput): Record<string, string> {
  const window = autoCompactWindow(input.session, input.config)
  return window ? { CLAUDE_CODE_AUTO_COMPACT_WINDOW: String(window) } : {}
}

/**
 * The `claude` argv AFTER the program name (UI-SPEC §5.3). The embedded PTY
 * spawn passes it verbatim, and the `spawn:false` smoke path renders it for its
 * `session.launched` event, so the flags/artifacts never drift.
 * `--append-system-prompt-file` is a verified flag (CC-INTEGRATION-NOTES §7).
 *
 * `--mcp-config` is unconditional (it is how the session reaches runcastle's own
 * MCP server); `--strict-mcp-config` is opt-in, because it does not merely
 * prefer our config — it suppresses every other MCP source, including the
 * human's own connections and their plugins' servers.
 */
export interface BuildLaunchInput {
  pluginDir: string
  settingsPath: string
  mcpConfigPath: string
  systemPromptPath: string
  permissionMode?: string
  /**
   * The model this embedded session runs (`--model`), resolved for the session
   * kind's step via `resolveModel` (issue #48) — sessions must honour the
   * configured model, never the operator's global CLI default (E2E finding: the
   * model flag was missing).
   */
  model: string
  /**
   * The Claude Code session id (`ccSessionId`) to `--resume`. Every kind has a
   * resume target: a revisit resumes the feature's latest conversation of any kind,
   * and every other kind resumes its own latest conversation (so reopening a
   * terminal after runcastle restarts continues it). `--resume` is scoped to the
   * project dir + its worktrees (CC-INTEGRATION-NOTES §7), which the talk worktree
   * satisfies. Omitted → a fresh session.
   */
  resumeSessionId?: string
  kickoffLine?: string
  /**
   * Add `--strict-mcp-config` (config `sessionMcp: 'runcastleOnly'`). Default
   * false: a session inherits the human's own MCP servers alongside
   * runcastle's — see {@link RuncastleConfig.sessionMcp}.
   */
  strictMcp?: boolean
  /**
   * Print mode (`-p`): run the kickoff as the prompt to completion with no
   * terminal — a self-planning or relay run. With a
   * `resumeSessionId` (a relay picking up the planning conversation) it resumes
   * that conversation with the kickoff as its next prompt.
   */
  headless?: boolean
}

/** @see {@link BuildLaunchInput} */
export function buildClaudeArgs(input: BuildLaunchInput): string[] {
  assertKickoffArgv(input.kickoffLine)
  assertHeadlessKickoff(input.headless, input.kickoffLine)
  const permissionMode = input.permissionMode ?? 'acceptEdits'
  const resume = input.resumeSessionId ? ['--resume', input.resumeSessionId] : []
  return [
    ...(input.headless ? ['-p'] : []),
    ...resume,
    '--settings',
    input.settingsPath,
    '--mcp-config',
    input.mcpConfigPath,
    ...(input.strictMcp ? ['--strict-mcp-config'] : []),
    '--plugin-dir',
    input.pluginDir,
    '--append-system-prompt-file',
    input.systemPromptPath,
    '--permission-mode',
    permissionMode,
    '--model',
    input.model,
    ...(input.kickoffLine ? [input.kickoffLine] : []),
  ]
}

/**
 * CC nesting markers leaked from a parent Claude Code session (the server is
 * routinely started from inside one during dogfooding). `CLAUDE_CODE_CHILD_SESSION`
 * alone makes CC ≥ 2.1.211 skip writing the session transcript entirely —
 * silently breaking `--resume` — and the rest cause related child-session
 * artifacts (bridge frames, inherited session ids/effort). Scrubbed so embedded
 * sessions are first-class no matter how the server was launched.
 */
export const CC_NESTING_ENV = [
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDECODE',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_BRIDGE_SESSION_ID',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_EFFORT',
  'CLAUDE_CODE_SSE_PORT',
] as const

/**
 * The kickoff lines a Claude Code session is opened with — the shared per-kind
 * table (see {@link kickoffLinesFor}), spelled `/runcastle:x` because that is how
 * Claude Code invokes a pack skill. Reached through {@link claudeRuntime}'s
 * `kickoffLine`, never indexed directly by the launcher.
 */
export const KICKOFF_LINES: Record<SessionKind, string> = kickoffLinesFor('claude-code')

/**
 * The background session in a `claude agents --json` listing that holds the
 * conversation `ccSessionId`, if any. The listing is a JSON array of active
 * sessions, interactive and background alike, each carrying `sessionId` and
 * `kind`; only `kind: "background"` holds a conversation against `--resume`.
 * Anything not shaped like that listing reads as "no background session".
 *
 * The short id is the background entry's own `id` — the one Claude Code's
 * `claude attach <short>` / `claude stop <short>` advice names. An entry without
 * a string `id` falls back to the leading block of the session id.
 */
export function findBackgroundSessionIn(listing: unknown, ccSessionId: string): BackgroundSession | undefined {
  if (!Array.isArray(listing)) return undefined
  const held = listing.find(
    (entry: unknown): entry is { id?: unknown } =>
      typeof entry === 'object' &&
      entry !== null &&
      (entry as { sessionId?: unknown }).sessionId === ccSessionId &&
      (entry as { kind?: unknown }).kind === 'background',
  )
  if (!held) return undefined
  return { sessionId: ccSessionId, shortId: typeof held.id === 'string' ? held.id : ccSessionId.slice(0, 8) }
}

/** How long `claude agents --json` may run before the probe gives up on it. */
const AGENTS_LISTING_TIMEOUT_MS = 10_000

/**
 * Run `claude agents --json` and resolve its parsed output, or `undefined` when
 * it could not run, timed out, or printed something that is not JSON. Never
 * rejects. Runs through the shared {@link createSystemExec}, so a hung listing
 * has its whole process tree killed — a `.cmd` shim included — not just the
 * direct child.
 */
async function listClaudeAgents(): Promise<unknown> {
  try {
    const out = await createSystemExec({ timeoutMs: AGENTS_LISTING_TIMEOUT_MS })(CLAUDE_BIN, ['agents', '--json'])
    if (!out.ok || out.timedOut) return undefined
    return JSON.parse(out.stdout)
  } catch {
    return undefined
  }
}

/**
 * The human's `claude`, as a path the Agent SDK can start: the SDK spawns it with
 * no shell, so an npm `claude.cmd` on Windows is swapped for the program it runs.
 * Everything that hands the SDK a path goes through here.
 */
export function claudeSdkExecutable(): string {
  return unwrapLauncherScript(resolveTool(CLAUDE_BIN))
}

/** `claudeSdkExecutable()` as Agent SDK options, with `.env` and the project's bunfig.toml off for a JavaScript CLI. */
export function claudeSdkLaunch(): { pathToClaudeCodeExecutable: string; executableArgs?: string[] } {
  const pathToClaudeCodeExecutable = claudeSdkExecutable()
  return { pathToClaudeCodeExecutable, ...sdkExecutableArgs(pathToClaudeCodeExecutable) }
}

/**
 * claude-agent-acp's bin entry, resolved from this package's dependencies. Run
 * by this Bun with `--no-env-file` and runcastle's empty Bun config (`bunSpawn`):
 * the adapter declares node ≥ 22,
 * and Bun runs it as is.
 */
function claudeAcpEntry(): string {
  return createRequire(import.meta.url).resolve('@agentclientprotocol/claude-agent-acp/dist/index.js')
}

/** The CLI name, as `resolveTool` and the doctor's `claude` probe both spell it. */
const CLAUDE_BIN = 'claude'

export const claudeRuntime: AgentRuntimeAdapter = {
  id: 'claude-code',
  binary: CLAUDE_BIN,

  /**
   * `RUNCASTLE_CLAUDE_BIN` overrides; otherwise PATH is scanned for `claude`
   * with Windows extensions. Falls back to the bare name so `CreateProcess`/exec
   * can make a final attempt.
   */
  resolveBinary(): string {
    return resolveTool(CLAUDE_BIN)
  },

  /**
   * Ready when the CLI is somewhere this server can see it. `resolveTool`
   * returns the bare name when its PATH scan and its well-known-dirs recovery
   * both came up empty, which is exactly the case a spawn would fail on — and
   * failing here means the human gets a sentence naming the doctor probe instead
   * of an ENOENT from inside a terminal that closed as fast as it opened.
   */
  checkReady(): RuntimeReadiness {
    const resolved = this.resolveBinary()
    if (resolved === CLAUDE_BIN) {
      return {
        ok: false,
        reason:
          'the Claude Code CLI (`claude`) is not on the PATH this runcastle server inherited, ' +
          'nor in the usual install locations',
        doctorHint:
          'Run `runcastle doctor` and fix its "Claude Code CLI" probe, then restart runcastle ' +
          'from a terminal where `claude --version` works.',
      }
    }
    if (cliNeedsMissingNode(resolved)) {
      return {
        ok: false,
        reason: `the Claude Code CLI at ${resolved} is a Node script, and this machine has no Node`,
        doctorHint:
          'Run `runcastle doctor` for its standalone installer, which needs no Node, then restart runcastle.',
      }
    }
    return { ok: true }
  },

  async writeArtifacts(input: RuntimeLaunchInput): Promise<RuntimeLaunchSpec> {
    // The adapter names the runtime the briefing is rendered for, so the prompt's
    // skill spelling can never disagree with the CLI that is about to read it.
    // One pack, resolved once: the dir `--plugin-dir` loads is the dir the
    // settings make readable.
    const pluginDir = resolvePluginDir()
    const files = await writeSessionArtifacts({ ...input, runtime: this.id }, pluginDir)
    return {
      files: [files.systemPromptPath, files.settingsPath, files.mcpConfigPath],
      argv: buildClaudeArgs({
        pluginDir,
        settingsPath: files.settingsPath,
        mcpConfigPath: files.mcpConfigPath,
        systemPromptPath: files.systemPromptPath,
        ...(input.permissionMode ? { permissionMode: input.permissionMode } : {}),
        model: input.model,
        ...(input.resumeSessionId ? { resumeSessionId: input.resumeSessionId } : {}),
        ...(input.kickoffLine ? { kickoffLine: input.kickoffLine } : {}),
        strictMcp: input.config.sessionMcp === 'runcastleOnly',
        ...(input.headless ? { headless: true } : {}),
      }),
      env: {
        RUNCASTLE_SESSION_ID: input.session.id,
        RUNCASTLE_SERVER_URL: input.serverUrl,
        // Agent view off: left-arrow backgrounding moves the conversation under
        // CC's background supervisor, where it outlives the PTY and every later
        // `--resume` of it is refused. The env var (not the `disableAgentView`
        // setting) so it holds however the per-session --settings merge, and it
        // reaches only the processes runcastle spawns, never the human's config.
        CLAUDE_CODE_DISABLE_AGENT_VIEW: '1',
        ...leadCompactEnv(input),
      },
      envScrub: CC_NESTING_ENV,
    }
  },

  /**
   * The conversation over ACP (ADR-0015): claude-agent-acp, run by the Bun
   * this server runs on, drives the human's own `claude`
   * (`CLAUDE_CODE_EXECUTABLE`) with the same briefing files the terminal
   * launch writes. The files reach the CLI as flags through the Agent SDK's
   * `extraArgs` (a `null` value is a bare flag); the model through its own
   * option; the permission mode as the session mode, since the adapter does not
   * read one from its options.
   */
  async acpLaunch(input: RuntimeLaunchInput): Promise<AcpLaunchSpec> {
    const pluginDir = resolvePluginDir()
    const files = await writeSessionArtifacts({ ...input, runtime: this.id }, pluginDir)
    const permissionMode = input.permissionMode ?? 'acceptEdits'
    const executable = claudeSdkExecutable()
    return {
      files: [files.systemPromptPath, files.settingsPath, files.mcpConfigPath],
      ...bunSpawn([claudeAcpEntry()]),
      env: {
        CLAUDE_CODE_EXECUTABLE: executable,
        RUNCASTLE_SESSION_ID: input.session.id,
        RUNCASTLE_SERVER_URL: input.serverUrl,
        // As in writeArtifacts: no agent view, so nothing moves the conversation
        // under CC's background supervisor.
        CLAUDE_CODE_DISABLE_AGENT_VIEW: '1',
        ...leadCompactEnv(input),
        ...input.hostWorker?.env,
      },
      envScrub: CC_NESTING_ENV,
      sessionMeta: {
        claudeCode: {
          // Forwarded as `_claude/sdkMessage`: the live background task set, which
          // the strip over the composer lists (see threads/acp-map.ts), and the
          // session going idle, which ends a turn Claude Code started by itself
          // (see threads/host.ts) — ACP has no notification for either. And each
          // finished reply block, whose thinking signatures say which thoughts
          // were progress updates (`thoughtMark` in threads/acp-map.ts); ACP's
          // thought chunks carry no signature.
          emitRawSDKMessages: [
            { type: 'system', subtype: 'background_tasks_changed' },
            { type: 'system', subtype: 'session_state_changed' },
            { type: 'assistant' },
          ],
          options: {
            model: input.model,
            permissionMode,
            // The composer's suggested next message (`session_info_update._meta.promptSuggestions`).
            promptSuggestions: true,
            // Claude Code's file checkpoints, which an edit with "undo file changes" rewinds.
            enableFileCheckpointing: true,
            // Stop ends background subagents too. The adapter turns this on for a
            // client that takes subagent sessions, expecting it to stop each one.
            perTaskStopAffordance: false,
            // The adapter runs under Bun, so its SDK starts a JavaScript `claude`
            // with Bun too, in the worktree: keep that Bun off the project's .env and bunfig.toml.
            ...sdkExecutableArgs(executable, true),
            extraArgs: {
              settings: files.settingsPath,
              'mcp-config': files.mcpConfigPath,
              'plugin-dir': pluginDir,
              'append-system-prompt-file': files.systemPromptPath,
              ...(input.config.sessionMcp === 'runcastleOnly' ? { 'strict-mcp-config': null } : {}),
            },
          },
        },
      },
      sessionMode: permissionMode,
    }
  },

  kickoffLine(kind: SessionKind): string {
    return KICKOFF_LINES[kind]
  },

  async findBackgroundSession(ccSessionId: string): Promise<BackgroundSession | undefined> {
    return findBackgroundSessionIn(await listClaudeAgents(), ccSessionId)
  },
}
