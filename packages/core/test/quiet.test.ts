import { describe, expect, it } from 'vitest'
import {
  lastTurnAnsweredHuman,
  lastTurnError,
  projectQuiet,
  quietAlertDue,
  quietAlertLine,
  quietReasonWords,
  resumeTime,
  shownWorkerStatus,
  usageLimitWords,
  type QuietFeature,
  type QuietSnapshot,
  type ThreadEvent,
} from '../src'

/** Runcastle says when nothing is running: the rule, snapshot in, line out. */

const f = (over: Partial<QuietFeature> = {}): QuietFeature => ({
  title: 'Search',
  running: false,
  yourMove: false,
  reason: { kind: 'unknown' },
  ...over,
})
const snap = (features: QuietFeature[], over: Partial<QuietSnapshot> = {}): QuietSnapshot => ({
  features,
  otherRunning: false,
  needsYou: false,
  ...over,
})
const at = () => '14:05'

describe('the quiet rule', () => {
  it.each<[string, QuietSnapshot, boolean]>([
    ['a stopped feature, nothing else', snap([f()]), true],
    ['no started features', snap([]), false],
    ['a feature running', snap([f(), f({ running: true })]), false],
    ['an orchestrator chat or a drive running', snap([f()], { otherRunning: true }), false],
    ['anything in Needs you', snap([f()], { needsYou: true }), false],
    ['only features that are the human’s move', snap([f({ yourMove: true })]), false],
    ['a stopped feature beside one that is the human’s move', snap([f({ yourMove: true }), f()]), true],
  ])('%s → due %s', (_, s, due) => {
    expect(quietAlertDue(s)).toBe(due)
    expect(quietAlertLine(s, at) !== null).toBe(due)
  })

  it('reads a project with only the human’s move as quiet, though it raises nothing', () => {
    expect(projectQuiet(snap([f({ yourMove: true })]))).toBe(true)
  })

  it('says why, feature by feature', () => {
    const line = quietAlertLine(
      snap([
        f({ title: 'Search', reason: { kind: 'limit', until: 0 } }),
        f({ title: ' Header ', reason: { kind: 'worker' } }),
        f({ title: 'Mine', yourMove: true }),
      ]),
      at,
    )
    expect(line).toBe(
      'Nothing is running: 2 features stopped. Search: waiting for the usage limit, resumes 14:05. Header: a worker stopped mid-assignment.',
    )
    expect(quietAlertLine(snap([f()]), at)).toBe('Nothing is running: 1 feature stopped. Search: stopped after its last turn.')
  })

  it.each<[Parameters<typeof quietReasonWords>[0], string]>([
    [{ kind: 'limit', until: 0 }, 'waiting for the usage limit, resumes 14:05'],
    [
      { kind: 'account', login: true, runtime: 'claude-code', error: 'Failed to authenticate' },
      'the login failed; sign in again with "claude auth login", then write in its chat',
    ],
    [
      { kind: 'account', login: true, runtime: 'codex', error: 'not logged in' },
      'the login failed; sign in again with "codex login", then write in its chat',
    ],
    [
      { kind: 'account', login: false, runtime: 'claude-code', error: 'Your credit balance is too low.\nmore' },
      'stopped on an account error: Your credit balance is too low',
    ],
    [{ kind: 'worker' }, 'a worker stopped mid-assignment'],
    [{ kind: 'worker', stalled: true }, 'a worker stalled'],
    [{ kind: 'merge' }, 'ready and waiting on a merge'],
    [{ kind: 'unknown' }, 'stopped after its last turn'],
  ])('words %o as "%s"', (reason, words) => {
    expect(quietReasonWords(reason, at)).toBe(words)
  })
})

describe('the usage-limit status words', () => {
  const now = new Date(2026, 10, 29, 9, 30).getTime()
  const on = (day: number, h: number, m: number) => new Date(2026, 10, day, h, m).getTime()

  it('says the short form, or the long form with today’s clock time', () => {
    expect(usageLimitWords(on(29, 14, 5), 'short', now)).toBe('Waiting for the usage limit')
    expect(usageLimitWords(on(29, 14, 5), 'long', now)).toBe('Waiting for the usage limit · resumes 14:05')
  })

  it('names the day when the wake is on another one', () => {
    expect(usageLimitWords(on(30, 8, 0), 'long', now)).toBe('Waiting for the usage limit · resumes tomorrow 08:00')
    expect(resumeTime(on(29 + 3, 8, 0), now)).toBe('Wed 08:00')
    expect(resumeTime(on(29 + 10, 8, 0), now)).toBe('9 Dec 08:00')
  })

  it('says only the short form once the wake has passed, or with no wake known', () => {
    expect(usageLimitWords(on(29, 9, 0), 'long', now)).toBe('Waiting for the usage limit')
    expect(usageLimitWords(now, 'long', now)).toBe('Waiting for the usage limit')
    expect(usageLimitWords(null, 'long', now)).toBe('Waiting for the usage limit')
  })
})

describe('a worker the usage limit holds', () => {
  const until = 1
  it.each<[Parameters<typeof shownWorkerStatus>[0], string]>([
    [{ status: 'working', limitUntil: until }, 'usage-limit'],
    [{ status: 'working', limitUntil: until, turnRunning: true }, 'working'],
    [{ status: 'working', limitUntil: until, need: { why: 'ask' } }, 'needs-you'],
    [{ status: 'failed', limitUntil: until }, 'failed'],
    [{ status: 'stalled', limitUntil: until }, 'stalled'],
    [{ status: 'working', limitUntil: null }, 'idle'],
  ])('%o shows %s', (w, shown) => {
    expect(shownWorkerStatus(w)).toBe(shown)
  })
})

describe('the error the last turn ended on', () => {
  const ev = (bodies: Record<string, unknown>[]) => bodies.map((b, i) => ({ ...b, i, at: i })) as unknown as ThreadEvent[]
  it('is the newest turn’s error, and nothing once a later turn ended well', () => {
    const failed = [{ type: 'prompt', id: 'p1', text: 'go', source: 'runcastle' }, { type: 'turn_started' }, { type: 'turn_ended', reason: 'error', error: 'Failed to authenticate' }]
    expect(lastTurnError(ev(failed))).toBe('Failed to authenticate')
    expect(lastTurnError(ev([...failed, { type: 'prompt', id: 'p2', text: 'go', source: 'human' }, { type: 'turn_started' }, { type: 'turn_ended', reason: 'end_turn' }]))).toBeUndefined()
    expect(lastTurnError(ev([]))).toBeUndefined()
  })
})

describe('whether the last turn answered the human', () => {
  let i = 0
  const ev = (body: Record<string, unknown>) => ({ i: i++, at: i, ...body }) as unknown as ThreadEvent
  const prompt = (source: 'human' | 'runcastle', more: Record<string, unknown> = {}) =>
    ev({ type: 'prompt', id: `p${i}`, text: 'x', source, ...more })
  const turn = () => [ev({ type: 'turn_started' }), ev({ type: 'turn_ended', reason: 'end_turn' })]

  it.each<[string, ThreadEvent[], boolean]>([
    ['no prompt yet', [], false],
    ['the human wrote last', [prompt('human'), ...turn()], true],
    ['runcastle sent the last prompt (a handback, a wake)', [prompt('human'), ...turn(), prompt('runcastle'), ...turn()], false],
    ['a held line rode no turn', [prompt('human'), ...turn(), prompt('runcastle', { held: true })], true],
    ['a hidden command answers nobody', [prompt('human'), ...turn(), prompt('human', { hidden: true }), ...turn()], true],
    [
      'a turn the agent started by itself carries on the human’s',
      [prompt('human'), ...turn(), ev({ type: 'turn_started', source: 'agent' }), ev({ type: 'turn_ended', reason: 'end_turn' })],
      true,
    ],
  ])('%s → %s', (_, events, answered) => {
    expect(lastTurnAnsweredHuman(events)).toBe(answered)
  })
})
