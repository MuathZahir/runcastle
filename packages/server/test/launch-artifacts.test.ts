import { autoCompactWindow } from '../src/launcher/runtimes/types'
import { ensureEmptyBunfig, sdkExecutableArgs } from '../src/util/bun-launch'
import { resolveBun } from './helpers/bun'
import { keySeenByLaunchSpec } from './helpers/dotenv-sentinel'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { sessionDir } from '@runcastle/core/paths'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Feature, Project, RuncastleConfig, SessionRow } from '@runcastle/core'
import { RuncastleConfig as ConfigSchema, SessionKind, SessionPurpose } from '@runcastle/core'
import { windowsCommandLine } from '../src/pty/windows-command-line'
import { cliNeedsMissingNode } from '../src/util/resolve-executable'
import type { WriteArtifactsInput } from '../src/launcher/artifacts'
import {
  RUNCASTLE_MCP_ALLOW_RULES,
  SESSION_BASH_ALLOW_RULES,
  SESSION_BASH_READ_RULES,
  entrySkillDenyRules,
  sessionBashAllowRules,
  SESSION_START_SOURCES,
  hookClientPath,
  renderMcpConfig,
  renderSessionPrompt,
  renderSettings,
  renderSystemPrompt,
  skillPackReadRule,
  talkingToTheHumanSection,
  writingSection,
  writeSessionArtifacts,
} from '../src/launcher/artifacts'
import type { AcpLaunchSpec, RuntimeLaunchInput, RuntimeLaunchSpec } from '../src/launcher/runtimes'
import {
  CC_NESTING_ENV,
  KICKOFF_LINES,
  buildClaudeArgs,
  claudeRuntime,
} from '../src/launcher/runtimes/claude'
import {
  KICKOFF_LINES as CODEX_KICKOFF_LINES,
  buildCodexArgs,
  codexHomeDir,
  codexRuntime,
  mcpServerTables,
  renderCodexConfig,
  renderCodexHooks,
} from '../src/launcher/runtimes/codex'
import { MAX_KICKOFF_ARGV } from '../src/launcher/runtimes/types'
import { resolvePluginDir } from '../src/launcher/skills-root'
import { spawnTargetFor } from '../src/util/resolve-executable'

const bunForDotenv = resolveBun()

/** The hook line a session runs: `.env` and the project's bunfig.toml off (bunHookCommand). */
function hookLine(client: string, event: string): string {
  return `bun --no-env-file "--config=${ensureEmptyBunfig()}" run "${client}" ${event}`
}
const config: RuncastleConfig = ConfigSchema.parse({})

function feature(overrides: Partial<Feature> = {}): Feature {
  return {
    id: 'feat_abc',
    projectId: 'proj_1',
    slug: 'dark-mode',
    title: 'Dark mode',
    oneLiner: 'a dark theme',
    branch: 'feature/dark-mode',
    status: 'active',
    createdAt: 0,
    ...overrides,
  }
}

function session(overrides: Partial<SessionRow> = {}): SessionRow {
  return {
    id: 'sess_xyz',
    featureId: 'feat_abc',
    kind: 'chat',
    status: 'launching',
    awaitingInput: false,
    worktreePath: 'C:\\wt\\dark-mode',
    ...overrides,
  }
}

describe('renderSettings', () => {
  it('pre-allows the 4 runcastle MCP tools so our own tool calls never prompt', () => {
    const s = renderSettings('C:\\hooks\\hook-client.ts')

    // permissions.allow must cover every runcastle MCP tool, in the documented
    // `mcp__<server>__<tool>` form (code.claude.com/docs/en/permissions.md).
    expect(s.permissions.allow).toEqual(
      expect.arrayContaining([
        'mcp__runcastle__get_feature_context',
        'mcp__runcastle__declare_ready',
        'mcp__runcastle__record_event',
      ]),
    )
    // retired tools are not allowed for anyone (ADR-0012; complete_phase went with the phases)
    for (const retired of ['escalate_to_map', 'emit_waypoints', 'resolve_waypoint', 'complete_phase']) {
      expect(s.permissions.allow).not.toContain(`mcp__runcastle__${retired}`)
    }
    // the orchestrator's three (decision 19) — server-side kind gating makes
    // them inert for a feature session, so every session is launched with them
    expect(s.permissions.allow).toEqual(
      expect.arrayContaining([
        'mcp__runcastle__create_feature',
        'mcp__runcastle__get_project_context',
        'mcp__runcastle__get_work_record',
      ]),
    )
    // the notes-triage tools, likewise project-only at the server and so
    // likewise inert elsewhere — without them a triage chat stalls on an
    // approval prompt the moment its briefing tells it to list the notes
    expect(s.permissions.allow).toEqual(
      expect.arrayContaining([
        'mcp__runcastle__list_project_notes',
        'mcp__runcastle__triage_project_note',
        'mcp__runcastle__update_project_note',
      ]),
    )
    // the feature lead's round tools — "Run until ready" dispatches with no
    // human present, and a headless wake has no one to answer a prompt
    expect(s.permissions.allow).toEqual(
      expect.arrayContaining([
        'mcp__runcastle__declare_ready',
        'mcp__runcastle__wait_for_you',
      ]),
    )
    // the exported rule list is the single source and is fully included
    expect(s.permissions.allow).toEqual(expect.arrayContaining([...RUNCASTLE_MCP_ALLOW_RULES]))
    // every rule is either anchored to our own MCP server or a scoped git Bash
    // rule — no unanchored / cross-server globs, nothing beyond git + our tools
    for (const rule of s.permissions.allow) {
      expect(rule).toMatch(/^(mcp__runcastle__\w+|Bash\(git [a-z-]+:\*\))$/)
    }
  })

  it('pre-allows the benign git commands the skills run (no Bash approval stalls)', () => {
    const s = renderSettings('C:\\hooks\\hook-client.ts')

    // the E2E-observed stalls: `git rev-parse` and doc add/commit during
    // planning — plus the rest of the read-mostly git surface, in the
    // documented `Bash(<prefix>:*)` trailing-wildcard form.
    expect(s.permissions.allow).toEqual(
      expect.arrayContaining([
        'Bash(git status:*)',
        'Bash(git rev-parse:*)',
        'Bash(git log:*)',
        'Bash(git diff:*)',
        'Bash(git add:*)',
        'Bash(git commit:*)',
        'Bash(git branch:*)',
        'Bash(git show:*)',
      ]),
    )
    // the exported list is the single source and is fully included
    expect(s.permissions.allow).toEqual(expect.arrayContaining([...SESSION_BASH_ALLOW_RULES]))
    // git-only: no rule allows a non-git Bash command, and none is a bare glob
    for (const rule of s.permissions.allow.filter((r) => r.startsWith('Bash('))) {
      expect(rule).toMatch(/^Bash\(git /)
    }
    expect(s.permissions.allow).not.toContain('Bash')
    expect(s.permissions.allow).not.toContain('Bash(*)')
  })

  /**
   * Every kind runs under bypass, so the allow rules are moot. The host-side
   * kinds' git writes in the developer's checkout are bounded by the checkout
   * guard (a hook), and no narrowed host-side rule remains.
   */
  it('leaves host-side git writes to the checkout guard, not to allow rules', () => {
    for (const kind of ['drive-fix', 'scenario', 'chat'] as const) {
      expect(sessionBashAllowRules(kind)).toEqual(
        expect.arrayContaining([...SESSION_BASH_ALLOW_RULES]),
      )
      expect(sessionBashAllowRules(kind)).not.toContain('Bash(git add .runcastle:*)')
    }
    // and `project` still gets read-only (whole-repo write, prompts for the rest)
    expect(sessionBashAllowRules('project')).toEqual([...SESSION_BASH_READ_RULES])
  })

  /**
   * A self-planning run (`-p`) was refused `feature/references/preview.md` and the
   * starter page: the pack lives outside the worktree, and in print mode nobody
   * is there to approve the read. Every session gets read access to its own pack
   * — and to nothing else outside its worktree.
   */
  it('lets every session read its own skill pack, and nothing wider', () => {
    const pack = '/opt/runcastle/packages/skills/packs/runcastle'
    for (const kind of [...SessionKind.options, undefined]) {
      const allow = renderSettings('/hooks/hook-client.ts', kind, pack).permissions.allow
      const fileRules = allow.filter((rule) => /^(Read|Edit)\(/.test(rule))
      expect(fileRules).toEqual(['Read(//opt/runcastle/packages/skills/packs/runcastle/**)'])
    }
  })

  it('lets a feature chat read its design-crops directory, and nothing else outside the pack', () => {
    const allow = renderSettings(
      '/hooks/hook-client.ts',
      'chat',
      '/opt/pack',
      undefined,
      '/data/design-crops/feat_1',
    ).permissions.allow
    expect(allow.filter((rule) => /^(Read|Edit)\(/.test(rule))).toEqual([
      'Read(//opt/pack/**)',
      'Read(//data/design-crops/feat_1/**)',
    ])
  })

  it('spells the pack read rule as an absolute path on every platform', () => {
    // `//` anchors at the filesystem root; a single `/` would anchor at the
    // settings file's own directory (code.claude.com/docs/en/permissions).
    expect(skillPackReadRule('/home/me/.bun/runcastle/packs/runcastle/')).toBe(
      'Read(//home/me/.bun/runcastle/packs/runcastle/**)',
    )
    // Windows paths are matched in POSIX form, the drive as `/c`.
    expect(skillPackReadRule('C:\\Users\\me\\AppData\\runcastle\\packs\\runcastle')).toBe(
      'Read(//c/Users/me/AppData/runcastle/packs/runcastle/**)',
    )
  })

  /**
   * Entry-skill isolation moved from the skills' `disable-model-invocation`
   * frontmatter (which Claude Code now enforces against the Skill tool even for
   * explicitly-named invocations, breaking the prose kickoff lines — CORRECTIONS
   * C4) into per-session `permissions.deny` rules. Each kind denies every entry
   * skill that is not its own, in both documented rule forms (bare + `*` args).
   */
  it('denies the other kinds\' entry skills, and only those', () => {
    // each kind's own entry skill(s) never appear in its deny list
    const own: Record<string, string[]> = {
      chat: ['feature'],
      project: ['project'],
      'drive-fix': [],
    }
    for (const kind of SessionKind.options) {
      const deny = entrySkillDenyRules(kind)
      for (const skill of own[kind] ?? []) {
        expect(deny).not.toContain(`Skill(runcastle:${skill})`)
        expect(deny).not.toContain(`Skill(runcastle:${skill} *)`)
      }
      // every rule targets a pack skill, in one of the two documented forms
      for (const rule of deny) {
        expect(rule).toMatch(/^Skill\(runcastle:[a-z-]+( \*)?\)$/)
      }
      // the reached skill is never denied to anyone
      for (const open of ['code-review']) {
        expect(deny).not.toContain(`Skill(runcastle:${open})`)
      }
      // both forms travel together
      const bare = deny.filter((r) => !r.includes(' *'))
      expect(deny).toHaveLength(bare.length * 2)
    }
    // an orchestrator cannot open another kind's procedure…
    expect(entrySkillDenyRules('project')).toEqual(
      expect.arrayContaining(['Skill(runcastle:feature)', 'Skill(runcastle:qa *)']),
    )
    // …an unknown kind gets no entry skill at all (the edit guard's stance)…
    expect(entrySkillDenyRules(undefined)).toContain('Skill(runcastle:feature)')
    // …the feature skill is the feature chat's alone, and the deleted skills are named nowhere…
    expect(entrySkillDenyRules('project')).toContain('Skill(runcastle:feature)')
    expect(entrySkillDenyRules('chat')).toEqual([
      'Skill(runcastle:qa)',
      'Skill(runcastle:qa *)',
      'Skill(runcastle:project)',
      'Skill(runcastle:project *)',
    ])
    // …and the rendered settings carry the list
    const s = renderSettings('C:\\hooks\\hook-client.ts', 'project')
    expect(s.permissions.deny).toEqual([...entrySkillDenyRules('project'), 'ListAgents', 'AskUserQuestion'])
    expect(s.permissions.deny).not.toContain('Skill(runcastle:project)')
  })

  /**
   * The paged-context tools added with the `get_feature_context` reshape. Without
   * an allow rule, the first reach for a fifth doc stops the session on an
   * interactive permission prompt.
   */
  it('pre-approves the paged-context tools', () => {
    const s = renderSettings('C:\\hooks\\hook-client.ts')
    for (const tool of ['read_feature_doc', 'read_adr']) {
      expect(s.permissions.allow).toContain(`mcp__runcastle__${tool}`)
    }
  })

  it('emits the verified hooks JSON shape with correct events + timeouts', () => {
    const s = renderSettings('C:\\hooks\\hook-client.ts')

    // SessionStart: one entry per source, command hook, timeout 20 (the hook
    // client retries it). REGRESSION:
    // registering `startup` alone meant every `--resume` launch (revisit, merge-
    // conflict resolve, any reopened terminal) fired source=resume, matched
    // nothing, and never reached the hook receiver — so the session never went
    // live and its kickoff was never typed.
    expect(s.hooks.SessionStart.map((h) => h.matcher)).toEqual([...SESSION_START_SOURCES])
    expect(s.hooks.SessionStart.map((h) => h.matcher)).toContain('resume')
    for (const entry of s.hooks.SessionStart) {
      const start = entry.hooks[0]
      expect(start.type).toBe('command')
      expect(start.timeout).toBe(20)
      expect(start.command).toBe(hookLine('C:\\hooks\\hook-client.ts', 'session-start'))
    }

    // UserPromptSubmit: NO matcher, timeout 5 (inside its 30s budget)
    expect(s.hooks.UserPromptSubmit[0]).not.toHaveProperty('matcher')
    const prompt = s.hooks.UserPromptSubmit[0].hooks[0]
    expect(prompt.timeout).toBe(5)
    expect(prompt.command).toBe(hookLine('C:\\hooks\\hook-client.ts', 'user-prompt'))

    // SessionEnd: NO matcher, timeout 10
    expect(s.hooks.SessionEnd[0]).not.toHaveProperty('matcher')
    expect(s.hooks.SessionEnd[0].hooks[0].command).toBe(
      hookLine('C:\\hooks\\hook-client.ts', 'session-end'),
    )
  })

  /**
   * Ticket 4 — the turn-state hook. Without `Stop` the server only ever hears
   * that a prompt went IN, so a live session looks identical whether the agent
   * is mid-turn or has been waiting on the human for an hour.
   */
  it('registers the Stop hook so the end of an agent turn is observable', () => {
    const s = renderSettings('C:\\hooks\\hook-client.ts')

    // Stop takes NO matcher (CC-INTEGRATION-NOTES §2 — silently ignored there).
    expect(s.hooks.Stop[0]).not.toHaveProperty('matcher')
    expect(s.hooks.Stop[0].hooks[0]).toMatchObject({
      type: 'command',
      command: hookLine('C:\\hooks\\hook-client.ts', 'stop'),
      timeout: 5,
    })
  })

  it('registers Stop for every session kind — turn state is not kind-specific', () => {
    for (const kind of SessionKind.options) {
      const s = renderSettings('C:\\hooks\\hook-client.ts', kind)
      expect(s.hooks.Stop[0].hooks[0].command).toBe(hookLine('C:\\hooks\\hook-client.ts', 'stop'))
    }
  })

  /**
   * The talk-session edit guard (F2). Nothing but a prompt sentence stood
   * between a session told to grill and a session that just implemented the
   * feature itself — full checkout, `acceptEdits`, no deny hook anywhere.
   */
  it('registers the PreToolUse guards for every kind, the orchestrator included', () => {
    for (const kind of ['chat', 'drive-fix', 'project'] as const) {
      const guard = renderSettings('C:\\hooks\\hook-client.ts', kind).hooks.PreToolUse
      expect(guard).toHaveLength(2)
      expect(guard?.[0].matcher).toBe('Edit|Write|NotebookEdit|apply_patch|Bash|PowerShell')
      expect(guard?.[0].hooks[0]).toMatchObject({
        type: 'command',
        command: hookLine('C:\\hooks\\hook-client.ts', 'pre-tool'),
        timeout: 5,
      })
    }
    // The orchestrator keeps whole-repo write access (the edit and install
    // guards pass it); it gains the hook for the remote guard
    // (agents-never-stop-for-approval decision 8).
  })

  /**
   * questions-arrive-while-the-agent-works decision 9: a lead and an
   * orchestrator ask with `push_question` alone, so Claude Code's built-in
   * question tool, which stops the agent until it is answered, is denied to
   * them. Every other kind keeps it.
   */
  it('denies the built-in question tool to a lead and an orchestrator only', () => {
    for (const kind of [undefined, ...SessionKind.options]) {
      const s = renderSettings('C:\\hooks\\hook-client.ts', kind, 'C:\\pack')
      if (kind === 'chat' || kind === 'project') expect(s.permissions.deny, kind).toContain('AskUserQuestion')
      else expect(s.permissions.deny, String(kind)).not.toContain('AskUserQuestion')
      for (const tool of ['push_question', 'remove_question']) expect(s.permissions.allow).toContain(`mcp__runcastle__${tool}`)
    }
  })

  /**
   * a-runcastle-agent-never-messages-another-project-s-session: a feature lead
   * of another project picked runcastle's orchestrator from Claude Code's
   * `ListAgents` and sent it that project's CONTEXT.md terms. Every kind is
   * launched unable to list sessions, with `SendMessage` behind the hook
   * client's send guard and other sessions' messages refused.
   */
  it('gives every kind no reach into other Claude sessions', () => {
    for (const kind of [undefined, ...SessionKind.options]) {
      for (const purpose of [undefined, ...SessionPurpose.options]) {
        const s = renderSettings('C:\\hooks\\hook-client.ts', kind, 'C:\\pack', purpose)
        expect(s.permissions.deny).toContain('ListAgents')
        expect(s.permissions.deny).not.toContain('SendMessage')
        expect(s.permissions.allow.join(' ')).not.toMatch(/SendMessage|ListAgents/)
        expect(s.crossSessionInbound).toBe('refuse')
        expect(s.hooks.PreToolUse).toContainEqual({
          matcher: 'SendMessage',
          hooks: [{ type: 'command', command: hookLine('C:\\hooks\\hook-client.ts', 'send-guard'), timeout: 20 }],
        })
        // The edit tools' guard never matches SendMessage, so the send guard is its only hook.
        expect(s.hooks.PreToolUse?.[0]?.matcher.split('|')).not.toContain('SendMessage')
      }
    }
  })

  /**
   * ADR-0015: what runcastle says to a session later — the orchestrator's
   * lines, a lead's wakes — is a prompt into its thread, so no session's
   * settings carry a hook that waits for messages.
   */
  it('gives no session a message waiter', () => {
    for (const kind of SessionKind.options) {
      for (const purpose of [undefined, ...SessionPurpose.options]) {
        const s = renderSettings('C:\\hooks\\hook-client.ts', kind, 'C:\\pack', purpose)
        expect(JSON.stringify(s)).not.toMatch(/wait-messages|asyncRewake|"async"/)
        expect(s.hooks.Stop[0].hooks.map((h) => h.command)).toEqual([hookLine('C:\\hooks\\hook-client.ts', 'stop')])
        for (const entry of s.hooks.SessionStart) expect(entry.hooks).toHaveLength(1)
      }
    }
  })

  it('leaves every other session’s settings exactly as they were', () => {
    for (const kind of SessionKind.options.filter((k) => k !== 'chat')) {
      const plain = JSON.stringify(renderSettings('C:\\hooks\\hook-client.ts', kind, 'C:\\pack'))
      if (kind !== 'project') {
        expect(plain).not.toContain('wait-messages')
        expect(plain).not.toContain('asyncRewake')
      }
      for (const purpose of SessionPurpose.options) {
        // Setup mode widens a scenario session's `git add` on purpose (scenario-session.test.ts).
        if (kind === 'scenario' && purpose === 'scenario-setup') continue
        expect(JSON.stringify(renderSettings('C:\\hooks\\hook-client.ts', kind, 'C:\\pack', purpose))).toBe(plain)
      }
    }
  })
})

describe('renderMcpConfig', () => {
  it('is an http server carrying the X-Runcastle-Session header', () => {
    const m = renderMcpConfig(session({ id: 'sess_777' }), config)
    expect(m.mcpServers.runcastle.type).toBe('http')
    expect(m.mcpServers.runcastle.url).toBe('http://localhost:4512/mcp')
    expect(m.mcpServers.runcastle.headers['X-Runcastle-Session']).toBe('sess_777')
  })
})

describe('renderSystemPrompt', () => {
  /**
   * Every feature chat is the lead from its first message, with one brief
   * (tickets-and-review-are-tools-not-phases decision 4): attended, headless
   * wake, self-plan, relay and resolve-conflict, in any state of the feature.
   */
  const CHAT_LAUNCHES: [string, string | undefined, boolean][] = [
    ['attended', undefined, false],
    ['headless wake', undefined, true],
    ['self-plan', 'self-plan', true],
    ['relay', 'relay', true],
    ['resolve-conflict', 'resolve-conflict', false],
  ]
  const STATES: Partial<Feature>[] = [
    {},
    {},
    { stoppedAt: 1 },
    { status: 'shipped' },
  ]

  it('gives every feature chat, in any state, one brief of session facts naming the feature skill', () => {
    for (const [name, purpose, headless] of CHAT_LAUNCHES) {
      for (const state of STATES) {
        const p = renderSystemPrompt(feature(state), 'chat', purpose as SessionPurpose | undefined, undefined, headless)
        expect(p, name).toContain("You are this feature's **lead**, from your first message")
        expect(p, name).toContain('Invoke the `/runcastle:feature` skill')
        expect(p, name).toContain('Feature: `dark-mode`, on branch `feature/dark-mode`')
        expect(p, name).toContain("Working directory: the feature's own worktree")
        expect(p, name).toContain('Docs folder: `docs/features/dark-mode/`. Its `brief.md` holds the human\'s words, decisions and build notes')
        expect(p, name).toContain("Your commits land through the feature's landing queue")
        expect(p, name).toContain('wait while the human is driving the feature')
        expect(p, name).toContain('Never reword a `ticket(<seq>): …` or `runcastle: …` commit')
        // How the lead works is the feature skill's (skills-become-short-rules): no rule restated here.
        expect(p, name).not.toMatch(/phase/i)
        expect(p, name).not.toMatch(/\bround|ticket rows?|\bowner|\bbusy\b|waiting kind|dispatch|Routing|five destinations/i)
        expect(p, name).not.toMatch(/\bGo\b|revisit|more rounds|ideat|\(feature lead\)|runcastle:(lead|design)/i)
        expect(p, name).not.toMatch(/Talk sessions do not write code/)
      }
    }
  })

  it('says whether a human is present', () => {
    expect(renderSystemPrompt(feature(), 'chat')).toContain('A human is present')
    for (const [purpose, headless] of [[undefined, true], ['self-plan', false]] as const) {
      const p = renderSystemPrompt(feature(), 'chat', purpose, undefined, headless)
      expect(p).toContain('No human is present')
      expect(p).not.toContain('A human is present')
    }
  })

  it('spells the feature skill the way the runtime invokes it', () => {
    expect(renderSystemPrompt(feature(), 'chat', undefined, 'codex')).toContain('Invoke the `$feature` skill')
  })

  it('renders the same brief whatever the feature is doing', () => {
    const fresh = renderSystemPrompt(feature(), 'chat')
    for (const state of STATES) expect(renderSystemPrompt(feature(state), 'chat')).toBe(fresh)
  })

  it('adds one sentence for each errand, and nothing else', () => {
    // A self-planning run is unattended by definition, so it is compared with a headless brief.
    const errands: [SessionPurpose, RegExp, boolean][] = [
      ['self-plan', /automatic planning run: plan this feature by yourself, designing its screens where it adds or reshapes them, by .*`references\/planning-alone\.md`, ending on the decisions you made for the human, or, with none made and no design waiting, saying what you will build and building it; if the brief leaves open what the human gets, where it lives or who sees it, stop and ask that instead\.$/, true],
      ['relay', /relay run: the project's orchestrator, not the human, sent this conversation a message/, false],
      ['resolve-conflict', /resolves a merge conflict: merge the base branch in, resolve the conflicts/, false],
    ]
    for (const [purpose, sentence, headless] of errands) {
      const plain = renderSystemPrompt(feature(), 'chat', undefined, undefined, headless)
      const p = renderSystemPrompt(feature(), 'chat', purpose)
      const lines = p.split('\n')
      const extra = lines.filter((line) => !plain.split('\n').includes(line))
      expect(extra, purpose).toHaveLength(1)
      expect(extra[0], purpose).toMatch(sentence)
    }
  })

  it('tells a headless run no human is present, and to ask only through wait_for_you', () => {
    for (const purpose of [undefined, 'self-plan', 'relay'] as const) {
      const p = renderSystemPrompt(feature(), 'chat', purpose, undefined, true)
      expect(p).toContain('## No human is present')
      expect(p).toContain('write the question in full in your reply, call `wait_for_you` with a few-word why')
      expect(p).toContain('A refused tool is not a wait')
      expect(p).toContain('do what your opening prompt asks, in this one run')
    }
    expect(renderSystemPrompt(feature(), 'chat')).not.toContain('No human is present')
  })

  /**
   * No renderer restates the MCP tool list any more. Every tool is already in
   * the session's tool list with a schema-backed description, registration is
   * filtered by audience — so a hand-written copy can name a tool this session
   * was never given — and the copies that existed had already drifted apart
   * from each other and from the schema.
   */
  it('carries no MCP tool cheat-sheet in any renderer', () => {
    const prompts = [renderSystemPrompt(feature(), 'chat')]
    for (const p of prompts) expect(p).not.toContain('## runcastle MCP tools')
  })

  // Mapped ideation was retired (ADR-0012): no feature prompt still sends a
  // session to a waypoint, a converge or a map.
  it('mentions no waypoint, converge or map.md in any feature prompt', () => {
    for (const [, purpose, headless] of CHAT_LAUNCHES) {
      const p = renderSystemPrompt(feature(), 'chat', purpose as SessionPurpose | undefined, undefined, headless)
      expect(p).not.toMatch(/waypoint|converge|map\.md/i)
    }
  })
})

/**
 * The receiving end: split a Win32 command line back into argv by the
 * `CommandLineToArgvW` rules every CRT startup applies — quotes delimit, a
 * backslash run is literal unless it precedes a quote, an even run yields half
 * as many backslashes plus a delimiter, an odd run yields half plus a literal
 * quote. Written out rather than reusing the encoder in reverse so the
 * round-trip below is checked against the documented convention, not itself.
 */
function commandLineToArgv(commandLine: string): string[] {
  const argv: string[] = []
  let arg = ''
  let started = false
  let inQuotes = false
  let i = 0
  while (i < commandLine.length) {
    const ch = commandLine[i]
    if (!inQuotes && (ch === ' ' || ch === '\t')) {
      if (started) argv.push(arg)
      arg = ''
      started = false
      i++
      continue
    }
    started = true
    if (ch === '\\') {
      let slashes = 0
      while (commandLine[i] === '\\') {
        slashes++
        i++
      }
      if (commandLine[i] === '"') {
        arg += '\\'.repeat(Math.floor(slashes / 2))
        if (slashes % 2 === 1) arg += '"'
        else inQuotes = !inQuotes
        i++
      } else {
        arg += '\\'.repeat(slashes)
      }
      continue
    }
    if (ch === '"') {
      inQuotes = !inQuotes
      i++
      continue
    }
    arg += ch
    i++
  }
  if (started) argv.push(arg)
  return argv
}

/**
 * Everything a runtime's argv crosses between `buildXArgs` and the agent on
 * Windows: {@link spawnTargetFor} picks the real program (a `.cmd`/`.ps1` shim
 * is run through its interpreter, which pushes the argv further down the line),
 * the terminal backend flattens the result, and the process on the other side splits it
 * again. Whatever comes back is what the CLI actually parsed.
 */
function windowsSpawnRoundTrip(resolved: string, argv: string[]): string[] {
  const target = spawnTargetFor(resolved, argv)
  return commandLineToArgv(windowsCommandLine(target.file, target.args))
}

describe('buildClaudeArgs', () => {
  it('assembles the claude argv with the verified flags (embedded PTY spawn)', () => {
    const args = buildClaudeArgs({
      pluginDir: 'C:\\repo\\packages\\skills\\packs\\runcastle',
      settingsPath: 'C:\\s\\settings.json',
      mcpConfigPath: 'C:\\s\\mcp.json',
      systemPromptPath: 'C:\\s\\system-prompt.md',
      model: 'claude-sonnet-5',
    })
    expect(args).toEqual([
      '--settings',
      'C:\\s\\settings.json',
      '--mcp-config',
      'C:\\s\\mcp.json',
      '--plugin-dir',
      'C:\\repo\\packages\\skills\\packs\\runcastle',
      '--append-system-prompt-file',
      'C:\\s\\system-prompt.md',
      '--permission-mode',
      'acceptEdits',
      '--model',
      'claude-sonnet-5',
    ])
  })

  it('omits --strict-mcp-config by default so a session keeps the human’s own MCP servers', () => {
    const base = {
      pluginDir: 'C:\\repo\\pack',
      settingsPath: 'C:\\s\\settings.json',
      mcpConfigPath: 'C:\\s\\mcp.json',
      systemPromptPath: 'C:\\s\\system-prompt.md',
      model: 'claude-sonnet-5',
    }
    // default (sessionMcp: 'inherit') — the flag would suppress user/project/plugin servers
    expect(buildClaudeArgs(base)).not.toContain('--strict-mcp-config')
    // ...but runcastle's own server is always attached either way
    expect(buildClaudeArgs(base)).toContain('--mcp-config')

    // sessionMcp: 'runcastleOnly' — opt back in to the hermetic tool surface
    const strict = buildClaudeArgs({ ...base, strictMcp: true })
    expect(strict).toContain('--strict-mcp-config')
    // still immediately after the config it restricts to
    expect(strict[strict.indexOf('--strict-mcp-config') - 1]).toBe('C:\\s\\mcp.json')
  })

  it('prepends --resume <ccSessionId> when resuming a conversation', () => {
    const base = {
      pluginDir: 'C:\\repo\\pack',
      settingsPath: 'C:\\s\\settings.json',
      mcpConfigPath: 'C:\\s\\mcp.json',
      systemPromptPath: 'C:\\s\\system-prompt.md',
      model: 'claude-sonnet-5',
    }
    // no resume → no --resume flag
    expect(buildClaudeArgs(base)).not.toContain('--resume')
    // with resume → the flag leads the argv, followed by the cc session id
    const args = buildClaudeArgs({ ...base, resumeSessionId: 'cc-42' })
    expect(args.slice(0, 2)).toEqual(['--resume', 'cc-42'])
  })

  it('always carries --model from config so sessions never inherit the CLI default', () => {
    const args = buildClaudeArgs({
      pluginDir: 'C:\\repo\\pack',
      settingsPath: 'C:\\s\\settings.json',
      mcpConfigPath: 'C:\\s\\mcp.json',
      systemPromptPath: 'C:\\s\\system-prompt.md',
      model: 'claude-sonnet-5',
      resumeSessionId: 'cc-42',
    })
    // present on the resume path too (both spawn paths share buildClaudeArgs)
    const at = args.indexOf('--model')
    expect(at).toBeGreaterThan(-1)
    expect(args[at + 1]).toBe('claude-sonnet-5')
  })

  it('puts a kickoff last verbatim for fresh and resumed launches', () => {
    const base = {
      pluginDir: 'C:\\repo\\pack',
      settingsPath: 'C:\\s\\settings.json',
      mcpConfigPath: 'C:\\s\\mcp.json',
      systemPromptPath: 'C:\\s\\system-prompt.md',
      model: 'claude-sonnet-5',
    }
    const kickoffLine = `Invoke "the skill" and preserve the user's words.`
    const args = buildClaudeArgs({ ...base, kickoffLine })
    expect(args.at(-1)).toBe(kickoffLine)
    expect(buildClaudeArgs({ ...base, resumeSessionId: 'cc-42', kickoffLine }).at(-1)).toBe(kickoffLine)
    // Verbatim in the array is only half the claim: the quotes and the
    // apostrophe have to survive the Windows command line too, spawned
    // directly...
    expect(windowsSpawnRoundTrip('C:\\bin\\claude.exe', args)).toEqual([
      'C:\\bin\\claude.exe',
      ...args,
    ])
    // ...and through the npm shim, where the interpreter's own argv wraps it.
    expect(windowsSpawnRoundTrip('C:\\npm\\claude.cmd', args).at(-1)).toBe(kickoffLine)
  })

  it('rejects a kickoff near the Windows command-line ceiling', () => {
    expect(() =>
      buildClaudeArgs({
        pluginDir: 'p', settingsPath: 's', mcpConfigPath: 'm', systemPromptPath: 'x',
        model: 'claude-sonnet-5', kickoffLine: 'x'.repeat(MAX_KICKOFF_ARGV + 1),
      }),
    ).toThrow(/maximum/)
  })

  it('runs a headless launch in print mode with the kickoff as its prompt', () => {
    const base = {
      pluginDir: 'C:\\repo\\pack',
      settingsPath: 'C:\\s\\settings.json',
      mcpConfigPath: 'C:\\s\\mcp.json',
      systemPromptPath: 'C:\\s\\system-prompt.md',
      model: 'claude-sonnet-5',
    }
    const kickoffLine = 'Plan this feature with no human present.'
    const args = buildClaudeArgs({ ...base, kickoffLine, headless: true })
    expect(args[0]).toBe('-p')
    expect(args).not.toContain('--resume')
    expect(args.at(-1)).toBe(kickoffLine)
    // The same flags as the interactive launch, plus print mode.
    expect(args.filter((a) => a !== '-p')).toEqual(buildClaudeArgs({ ...base, kickoffLine }))
    expect(() => buildClaudeArgs({ ...base, headless: true })).toThrow(/kickoff/)
  })

  it('resumes a headless launch given a conversation (a relay)', () => {
    const args = buildClaudeArgs({
      pluginDir: 'C:\\repo\\pack',
      settingsPath: 'C:\\s\\settings.json',
      mcpConfigPath: 'C:\\s\\mcp.json',
      systemPromptPath: 'C:\\s\\system-prompt.md',
      model: 'claude-sonnet-5',
      kickoffLine: 'Apply the message.',
      resumeSessionId: 'cc-42',
      headless: true,
    })
    expect(args.slice(0, 3)).toEqual(['-p', '--resume', 'cc-42'])
    expect(args.at(-1)).toBe('Apply the message.')
  })
})

describe('buildCodexArgs', () => {
  it('runs a headless launch as `exec` with the kickoff as its prompt', () => {
    const kickoffLine = 'Plan this feature with no human present.'
    expect(buildCodexArgs({ kickoffLine, headless: true })).toEqual([
      'exec', '--dangerously-bypass-hook-trust', kickoffLine,
    ])
    expect(() => buildCodexArgs({ headless: true })).toThrow(/kickoff/)
  })

  it('resumes a headless launch as `exec resume <id> <prompt>` (a relay)', () => {
    expect(buildCodexArgs({ kickoffLine: 'Apply it.', resumeSessionId: 'thread-42', headless: true }))
      .toEqual(['exec', 'resume', '--dangerously-bypass-hook-trust', 'thread-42', 'Apply it.'])
  })

  it('keeps the trust flag and appends a fresh kickoff verbatim', () => {
    const kickoffLine = `Invoke "the skill" and preserve the user's words.`
    const args = buildCodexArgs({ kickoffLine })
    expect(args).toEqual(['--dangerously-bypass-hook-trust', kickoffLine])
    // ...and the same line still reads back intact once it has crossed the
    // Windows command line, spawned directly and through the npm shim.
    expect(windowsSpawnRoundTrip('C:\\bin\\codex.exe', args)).toEqual([
      'C:\\bin\\codex.exe',
      ...args,
    ])
    expect(windowsSpawnRoundTrip('C:\\npm\\codex.cmd', args).at(-1)).toBe(kickoffLine)
  })

  it('can deliver a positional prompt into a resumed conversation', () => {
    const kickoffLine = 'fresh state briefing'
    expect(buildCodexArgs({ resumeSessionId: 'thread-42', kickoffLine })).toEqual([
      'resume', 'thread-42', '--dangerously-bypass-hook-trust', kickoffLine,
    ])
  })
})

describe('writeSessionArtifacts', () => {
  const created: string[] = []
  afterEach(() => {
    for (const id of created) rmSync(sessionDir(id), { recursive: true, force: true })
    created.length = 0
  })

  it('writes system-prompt.md, settings.json and mcp.json into the session dir', async () => {
    const sess = session({ id: `sess_test_${Date.now()}` })
    created.push(sess.id)

    const out = await writeSessionArtifacts({
      session: sess,
      feature: feature(),
      project: {
        id: 'proj_1',
        name: 'p',
        repoPath: 'C:\\repo',
      },
      config,
    })

    expect(out.systemPromptPath).toBe(join(sessionDir(sess.id), 'system-prompt.md'))

    const settings = JSON.parse(readFileSync(out.settingsPath, 'utf8'))
    expect(settings.hooks.SessionStart.map((h: { matcher: string }) => h.matcher)).toEqual([
      ...SESSION_START_SOURCES,
    ])
    expect(settings.hooks.SessionStart[0].hooks[0].command).toContain(hookClientPath())
    expect(settings.permissions.allow).toContain('mcp__runcastle__declare_ready')
    // the pack the session's skills load from is readable without a prompt
    expect(settings.permissions.allow).toContain(skillPackReadRule(resolvePluginDir()))
    // the edit guard reaches the session as a real registered hook, not just a rule
    expect(settings.hooks.PreToolUse[0].matcher).toBe('Edit|Write|NotebookEdit|apply_patch|Bash|PowerShell')
    expect(settings.hooks.PreToolUse[0].hooks[0].command).toContain('pre-tool')

    const mcp = JSON.parse(readFileSync(out.mcpConfigPath, 'utf8'))
    expect(mcp.mcpServers.runcastle.headers['X-Runcastle-Session']).toBe(sess.id)

    expect(readFileSync(out.systemPromptPath, 'utf8')).toContain('/runcastle:feature')
  })
})

describe('renderSessionPrompt', () => {
  const project: Project = { id: 'proj_1', name: 'p', repoPath: 'C:\\repo' }

  const briefs: Array<[string, Partial<WriteArtifactsInput>]> = [
    ['feature chat', { feature: feature() }],
    ['resolve-conflict', { feature: feature({}), purpose: 'resolve-conflict' }],
    ['qa', { session: session({ kind: 'qa' }), feature: feature({}) }],
    ['self-plan', { feature: feature(), purpose: 'self-plan' }],
    [
      'project',
      {
        session: session({ kind: 'project' }),
        projectBrief: {
          project,
          branch: 'runcastle/project',
          worktreePath: 'C:\\wt\\p',
          base: 'main',
          openNotes: 0,
        },
      },
    ],
  ]

  // The lead's and the orchestrator's skills carry how to talk to the human
  // (skills-become-short-rules); every briefing ends on the one copy of the
  // writing rules (agents-write-shorter).
  it.each(briefs)('ends a %s brief on the writing rules, without the worker section', (_, brief) => {
    const prompt = renderSessionPrompt({ session: session(), project, config, ...brief })

    expect(prompt).not.toContain('## How to talk to the human')
    expect(prompt).not.toContain('outranks')
    expect(prompt).toContain('## Your task')
    expect(prompt.split('## How to write')).toHaveLength(2)
    expect(prompt.endsWith(writingSection())).toBe(true)
  })

  it('ends a host worker brief with how to talk to the human, then the writing rules, each once', () => {
    const prompt = renderSessionPrompt({
      session: session({ kind: 'worker' }),
      project,
      config,
      feature: feature(),
      hostWorker: { briefing: '# a review worker\n\nReview the diff.\n', env: {} },
    })

    expect(prompt.startsWith('# a review worker\n\nReview the diff.')).toBe(true)
    expect(prompt.split('## How to talk to the human')).toHaveLength(2)
    expect(prompt).toContain(talkingToTheHumanSection())
    expect(prompt.split('## How to write')).toHaveLength(2)
    expect(prompt.endsWith(writingSection())).toBe(true)
  })

  it('tells every session its session-to-session messaging is off, once', () => {
    const prompts = [
      renderSessionPrompt({ session: session({ kind: 'chat' }), project, config, feature: feature() }),
      renderSessionPrompt({
        session: session({ kind: 'worker' }),
        project,
        config,
        feature: feature(),
        hostWorker: { briefing: '# a review worker\n\nReview the diff.\n', env: {} },
      }),
    ]
    for (const prompt of prompts) {
      expect(prompt.split('`ListAgents` is denied')).toHaveLength(2)
      expect(prompt).toContain('`hand_back`')
    }
  })
})

/**
 * The AgentRuntime seam. Every launch now goes through an adapter, so the thing
 * to pin is that the Claude adapter builds EXACTLY what the four launch sites
 * used to build inline — same argv, same three artifact files, same env, same
 * scrub list — for every session kind. `buildClaudeArgs` is the pre-refactor
 * argv builder, unchanged, so comparing against it is comparing against what
 * shipped before.
 */
describe('claudeRuntime.writeArtifacts', () => {
  const created: string[] = []
  afterEach(() => {
    for (const id of created) rmSync(sessionDir(id), { recursive: true, force: true })
    created.length = 0
  })

  const project: Project = { id: 'proj_1', name: 'p', repoPath: 'C:\\repo' }

  /** The brief each kind is launched with — exactly the one its launch site passes. */
  function briefFor(kind: SessionKind): Partial<WriteArtifactsInput> {
    if (kind === 'project') {
      return {
        projectBrief: {
          project,
          branch: 'runcastle/project',
          worktreePath: 'C:\\wt\\p',
          base: 'main',
          openNotes: 0,
        },
      }
    }
    return { feature: feature() }
  }

  async function launchSpec(
    kind: SessionKind,
    extra: Partial<RuntimeLaunchInput> = {},
  ): Promise<RuntimeLaunchSpec> {
    const sess = session({ id: `sess_rt_${kind}`, kind })
    created.push(sess.id)
    return claudeRuntime.writeArtifacts({
      session: sess,
      project,
      config,
      ...briefFor(kind),
      worktreePath: 'C:\\wt\\dark-mode',
      serverUrl: 'http://localhost:4512',
      model: 'claude-sonnet-5',
      ...extra,
    })
  }

  it.each(SessionKind.options.filter((k) => k !== 'drive-fix' && k !== 'scenario'))('builds the pre-refactor argv for a %s session', async (kind) => {
    const spec = await launchSpec(kind)
    const dir = sessionDir(`sess_rt_${kind}`)

    expect(spec.argv).toEqual(
      buildClaudeArgs({
        pluginDir: resolvePluginDir(),
        settingsPath: join(dir, 'settings.json'),
        mcpConfigPath: join(dir, 'mcp.json'),
        systemPromptPath: join(dir, 'system-prompt.md'),
        model: 'claude-sonnet-5',
        strictMcp: false,
      }),
    )
    // the three files the launch sites used to collect from writeSessionArtifacts
    expect(spec.files).toEqual([
      join(dir, 'system-prompt.md'),
      join(dir, 'settings.json'),
      join(dir, 'mcp.json'),
    ])
    for (const file of spec.files) expect(existsSync(file)).toBe(true)
  })

  it('carries the two runcastle env vars, agent view off, and the CC nesting scrub list', async () => {
    const spec = await launchSpec('chat')
    expect(spec.env).toEqual({
      RUNCASTLE_SESSION_ID: 'sess_rt_chat',
      RUNCASTLE_SERVER_URL: 'http://localhost:4512',
      CLAUDE_CODE_DISABLE_AGENT_VIEW: '1',
      CLAUDE_CODE_AUTO_COMPACT_WINDOW: '300000',
    })
    // the marker that makes a nested CC skip writing its transcript, breaking --resume
    expect(spec.envScrub).toContain('CLAUDE_CODE_CHILD_SESSION')
    expect(spec.envScrub).toEqual([...CC_NESTING_ENV])
  })

  it('turns agent view off for a headless self-planning run too', async () => {
    const spec = await launchSpec('chat', { headless: true, kickoffLine: '/runcastle:plan' })
    expect(spec.argv[0]).toBe('-p')
    expect(spec.env.CLAUDE_CODE_DISABLE_AGENT_VIEW).toBe('1')
  })

  it('passes the launch options through to the flags they used to set inline', async () => {
    const resumed = await launchSpec('chat', { resumeSessionId: 'cc-42' })
    expect(resumed.argv.slice(0, 2)).toEqual(['--resume', 'cc-42'])

    // the orchestrator's `default` posture (decision 18), chosen by its site
    const projected = await launchSpec('project', { permissionMode: 'default' })
    expect(projected.argv[projected.argv.indexOf('--permission-mode') + 1]).toBe('default')

    // strictMcp is the adapter's own reading of config.sessionMcp
    const strict = await launchSpec('chat', {
      config: ConfigSchema.parse({ sessionMcp: 'runcastleOnly' }),
    })
    expect(strict.argv).toContain('--strict-mcp-config')
  })

  it('spells the kickoff line for every kind (the launcher no longer holds a table)', () => {
    for (const kind of SessionKind.options) {
      expect(claudeRuntime.kickoffLine(kind)).toBe(KICKOFF_LINES[kind])
    }
  })
})

/**
 * The same session over ACP (chat-as-web-components; ADR-0015): the adapter
 * process, the CLI it drives, and the briefing files riding the session `_meta`
 * as the flags the terminal launch passes.
 */
describe('claudeRuntime.acpLaunch', () => {
  const created: string[] = []
  afterEach(() => {
    for (const id of created) rmSync(sessionDir(id), { recursive: true, force: true })
    created.length = 0
  })

  const project: Project = { id: 'proj_1', name: 'p', repoPath: 'C:\\repo' }

  async function acpSpec(extra: Partial<RuntimeLaunchInput> = {}): Promise<AcpLaunchSpec> {
    const sess = session({ id: 'sess_acp_chat', kind: 'chat' })
    created.push(sess.id)
    return claudeRuntime.acpLaunch!({
      session: sess,
      project,
      config,
      feature: feature(),
      worktreePath: 'C:\\wt\\dark-mode',
      serverUrl: 'http://localhost:4512',
      model: 'claude-sonnet-5',
      ...extra,
    })
  }

  // sessions-never-pick-up-a-project-s-api-key: the adapter starts in the worktree, and Bun must not read its .env.
  it.skipIf(!bunForDotenv)('starts the adapter so a .env in its folder is not loaded', async () => {
    expect(keySeenByLaunchSpec(bunForDotenv!, await acpSpec())).toBe('KEY=<unset>')
  })

  it('runs the claude-agent-acp entry against the installed claude, with runcastle env and the nesting scrub', async () => {
    const spec = await acpSpec()
    expect(spec.command).toBe(process.execPath)
    expect(spec.args.slice(0, 2)).toEqual(['--no-env-file', `--config=${ensureEmptyBunfig()}`])
    expect(spec.args).toHaveLength(3)
    expect(spec.args[2].replace(/\\/g, '/')).toMatch(/@agentclientprotocol\/claude-agent-acp\/dist\/index\.js$/)
    expect(existsSync(spec.args[2])).toBe(true)
    expect(spec.env).toEqual({
      CLAUDE_CODE_EXECUTABLE: claudeRuntime.resolveBinary(),
      RUNCASTLE_SESSION_ID: 'sess_acp_chat',
      RUNCASTLE_SERVER_URL: 'http://localhost:4512',
      CLAUDE_CODE_DISABLE_AGENT_VIEW: '1',
      CLAUDE_CODE_AUTO_COMPACT_WINDOW: '300000',
    })
    expect(spec.envScrub).toEqual([...CC_NESTING_ENV])
  })

  it("sets the 300k auto-compact window for a feature's lead only (chats-compact-later-by-kind)", async () => {
    expect((await acpSpec()).env.CLAUDE_CODE_AUTO_COMPACT_WINDOW).toBe('300000')
    // Decision 16: the human's own `autoCompactEnabled: false` cannot switch it off.
    const settingsOf = (id: string) => JSON.parse(readFileSync(join(sessionDir(id), 'settings.json'), 'utf8'))
    expect(settingsOf('sess_acp_chat').autoCompactEnabled).toBe(true)
    for (const kind of ['side', 'qa'] as const) {
      const sess = session({ id: `sess_acp_${kind}`, kind })
      created.push(sess.id)
      const spec = await claudeRuntime.acpLaunch!({
        session: sess,
        project,
        config,
        feature: feature(),
        worktreePath: 'C:\\wt\\dark-mode',
        serverUrl: 'http://localhost:4512',
        model: 'claude-sonnet-5',
      })
      expect(spec.env).not.toHaveProperty('CLAUDE_CODE_AUTO_COMPACT_WINDOW')
      expect(settingsOf(sess.id)).not.toHaveProperty('autoCompactEnabled')
    }
  })

  it('sets the worker window and the switch for a worker, over the human\'s own settings (chats-compact-later-by-kind)', async () => {
    const sess = session({ id: 'sess_acp_worker', kind: 'worker' })
    created.push(sess.id)
    const spec = await claudeRuntime.acpLaunch!({
      session: sess,
      project,
      config,
      feature: feature(),
      worktreePath: 'C:\\wt\\dark-mode',
      serverUrl: 'http://localhost:4512',
      model: 'claude-sonnet-5',
    })
    expect(spec.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW).toBe('400000')
    expect(JSON.parse(readFileSync(join(sessionDir(sess.id), 'settings.json'), 'utf8')).autoCompactEnabled).toBe(true)
  })

  it('gives an orchestrator chat the same mid-turn compaction window as a lead (agents-are-woken-only-when-it-matters decision 26)', () => {
    expect(autoCompactWindow({ kind: 'project', featureId: null }, config)).toBe(300_000)
    expect(autoCompactWindow({ kind: 'chat', featureId: 'feat' }, config)).toBe(300_000)
    expect(autoCompactWindow({ kind: 'side', featureId: 'feat' }, config)).toBeUndefined()
    expect(autoCompactWindow({ kind: 'qa', featureId: 'feat' }, config)).toBeUndefined()
  })

  it('gives every worker its own, higher ceiling (chats-compact-later-by-kind)', () => {
    expect(autoCompactWindow({ kind: 'worker', featureId: 'feat' }, config)).toBe(400_000)
  })

  it('follows the two settings, and 0 leaves the runtime its own (chats-compact-later-by-kind)', () => {
    const set = { chatCompactTokens: 250_000, workerCompactTokens: 0 }
    expect(autoCompactWindow({ kind: 'project', featureId: null }, set)).toBe(250_000)
    expect(autoCompactWindow({ kind: 'chat', featureId: 'feat' }, set)).toBe(250_000)
    expect(autoCompactWindow({ kind: 'worker', featureId: 'feat' }, set)).toBeUndefined()
  })

  it('carries the model, the permission mode, the briefing files, prompt suggestions, file checkpoints and the background task set in the session _meta', async () => {
    const spec = await acpSpec()
    const dir = sessionDir('sess_acp_chat')
    expect(spec.files).toEqual([join(dir, 'system-prompt.md'), join(dir, 'settings.json'), join(dir, 'mcp.json')])
    for (const file of spec.files) expect(existsSync(file)).toBe(true)
    expect(spec.sessionMeta).toEqual({
      claudeCode: {
        emitRawSDKMessages: [
          { type: 'system', subtype: 'background_tasks_changed' },
          { type: 'system', subtype: 'session_state_changed' },
          { type: 'assistant' },
        ],
        options: {
          model: 'claude-sonnet-5',
          permissionMode: 'acceptEdits',
          promptSuggestions: true,
          enableFileCheckpointing: true,
          perTaskStopAffordance: false,
          ...sdkExecutableArgs(spec.env.CLAUDE_CODE_EXECUTABLE as string, true),
          extraArgs: {
            settings: join(dir, 'settings.json'),
            'mcp-config': join(dir, 'mcp.json'),
            'plugin-dir': resolvePluginDir(),
            'append-system-prompt-file': join(dir, 'system-prompt.md'),
          },
        },
      },
    })
    expect(spec.sessionMode).toBe('acceptEdits')
  })

  // sessions-never-pick-up-a-project-s-api-key: the adapter runs under Bun, so its
  // SDK starts a JavaScript `claude` with Bun in the worktree; that Bun gets the
  // flag through the adapter's options. A native binary takes no runtime flag.
  it('passes --no-env-file and the empty Bun config to the SDK exactly when claude is a JavaScript CLI', async () => {
    const spec = await acpSpec()
    const executable = spec.env.CLAUDE_CODE_EXECUTABLE as string
    const options = (spec.sessionMeta.claudeCode as { options: { executableArgs?: string[] } }).options
    expect(options.executableArgs).toEqual(/\.(c|m)?js$/i.test(executable) ? ['--no-env-file', `--config=${ensureEmptyBunfig()}`] : undefined)
  })

  it('takes the launch posture and the strict MCP setting', async () => {
    const spec = await acpSpec({ permissionMode: 'bypassPermissions', config: ConfigSchema.parse({ sessionMcp: 'runcastleOnly' }) })
    const options = (spec.sessionMeta.claudeCode as { options: { permissionMode: string; extraArgs: Record<string, string | null> } }).options
    expect(options.permissionMode).toBe('bypassPermissions')
    expect(spec.sessionMode).toBe('bypassPermissions')
    expect(options.extraArgs['strict-mcp-config']).toBeNull()
  })
})

/**
 * The Codex adapter (decision 9). Where the Claude adapter passes flags against
 * the human's real home, this one BUILDS a home — so what has to be pinned is
 * the content of that home, since every per-session decision the flags used to
 * carry now lives in a file inside it.
 *
 * `CODEX_HOME` is redirected at a temp dir for the whole block: the adapter
 * borrows the human's credentials and (on `inherit`) their MCP servers from
 * there, and a test that read the developer's real `~/.codex` would pass or fail
 * on whether they happen to be logged in.
 */
describe('codexRuntime.writeArtifacts', () => {
  const project: Project = { id: 'proj_1', name: 'p', repoPath: '/repo' }
  const created: string[] = []
  let userHome: string
  let worktree: string
  let realCodexHome: string | undefined

  beforeEach(() => {
    userHome = mkdtempSync(join(tmpdir(), 'runcastle-codex-home-'))
    worktree = mkdtempSync(join(tmpdir(), 'runcastle-codex-wt-'))
    realCodexHome = process.env.CODEX_HOME
    process.env.CODEX_HOME = userHome
    writeFileSync(join(userHome, 'auth.json'), '{"tokens":{"id_token":"real"}}', 'utf8')
  })

  afterEach(() => {
    if (realCodexHome === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = realCodexHome
    for (const id of created) rmSync(sessionDir(id), { recursive: true, force: true })
    created.length = 0
    rmSync(userHome, { recursive: true, force: true })
    rmSync(worktree, { recursive: true, force: true })
  })

  async function launchSpec(
    kind: SessionKind = 'chat',
    extra: Partial<RuntimeLaunchInput> = {},
  ): Promise<RuntimeLaunchSpec> {
    const sess = session({ id: `sess_codex_${kind}`, kind })
    created.push(sess.id)
    return codexRuntime.writeArtifacts({
      session: sess,
      feature: feature(),
      project,
      config,
      worktreePath: worktree,
      serverUrl: 'http://localhost:4512',
      model: 'gpt-5.6-sol',
      ...extra,
    })
  }

  /** The generated `config.toml` of a just-written session home. */
  function configToml(sessionId: string): string {
    return readFileSync(join(codexHomeDir(sessionId), 'config.toml'), 'utf8')
  }

  it('writes a synthetic CODEX_HOME: config, hooks, per-kind prompt, borrowed auth', async () => {
    const spec = await launchSpec('chat')
    const home = codexHomeDir('sess_codex_chat')

    expect(spec.files).toEqual(
      expect.arrayContaining([
        join(home, 'config.toml'),
        join(home, 'hooks.json'),
        join(home, 'AGENTS.md'),
        join(home, 'auth.json'),
      ]),
    )
    for (const file of spec.files) expect(existsSync(file)).toBe(true)

    // auth is BORROWED byte-for-byte, never managed (decision 5)
    expect(readFileSync(join(home, 'auth.json'), 'utf8')).toBe(
      readFileSync(join(userHome, 'auth.json'), 'utf8'),
    )
  })

  it('pins the model, the acceptEdits analogue, project trust and the MCP identity header', async () => {
    await launchSpec('chat')
    const toml = configToml('sess_codex_chat')

    expect(toml).toContain('model = "gpt-5.6-sol"')
    // the `--permission-mode acceptEdits` analogue: writes inside the worktree
    // without prompting — a dialog blocks BEFORE SessionStart, stranding the session
    // (win32 is the one unsandboxed case — pinned by its own test below)
    expect(toml).toContain(
      process.platform === 'win32'
        ? 'sandbox_mode = "danger-full-access"'
        : 'sandbox_mode = "workspace-write"',
    )
    expect(toml).toContain('approval_policy = "never"')
    // a feature lead compacts a long turn at 300k, as on Claude Code (chats-compact-later-by-kind)
    expect(toml).toContain(
      'approval_policy = "never"\ncheck_for_update_on_startup = false\nmodel_auto_compact_token_limit = 300000\n\n[features]',
    )
    // the first-run "do you trust this folder?" gate, answered up front
    expect(toml).toContain(`[projects.${JSON.stringify(worktree)}]`)
    expect(toml).toContain('trust_level = "trusted"')
    // the same server, behind the same identity header the MCP route already gates on
    expect(toml).toContain('[mcp_servers.runcastle]')
    expect(toml).toContain('url = "http://localhost:4512/mcp"')
    expect(toml).toContain('http_headers = { "X-Runcastle-Session" = "sess_codex_chat" }')
  })

  it("gives a feature's lead and its workers the auto-compact limit, and not side or qa sessions", () => {
    const render = (kind: SessionKind) => renderCodexConfig({ session: session({ id: `sess_codex_${kind}`, kind }), config, model: 'gpt-5.6-sol', worktreePath: worktree })
    expect(render('chat')).toContain('model_auto_compact_token_limit = 300000')
    expect(render('worker')).toContain('model_auto_compact_token_limit = 400000')
    expect(render('side')).not.toContain('model_auto_compact_token_limit')
    expect(render('qa')).not.toContain('model_auto_compact_token_limit')
  })

  it('runs an unattended session unsandboxed on win32, where workspace-write degrades to read-only', () => {
    const render = (platform: NodeJS.Platform, permissionMode?: string) =>
      renderCodexConfig({
        session: session({ id: 'sess_codex_self_plan', kind: 'chat' }),
        config,
        model: 'gpt-5.6-terra',
        worktreePath: worktree,
        platform,
        ...(permissionMode ? { permissionMode } : {}),
      })

    // Codex enforces workspace-write on Windows only through a sandbox setup a
    // generated home never ran; a `never` session there could write nothing.
    expect(render('win32')).toContain('sandbox_mode = "danger-full-access"')
    expect(render('win32', 'acceptEdits')).toContain('sandbox_mode = "danger-full-access"')
    // a session that asks keeps the sandbox: a blocked write is a question
    expect(render('win32', 'default')).toContain('sandbox_mode = "workspace-write"')
    // elsewhere the sandbox enforces itself and nothing changes
    expect(render('linux')).toContain('sandbox_mode = "workspace-write"')
    expect(render('darwin')).toContain('sandbox_mode = "workspace-write"')
  })

  it('pre-approves runcastle\'s own tools, so a session that never asks can still call them', async () => {
    // Under `approval_policy = "never"` Codex refuses every MCP call it would
    // have asked about — "MCP tool call requires approval, but approval policy
    // is never" — which left a self-planning run, and the chat resumed after it,
    // unable to read its feature or record a decision. `approve` is the variant
    // pinned against codex-cli 0.155.1 (`auto | prompt | writes | approve`).
    const approved = '[mcp_servers.runcastle]\nurl = "http://localhost:4512/mcp"\n' +
      'http_headers = { "X-Runcastle-Session" = "sess_codex_chat" }\n' +
      'default_tools_approval_mode = "approve"\n'

    await launchSpec('chat', { headless: true, kickoffLine: '$feature' })
    expect(configToml('sess_codex_chat')).toContain(approved)

    // the chat that resumes the run gets its home rewritten, and keeps the grant
    await launchSpec('chat', { resumeSessionId: '01a12ee7-9008-7c32-906f-01d8905afd1b' })
    expect(configToml('sess_codex_chat')).toContain(approved)
  })

  it('turns hook discovery on, so the generated hooks.json is discoverable at all', async () => {
    await launchSpec('chat')
    // Without it `list_hooks` returns nothing and the hooks.json written beside
    // this config is read by nobody. `hooks` is the canonical feature key,
    // spelled as a boolean in `[features]` — the config struct is
    // `deny_unknown_fields`, so the spelling is the whole parse. Discovery is
    // necessary, not sufficient: see the `[features]` note on `renderCodexConfig`
    // for the verified reason an interactive session still never goes `live`.
    expect(configToml('sess_codex_chat')).toContain('[features]\nhooks = true')

    // every kind's hooks are discovered the same way, including the one whose
    // approval posture differs
    await launchSpec('project', {
      permissionMode: 'default',
      projectBrief: {
        project,
        branch: 'runcastle/project',
        worktreePath: worktree,
        base: 'main',
        openNotes: 0,
      },
    })
    expect(configToml('sess_codex_project')).toContain('[features]\nhooks = true')
  })

  it('maps the orchestrator\'s `default` posture to an approval policy that asks', async () => {
    await launchSpec('project', {
      permissionMode: 'default',
      projectBrief: {
        project,
        branch: 'runcastle/project',
        worktreePath: worktree,
        base: 'main',
        openNotes: 0,
      },
    })
    const projected = configToml('sess_codex_project')
    // decision 18: an orchestrator runs against the whole repo checkout, which
    // is why the Claude path is downgraded to `default` — `on-request` is the
    // prompting policy config.toml still accepts, so the same session on a Codex
    // model asks too. Not `untrusted`: the CLI now rejects it on config load.
    expect(projected).toContain('approval_policy = "on-request"')
    // the sandbox stays on for a session that asks, on every platform
    expect(projected).toContain('sandbox_mode = "workspace-write"')

    // a worktree-scoped kind keeps the acceptEdits analogue: it writes inside its
    // own checkout unattended
    await launchSpec('chat')
    expect(configToml('sess_codex_chat')).toContain('approval_policy = "never"')
  })

  it('registers the five lifecycle events against the same runtime-neutral hook client', async () => {
    await launchSpec('chat')
    const hooks = JSON.parse(
      readFileSync(join(codexHomeDir('sess_codex_chat'), 'hooks.json'), 'utf8'),
    )

    const client = hookClientPath()
    // `toMatchObject`, not `toEqual`: this test writes a real home on whatever
    // platform it runs on, and win32 entries carry a `commandWindows` besides.
    // The exact per-platform shape is pinned in the next test, which names the
    // platform instead of inheriting the host's.
    expect(hooks.hooks.SessionStart[0].hooks[0]).toMatchObject({
      type: 'command',
      command: hookLine(client, 'session-start'),
    })
    expect(hooks.hooks.UserPromptSubmit[0].hooks[0].command).toBe(hookLine(client, 'user-prompt'))
    expect(hooks.hooks.Stop[0].hooks[0].command).toBe(hookLine(client, 'stop'))
    expect(hooks.hooks.SessionEnd[0].hooks[0].command).toBe(hookLine(client, 'session-end'))
    // the edit and install guards reach a Codex session as the same deny hook,
    // matching the tool names Codex edits files (`apply_patch`) and runs shell
    // commands (`Bash`) with
    expect(hooks.hooks.PreToolUse[0].matcher).toBe('Edit|Write|NotebookEdit|apply_patch|Bash|PowerShell')
    expect(hooks.hooks.PreToolUse[0].hooks[0].command).toBe(hookLine(client, 'pre-tool'))
  })

  /**
   * The one thing about a hook entry that varies by platform, pinned against a
   * NAMED platform — so the same three cases are proven whichever host runs the
   * suite, rather than only the branch the host happens to take.
   */
  it('adds the win32 spelling of every hook command, and only there', () => {
    for (const platform of ['linux', 'darwin'] as const) {
      const posix = renderCodexHooks('/tmp/hook-client.ts', 'chat', platform)
      expect(posix.hooks.SessionStart[0].hooks[0]).toEqual({
        type: 'command',
        command: hookLine('/tmp/hook-client.ts', 'session-start'),
      })
      for (const group of Object.values(posix.hooks)) {
        for (const hook of group?.[0].hooks ?? []) {
          expect(hook).not.toHaveProperty('commandWindows')
        }
      }
    }

    const win = renderCodexHooks('C:\\hooks\\hook-client.ts', 'chat', 'win32')
    expect(win.hooks.SessionStart[0].hooks[0]).toEqual({
      type: 'command',
      command: hookLine('C:\\hooks\\hook-client.ts', 'session-start'),
      commandWindows: hookLine('C:\\hooks\\hook-client.ts', 'session-start'),
    })
    for (const group of Object.values(win.hooks)) {
      for (const hook of group?.[0].hooks ?? []) {
        expect(hook.commandWindows).toBe(hook.command)
      }
    }
  })

  it('registers the pre-tool hook for every kind, the orchestrator included, as Claude does', () => {
    expect(renderCodexHooks('/tmp/hook-client.ts', 'project').hooks.PreToolUse).toHaveLength(1)
    expect(renderCodexHooks('/tmp/hook-client.ts', 'chat').hooks.PreToolUse).toHaveLength(1)
  })

  it('writes the per-kind prompt as AGENTS.md, spelled the way Codex invokes a skill', async () => {
    await launchSpec('chat')
    const chat = readFileSync(join(codexHomeDir('sess_codex_chat'), 'AGENTS.md'), 'utf8')
    expect(chat).toContain('$feature')
    expect(chat).not.toContain('/runcastle:')
  })

  it('builds the argv and env — the home IS the configuration', async () => {
    const spec = await launchSpec('chat')

    expect(spec.argv).toEqual(['--dangerously-bypass-hook-trust'])
    expect(spec.env).toEqual({
      CODEX_HOME: codexHomeDir('sess_codex_chat'),
      RUNCASTLE_SESSION_ID: 'sess_codex_chat',
      RUNCASTLE_SERVER_URL: 'http://localhost:4512',
    })
    expect(spec.envScrub).toEqual([])
  })

  it('resumes the conversation the SessionStart hook recorded', async () => {
    const spec = await launchSpec('chat', { resumeSessionId: 'codex-sess-42' })
    expect(spec.argv).toEqual(['resume', 'codex-sess-42', '--dangerously-bypass-hook-trust'])
  })

  it('carries the original rollout store into a resumed session home', async () => {
    const originalId = 'sess_codex_original'
    const rollout = join(codexHomeDir(originalId), 'sessions', '2026', '09', 'rollout.jsonl')
    created.push(originalId)
    mkdirSync(dirname(rollout), { recursive: true })
    writeFileSync(rollout, '{"type":"session_meta","id":"codex-sess-42"}\n', 'utf8')

    const spec = await launchSpec('chat', {
      resumeSessionId: 'codex-sess-42',
      resumeSourceSessionId: originalId,
    })

    expect(spec.env.CODEX_HOME).toBe(codexHomeDir('sess_codex_chat'))
    expect(readFileSync(join(spec.env.CODEX_HOME, 'sessions', '2026', '09', 'rollout.jsonl'), 'utf8')).toBe(
      '{"type":"session_meta","id":"codex-sess-42"}\n',
    )
  })

  it('merges the human’s own MCP servers on `inherit`, and none on `runcastleOnly`', async () => {
    writeFileSync(
      join(userHome, 'config.toml'),
      [
        'model = "gpt-5.6-terra"',
        '',
        '[mcp_servers.linear]',
        'command = "linear-mcp"',
        '',
        '[shell_environment_policy]',
        'inherit = "all"',
      ].join('\n'),
      'utf8',
    )

    await launchSpec('chat')
    const inherited = configToml('sess_codex_chat')
    expect(inherited).toContain('[mcp_servers.linear]')
    expect(inherited).toContain('command = "linear-mcp"')
    // only the server tables come across — not the rest of their configuration
    expect(inherited).not.toContain('[shell_environment_policy]')
    expect(inherited).not.toContain('gpt-5.6-terra')
    expect(inherited).toContain('[mcp_servers.runcastle]')

    await launchSpec('chat', { config: ConfigSchema.parse({ sessionMcp: 'runcastleOnly' }) })
    const isolated = configToml('sess_codex_chat')
    expect(isolated).not.toContain('linear')
    expect(isolated).toContain('[mcp_servers.runcastle]')
  })

  it('never lets the human’s own `runcastle` entry shadow the generated one', () => {
    const merged = mcpServerTables(
      [
        '[mcp_servers.runcastle]',
        'url = "http://stale"',
        '',
        '[mcp_servers.linear]',
        'command = "x"',
      ].join('\n'),
    )
    expect(merged).not.toContain('http://stale')
    expect(merged).toContain('[mcp_servers.linear]')
  })

  it('renders the skill pack into the worktree without adding a tracked file', async () => {
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: worktree })

    const spec = await launchSpec('chat')
    const skill = join(worktree, '.agents', 'skills', 'feature', 'SKILL.md')

    expect(spec.files).toContain(skill)
    // Codex resolves `$feature` from the frontmatter name used by the rendered prompt.
    expect(readFileSync(skill, 'utf8')).toContain('name: feature')

    // the invariant: skills load and the human's diff is untouched — via
    // .git/info/exclude, never their .gitignore, which is their file and their PR
    expect(
      execFileSync('git', ['status', '--porcelain'], { cwd: worktree, encoding: 'utf8' }).trim(),
    ).toBe('')
    expect(readFileSync(join(worktree, '.git', 'info', 'exclude'), 'utf8')).toContain('.agents/')
    expect(existsSync(join(worktree, '.gitignore'))).toBe(false)
  })

  it('renders a skill’s on-demand references beside its SKILL.md', async () => {
    const spec = await launchSpec('project')
    const skillDir = join(worktree, '.agents', 'skills', 'project')

    // `project/SKILL.md` sends a preparing session to `./references/preparation.md`;
    // an instruction whose file was never installed is one Codex cannot follow.
    const preparation = join(skillDir, 'references', 'preparation.md')
    expect(spec.files).toContain(preparation)
    expect(readFileSync(preparation, 'utf8')).toContain('# Preparing the project')
    // the whole on-demand set travels, not just the one a preparing chat reads
    expect(spec.files).toContain(join(skillDir, 'references', 'charter.md'))
    expect(spec.files).toContain(join(skillDir, 'SKILL.md'))
  })

  it('renders nothing into a worktree that is not on disk (the smoke path computes one)', async () => {
    const absent = join(tmpdir(), 'runcastle-codex-absent-wt')
    const spec = await launchSpec('chat', { worktreePath: absent })
    expect(spec.files.some((f) => f.includes('.agents'))).toBe(false)
    expect(existsSync(absent)).toBe(false)
  })

  it('spells every kickoff line the way Codex invokes a skill', () => {
    for (const kind of SessionKind.options) {
      expect(codexRuntime.kickoffLine(kind)).toBe(CODEX_KICKOFF_LINES[kind])
      expect(codexRuntime.kickoffLine(kind)).not.toContain('/runcastle:')
    }
    expect(codexRuntime.kickoffLine('project')).toContain('$project')
  })
})

/**
 * The fail-early precheck (decision 7), which for Codex has a second half the
 * Claude adapter has no equivalent of: a session runs on a COPY of the human's
 * own credentials, so "logged out" is not a session that logs in — it is a
 * synthetic home with no credentials in it at all.
 */
describe('codexRuntime.checkReady', () => {
  let home: string
  let realCodexHome: string | undefined

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'runcastle-codex-ready-'))
    realCodexHome = process.env.CODEX_HOME
    process.env.CODEX_HOME = home
    vi.spyOn(codexRuntime, 'resolveBinary').mockReturnValue(join(home, 'codex'))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    if (realCodexHome === undefined) delete process.env.CODEX_HOME
    else process.env.CODEX_HOME = realCodexHome
    rmSync(home, { recursive: true, force: true })
  })

  it('is ready when the CLI resolves and the human is logged in', () => {
    writeFileSync(join(home, 'auth.json'), '{}', 'utf8')
    expect(codexRuntime.checkReady()).toEqual({ ok: true })
  })

  it('refuses with a doctor hint when the CLI is nowhere this server can see', () => {
    // `resolveTool` returns the bare name when PATH and the recovery dirs both
    // came up empty — exactly the case a spawn would ENOENT on.
    vi.spyOn(codexRuntime, 'resolveBinary').mockReturnValue('codex')
    const ready = codexRuntime.checkReady()

    expect(ready.ok).toBe(false)
    if (ready.ok) return
    expect(ready.reason).toContain('`codex`')
    expect(ready.doctorHint).toContain('runcastle doctor')
  })

  it('refuses, naming the standalone route, when the CLI is a Node script with no Node', () => {
    const script = join(home, 'codex')
    writeFileSync(script, '#!/usr/bin/env node\n', 'utf8')
    writeFileSync(join(home, 'auth.json'), '{}', 'utf8')
    const path = process.env.PATH
    process.env.PATH = home
    try {
      const needsNode = cliNeedsMissingNode(script)
      const ready = codexRuntime.checkReady()
      expect(ready.ok).toBe(!needsNode)
      if (ready.ok) return // a Node in the usual install dirs is on this machine, so it can run
      expect(ready.reason).toContain('Node script')
      expect(ready.doctorHint).toContain('standalone installer')
    } finally {
      process.env.PATH = path
    }
  })

  it('refuses with the login fix when there are no credentials to borrow', () => {
    const ready = codexRuntime.checkReady()

    expect(ready.ok).toBe(false)
    if (ready.ok) return
    expect(ready.reason).toContain(join(home, 'auth.json'))
    expect(ready.doctorHint).toContain('codex login')
  })
})
