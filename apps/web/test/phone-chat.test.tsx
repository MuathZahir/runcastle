// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ThreadEvent } from '@runcastle/core'
import { Composer } from '../src/components/chat/thread/Composer'
import { QuestionDock } from '../src/components/chat/thread/AskDock'
import { fakeTrpc } from './fake-trpc'
import { atWidth } from './phone-width'
import { PhoneChatBar } from '../src/components/phone/PhoneChatBar'
import { featurePhoneStatus } from '../src/components/phone/phone-views'

/**
 * A chat by thumb (runcastle-on-your-phone decision 8): on a phone the
 * keyboard's Enter breaks the line and only Send sends, no keyboard hint shows,
 * and the composer's foot holds what fits 390px.
 */

vi.mock('../src/lib/toast', () => ({ useToast: () => ({ push: () => {} }) }))
vi.mock('../src/lib/live', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/live')>()),
  useLivePoll: () => false,
}))

const { ThreadColumn } = await import('../src/components/chat/ThreadColumn')

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  localStorage.clear()
})

function composer(onSend = vi.fn()) {
  render(<Composer value="Ship it" onChange={() => {}} state="idle" onSend={onSend} suggestion="Merge it" />)
  return onSend
}

describe('the composer', () => {
  it('on a phone, Enter is the keyboard’s own new line and only Send sends', () => {
    atWidth(true)
    const onSend = composer()
    const field = screen.getByLabelText('Message')
    // Not prevented: the textarea breaks the line as it would anywhere.
    expect(fireEvent.keyDown(field, { key: 'Enter' })).toBe(true)
    expect(onSend).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(onSend).toHaveBeenCalledOnce()
  })

  it('at desktop width, Enter still sends', () => {
    atWidth(false)
    const onSend = composer()
    expect(fireEvent.keyDown(screen.getByLabelText('Message'), { key: 'Enter' })).toBe(false)
    expect(onSend).toHaveBeenCalledOnce()
  })

  it('on a phone, shows no keyboard hint and no Tab-taken guess, and asks shortly', () => {
    atWidth(true)
    render(<Composer value="" onChange={() => {}} state="idle" onSend={() => {}} suggestion="Merge it" />)
    expect(document.querySelector('kbd')).toBeNull()
    expect(screen.queryByText('Merge it')).toBeNull()
    expect(screen.getByLabelText('Message').getAttribute('placeholder')).toBe('Message the agent')
  })
})

describe('the ask docks on a phone', () => {
  it('show no keyboard hints, and keep their answers', () => {
    atWidth(true)
    const onAnswer = vi.fn()
    render(<QuestionDock questions={[{ question: 'Which?', header: 'Pick', multiSelect: false, options: [{ label: 'A' }, { label: 'B' }] }]} onAnswer={onAnswer} />)
    expect(document.querySelector('kbd')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: 'B' }))
    expect(onAnswer).toHaveBeenCalledWith({ 'Which?': 'B' })
  })
})

describe('the chat column’s composer on a phone', () => {
  const at = 1_700_000_000_000
  const opened: ThreadEvent[] = [
    { i: 0, at, type: 'model', model: 'claude-opus-5-5', label: 'Opus 5.5' },
    { i: 1, at, type: 'usage', context: { used: 40_000, size: 200_000 } },
    { i: 2, at, type: 'prompt', id: 'p1', text: 'Line the button up', source: 'human' },
    { i: 3, at, type: 'turn_started' },
  ]
  const server = (log: ThreadEvent[]) =>
    fakeTrpc({
      'thread.view': () => ({ items: [], state: 'idle', plan: [], tasks: [], agents: [], commands: [], process: 'running', cursor: -1 }),
      'thread.events': ({ after }: { after?: number }) => ({ events: log.filter((e) => after === undefined || e.i > after) }),
    })

  it('keeps the model controls and the context meter, and drops the line under it, while idle', async () => {
    atWidth(true)
    const ended: ThreadEvent[] = [...opened, { i: 4, at, type: 'turn_ended', reason: 'end_turn' }]
    render(<ThreadColumn threadId="th1" meta="Feature worktree · feature/x" />, { wrapper: server(ended).Wrapper })
    expect(await screen.findByRole('button', { name: /^Model/ })).toBeTruthy()
    // The meter shows on the phone as on the desktop (phone-fixes decision 4).
    expect(screen.getByRole('button', { name: /Context \d+% used/ })).toBeTruthy()
    expect(screen.queryByText('Feature worktree · feature/x')).toBeNull()
  })

  it('shows the compact model chip, the meter, the working clock, Stop and Send while the agent works', async () => {
    atWidth(true)
    render(<ThreadColumn threadId="th1" />, { wrapper: server(opened).Wrapper })
    expect(await screen.findByRole('button', { name: 'Stop' })).toBeTruthy()
    // The model control stays, as its icon alone; the meter stays too.
    expect(screen.getByRole('button', { name: /^Model/ }).textContent).toBe('')
    expect(screen.getByRole('button', { name: /Context \d+% used/ })).toBeTruthy()
    // The clock shows the time alone: "Working" is there for a screen reader only.
    const clock = screen.getByRole('status')
    expect(clock.textContent).toContain('Working')
    expect(clock.querySelector('.sr-only')?.textContent).toContain('Working')
  })
})

describe('the phone bar’s status (a-simpler-feature-top-bar decision 12)', () => {
  it('says the desktop’s short words, never the reason', () => {
    expect(featurePhoneStatus({ kind: 'needsYou', label: 'Needs you', why: 'Which database?' })).toEqual({ words: 'Needs you', tone: 'waiting' })
    expect(featurePhoneStatus({ kind: 'working', label: 'Working' })).toEqual({ words: 'Working', tone: 'working' })
  })

  it('opens what it refers to on a tap, apart from the title’s chat switcher', () => {
    const onOpen = vi.fn()
    render(<PhoneChatBar title="Saved cards" onBack={() => {}} status={featurePhoneStatus({ kind: 'needsYou', label: 'Ready to test' }, onOpen)} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ready to test' }))
    expect(onOpen).toHaveBeenCalledOnce()
  })

  it('is plain text when it has nowhere to go', () => {
    render(<PhoneChatBar title="Saved cards" onBack={() => {}} status={featurePhoneStatus({ kind: 'idle', label: 'Idle' })} />)
    expect(screen.getByText('Idle')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Idle' })).toBeNull()
  })
})
