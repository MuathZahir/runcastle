import { describe, expect, it } from 'vitest'
import { CUT_OFF_UPDATE, foldThread, splitThought, threadActivity, type ThreadEvent, type ThreadEventBody, type ThreadItem, writesUpdatesAsThinking } from '../src/thread'

/** A log from bodies, one second apart. */
const log = (...bodies: ThreadEventBody[]): ThreadEvent[] => bodies.map((body, i) => ({ i, at: i * 1000, ...body }) as ThreadEvent)

const on = (label: string): ThreadEventBody => ({ type: 'model', model: label.toLowerCase(), label })
const start: ThreadEventBody[] = [{ type: 'prompt', id: 'p1', text: 'Go', source: 'human' }, { type: 'process', state: 'running' }, { type: 'turn_started' }]
const think = (thoughtId: string, text: string): ThreadEventBody => ({ type: 'thought', thoughtId, text })
const say = (messageId: string, text: string): ThreadEventBody => ({ type: 'agent_text', messageId, text })
const mark = (thoughtId: string, ...updates: string[]): ThreadEventBody => ({ type: 'thought_marked', thoughtId, updates })
const read = (id: string): ThreadEventBody => ({ type: 'tool', call: { id, kind: 'read', title: 'Read a.ts', status: 'completed' } })
const end: ThreadEventBody = { type: 'turn_ended', reason: 'end_turn' }

/** The chat as kinds, each agent message with its words and each run of work with its steps. */
const shown = (items: ThreadItem[]) =>
  items.map((x) => (x.kind === 'agent' ? `agent: ${x.text}` : x.kind === 'work' ? `work: ${x.steps.map((s) => (s.kind === 'thought' ? `thought(${s.text})` : s.kind)).join(', ')}` : x.kind))

describe('writesUpdatesAsThinking', () => {
  it('is true from Opus and Sonnet 5.5 and Fable and Mythos 5, by the label the log keeps', () => {
    for (const label of ['Opus 5.5', 'Opus 5.5 (1M)', 'Sonnet 5.5', 'Opus 6', 'Fable 5', 'Fable 5.2', 'Mythos 5.1']) expect(writesUpdatesAsThinking(label)).toBe(true)
    for (const label of ['Opus 5', 'Opus 4.8', 'Sonnet 5', 'Haiku 5.5', '5.6 Sol', '5', undefined]) expect(writesUpdatesAsThinking(label)).toBe(false)
  })
})

describe('splitThought', () => {
  it('shows a marked update as words, and a thought marked with none stays a thought', () => {
    expect(splitThought('Reading the config next.', ['Reading the config next.'], undefined)).toEqual({ thought: '', said: 'Reading the config next.' })
    expect(splitThought('Let me weigh both.', [], 'Opus 5.5')).toEqual({ thought: 'Let me weigh both.', said: '' })
  })

  it('splits a summary mixed with an update: the reasoning stays folded', () => {
    expect(splitThought('Weighing the two paths.Reading the config next.', ['Reading the config next.'], 'Opus 5.5')).toEqual({
      thought: 'Weighing the two paths.',
      said: 'Reading the config next.',
    })
  })

  it('with no mark, goes by the model', () => {
    expect(splitThought('Checking the tests.', undefined, 'Opus 5.5 (1M)').said).toBe('Checking the tests.')
    expect(splitThought('Checking the tests.', undefined, 'Opus 5').said).toBe('')
    expect(splitThought('Checking the tests.', undefined, '5.6 Sol').said).toBe('')
  })

  it('keeps the cut-off placeholder folded, marked or not', () => {
    expect(splitThought(CUT_OFF_UPDATE, [CUT_OFF_UPDATE], 'Opus 5.5').said).toBe('')
    expect(splitThought(CUT_OFF_UPDATE, undefined, 'Opus 5.5').said).toBe('')
  })
})

describe('foldThread: progress updates are the agent\'s words', () => {
  it('shows a marked update in place, before the call it precedes', () => {
    const v = foldThread(log(on('Opus 5.5'), ...start, think('m1', 'Reading the config first.'), mark('m1', 'Reading the config first.'), read('c1'), say('m2', 'Done.'), end))
    expect(shown(v.items)).toEqual(['user', 'agent: Reading the config first.', 'work: tools', 'agent: Done.'])
  })

  it('shows a question written before a tool call, and joins it with the words after', () => {
    const wait: ThreadEventBody = { type: 'tool', call: { id: 'w', kind: 'other', title: 'mcp__runcastle__wait_for_you', status: 'completed' } }
    const v = foldThread(log(on('Opus 5.5'), ...start, read('c1'), think('m1', 'Ship the dark theme too?'), wait, end))
    expect(shown(v.items)).toEqual(['user', 'work: tools', 'agent: Ship the dark theme too?'])
  })

  it('keeps reasoning folded when the marks say so, whatever the model', () => {
    const v = foldThread(log(on('Opus 5.5'), ...start, think('m1', 'Weighing it.'), mark('m1'), read('c1'), end))
    expect(shown(v.items)).toEqual(['user', 'work: thought(Weighing it.), tools'])
  })

  it('splits a mixed thought, the reasoning folded above the update', () => {
    const v = foldThread(log(on('Opus 5.5'), ...start, think('m1', 'Weighing it. '), think('m1', 'Reading a.ts now.'), mark('m1'), mark('m1', 'Reading a.ts now.'), read('c1'), end))
    expect(shown(v.items)).toEqual(['user', 'work: thought(Weighing it. )', 'agent: Reading a.ts now.', 'work: tools'])
  })

  it('reads an old chat with no marks by the model its turn ran on', () => {
    const turn = [...start, think('m1', 'Reading the config.'), read('c1'), end]
    expect(shown(foldThread(log(on('Opus 5.5 (1M)'), ...turn)).items)).toEqual(['user', 'agent: Reading the config.', 'work: tools'])
    expect(shown(foldThread(log(on('Opus 5'), ...turn)).items)).toEqual(['user', 'work: thought(Reading the config.), tools'])
    expect(shown(foldThread(log(on('5.6 Sol'), ...turn)).items)).toEqual(['user', 'work: thought(Reading the config.), tools'])
  })

  it('moves an update out of the fold when its mark arrives after it', () => {
    const before = foldThread(log(on('Opus 5'), ...start, think('m1', 'Reading the config.')))
    expect(shown(before.items)).toEqual(['user', 'work: thought(Reading the config.)'])
    const after = foldThread(log(on('Opus 5'), ...start, think('m1', 'Reading the config.'), mark('m1', 'Reading the config.')))
    expect(shown(after.items)).toEqual(['user', 'agent: Reading the config.'])
  })
})

describe('threadActivity: a question in a progress update is a question', () => {
  const agents: ThreadEventBody = { type: 'tasks', tasks: [], agents: [{ id: 'a1', title: 'Build mocks', startedAt: 0 }] }

  it('waits on the human when the turn ended on a question written as an update', () => {
    const asked = log(on('Opus 5.5'), ...start, read('c1'), think('m1', 'Want the dark one too?'), end, agents)
    expect(threadActivity(asked, true, 10_000)).toBe('replied')
    const told = log(on('Opus 5.5'), ...start, read('c1'), think('m1', 'Mocks are building.'), end, agents)
    expect(threadActivity(told, true, 10_000)).toBe('background')
  })

  it('reads no question in reasoning', () => {
    const asked = log(on('Opus 5.5'), ...start, say('m0', 'Mocks are building.'), think('m1', 'Should I wait?'), mark('m1'), end, agents)
    expect(threadActivity(asked, true, 10_000)).toBe('background')
  })
})
