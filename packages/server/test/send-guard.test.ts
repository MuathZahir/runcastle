import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { evaluateSendGuard, sendGuardResponse } from '../src/launcher/hook-client'
import { resolveBun } from './helpers/bun'

/**
 * a-runcastle-agent-never-messages-another-project-s-session: Claude Code's
 * `SendMessage` reaches any Claude session on the machine, and a lead of another
 * project used it to message runcastle's orchestrator. The hook client lets it
 * reach only the conversation's own subagents, found where Claude Code keeps
 * them: `<transcript without .jsonl>/subagents/agent-<id>.meta.json`.
 */
describe('the send guard', () => {
  let dir: string
  let transcript: string
  const own = 'a83c41b5dad470888'

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'send-guard-'))
    transcript = join(dir, 'd5529301-ec03-459b-ba46-fc88cb1023c8.jsonl')
    writeFileSync(transcript, '')
    const subagents = join(dir, 'd5529301-ec03-459b-ba46-fc88cb1023c8', 'subagents')
    mkdirSync(subagents, { recursive: true })
    writeFileSync(join(subagents, `agent-${own}.meta.json`), '{"agentType":"Explore"}')
    writeFileSync(join(subagents, `agent-${own}.jsonl`), '')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const send = (to: unknown, transcriptPath: unknown = transcript): unknown => ({
    hook_event_name: 'PreToolUse',
    tool_name: 'SendMessage',
    transcript_path: transcriptPath,
    tool_input: { to, message: 'hello' },
  })

  it('lets a session continue its own subagent', () => {
    expect(evaluateSendGuard(send(own))).toBeNull()
    expect(sendGuardResponse(send(own))).toBe('{}')
  })

  it('refuses every other address, naming the road to take instead', () => {
    for (const to of [
      'project-07',
      '[ab7313]',
      'uds:/tmp/cc-socks/3378184.sock',
      'a2be06774f2ca5e7a',
      `../${own}`,
      `${own}/../x`,
      '',
      { agentId: own },
    ]) {
      const reason = evaluateSendGuard(send(to))
      expect(reason, String(to)).toContain('`hand_back`')
    }
  })

  it('fails closed with no transcript to look beside', () => {
    expect(evaluateSendGuard(send(own, null))).not.toBeNull()
    expect(evaluateSendGuard(send(own, join(dir, 'elsewhere.jsonl')))).not.toBeNull()
    expect(evaluateSendGuard({ raw: 'not json' })).not.toBeNull()
  })

  it('answers a refusal in the PreToolUse deny shape', () => {
    expect(JSON.parse(sendGuardResponse(send('project-07')))).toMatchObject({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny' },
    })
  })

  it('decides in the hook script itself, with no server to ask', () => {
    const bun = resolveBun()
    if (!bun) return
    const script = fileURLToPath(new URL('../src/launcher/hook-client.ts', import.meta.url))
    const run = (payload: unknown): string =>
      spawnSync(bun, ['--no-env-file', 'run', script, 'send-guard'], {
        input: JSON.stringify(payload),
        // A port nothing listens on: the guard must not need the server.
        env: { ...process.env, RUNCASTLE_SERVER_URL: 'http://127.0.0.1:9' },
        encoding: 'utf8',
      }).stdout
    expect(run(send(own))).toBe('{}')
    expect(JSON.parse(run(send('project-07'))).hookSpecificOutput.permissionDecision).toBe('deny')
  })
})
