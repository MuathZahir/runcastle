/**
 * Standalone hook client (SPEC §5.5). Runs INSIDE a Claude Code session, invoked
 * by the settings.json hooks as `bun --no-env-file "--config=<empty bunfig>" run "<abs path>" <route-event>`.
 *
 * It reads the hook JSON from stdin, POSTs `{ event, sessionId, payload }` to
 * `RUNCASTLE_SERVER_URL/api/hooks/<event>`, and prints the server's response body
 * VERBATIM to stdout (the server returns the final hook JSON that Claude Code
 * consumes as context). Zero dependencies (plain `fetch`), 3s timeout (5s and
 * retried for `session-start`, see {@link postHook}). On ANY
 * error it prints `{}` and exits 0 — a hook must never break the user's session.
 *
 * One event never reaches the server: {@link SEND_GUARD_EVENT}, the guard on
 * Claude Code's `SendMessage`, decided here ({@link evaluateSendGuard}) so it
 * holds when the server is down. This file is vendored alone into a published
 * install, so the guard uses nothing but node built-ins.
 */

import { existsSync } from 'node:fs'
import { join } from 'node:path'

const FETCH_TIMEOUT_MS = 3000
const STDIN_TIMEOUT_MS = 2500
/**
 * `session-start` is retried ({@link postHook}): 3 attempts of 5s with a 0.5s
 * pause stay inside the 20s its settings give it (`renderSettings`).
 */
const SESSION_START_ATTEMPTS = 3
const SESSION_START_FETCH_TIMEOUT_MS = 5000
const SESSION_START_RETRY_MS = 500

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  return await new Promise<string>((resolvePromise) => {
    let settled = false
    const finish = (): void => {
      if (settled) return
      settled = true
      resolvePromise(Buffer.concat(chunks).toString('utf8'))
    }
    const stdin = process.stdin
    stdin.on('data', (c: Buffer | string) => {
      chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c))
    })
    stdin.on('end', finish)
    stdin.on('error', finish)
    // Safety net: never hang if stdin is a TTY that never closes.
    const t = setTimeout(finish, STDIN_TIMEOUT_MS)
    if (typeof t.unref === 'function') t.unref()
  })
}

/** The route event the `SendMessage` hook is registered with (`renderSettings`). */
export const SEND_GUARD_EVENT = 'send-guard'

/** An agent id, as Claude Code names a subagent: nothing that could walk a path. */
const AGENT_ID = /^[A-Za-z0-9_-]{1,128}$/

/**
 * Should this `SendMessage` call be refused? `SendMessage` both continues the
 * session's own subagents and messages any other Claude session on the
 * machine, another project's included (a-runcastle-agent-never-messages-
 * another-project-s-session). A send is allowed only when its address is one
 * of this conversation's own subagents: Claude Code keeps each one's
 * `agent-<id>.meta.json` in `<transcript without .jsonl>/subagents/`. It fails
 * CLOSED, unlike the other hooks: with no transcript path, an address that is
 * not a bare id, no such file, or a crash here, the message never leaves. A
 * hook that runs past its timeout is the one gap (Claude Code then lets the
 * tool through), so `renderSettings` gives this one 20s, not 5. The cost of a miss
 * is a subagent the agent spawns again instead of continuing.
 *
 * Returns the deny reason, or `null` to allow.
 */
export function evaluateSendGuard(
  payload: unknown,
  exists: (path: string) => boolean = existsSync,
): string | null {
  const p = (payload ?? {}) as Record<string, unknown>
  const input = (p.tool_input ?? {}) as Record<string, unknown>
  const to = typeof input.to === 'string' ? input.to.trim() : ''
  const transcript = typeof p.transcript_path === 'string' ? p.transcript_path : ''
  if (to && AGENT_ID.test(to) && transcript.endsWith('.jsonl')) {
    const subagents = join(transcript.slice(0, -'.jsonl'.length), 'subagents')
    if (exists(join(subagents, `agent-${to}.meta.json`))) return null
  }
  return (
    'Runcastle sessions message only their own subagents, by the agent id the Agent tool returned. ' +
    "Other Claude sessions on this machine may belong to another project, so messaging them is off. " +
    "A lead reaches its epic with runcastle's `hand_back`, a worker its lead the same way; " +
    'anything else goes to the human in your reply.'
  )
}

/** The verified `PreToolUse` deny shape, as the server's guards answer it. */
export function sendGuardResponse(payload: unknown, exists?: (path: string) => boolean): string {
  const reason = evaluateSendGuard(payload, exists)
  if (reason === null) return '{}'
  return JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PreToolUse',
      permissionDecision: 'deny',
      permissionDecisionReason: reason,
    },
  })
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const event = argv[0] ?? ''
  const serverUrl = process.env.RUNCASTLE_SERVER_URL ?? 'http://localhost:4512'
  const sessionId = process.env.RUNCASTLE_SESSION_ID

  const raw = await readStdin()
  let payload: unknown
  try {
    payload = raw.trim().length > 0 ? JSON.parse(raw) : {}
  } catch {
    payload = { raw }
  }

  if (event === SEND_GUARD_EVENT) {
    process.stdout.write(sendGuardResponse(payload))
    return
  }

  const text = await postHook(serverUrl, event, { event, sessionId, payload })
  process.stdout.write(text.trim().length > 0 ? text : '{}')
}

export interface PostHookDeps {
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
}

/**
 * POST one hook to the server and return its response body. `session-start` is
 * the one that records the conversation id every later resume needs, and its
 * handler is idempotent (it already fires once per source), so a failed or
 * timed-out attempt is retried: one slow server moment must not leave a session
 * unrecorded. Every other hook gets one attempt — it blocks a turn or a tool.
 */
export async function postHook(
  serverUrl: string,
  event: string,
  body: unknown,
  deps: PostHookDeps = {},
): Promise<string> {
  const doFetch = deps.fetch ?? fetch
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const startHook = event === 'session-start'
  const attempts = startHook ? SESSION_START_ATTEMPTS : 1
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await doFetch(`${serverUrl}/api/hooks/${event}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(startHook ? SESSION_START_FETCH_TIMEOUT_MS : FETCH_TIMEOUT_MS),
      })
      return await res.text()
    } catch (err) {
      if (attempt >= attempts) throw err
      await sleep(SESSION_START_RETRY_MS)
    }
  }
}

if (import.meta.main) {
  main().catch((err) => {
    // The send guard fails closed: a crash in it must not let a message out.
    if (process.argv[2] === SEND_GUARD_EVENT) {
      console.error(err)
      console.log(sendGuardResponse({}))
      process.exit(0)
    }
    // Never break the user's session: log, print `{}`, exit 0 (SPEC §5.5).
    console.error(err)
    console.log('{}')
    process.exit(0)
  })
}
