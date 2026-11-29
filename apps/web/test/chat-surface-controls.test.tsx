// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ThreadModels } from '@runcastle/core'
import { fakeTrpc } from './fake-trpc'

/**
 * Every chat surface carries the same model controls (chat-as-web-components
 * decision 13): the project chat shows the effort and fast mode a feature chat
 * shows, before its first message as after it, and its first message runs on
 * what it shows.
 */

vi.mock('../src/lib/toast', () => ({ useToast: () => ({ push: () => undefined }) }))
vi.mock('../src/lib/live', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/live')>()),
  useLivePoll: () => false,
}))

const { ProjectChat } = await import('../src/components/project/ProjectChat')

/** The catalog as the server answers it: Opus as a session said, Sonnet with its runtime's levels. */
const MODELS: ThreadModels = {
  runtime: 'claude-code',
  models: [
    { id: 'opus', label: 'Opus 5', efforts: ['low', 'medium', 'high', 'max'], defaultEffort: 'high', fast: true },
    { id: 'sonnet', label: 'Sonnet 5', efforts: ['low', 'medium', 'high', 'max'] },
  ],
  current: 'opus',
}

function server() {
  return fakeTrpc({
    'project.list': () => [{ id: 'proj_1', name: 'Demo' }],
    'thread.list': () => [],
    'thread.models': () => MODELS,
    'thread.view': () => ({ items: [], state: 'idle', plan: [], tasks: [], agents: [], commands: [], process: 'stopped', cursor: -1 }),
    'thread.events': () => ({ events: [] }),
    'thread.send': () => ({ promptId: 'p1' }),
  })
}

async function expectControls(): Promise<void> {
  const trigger = await screen.findByRole('button', { name: /^Model/ })
  expect(trigger.textContent).toBe('Opus 5High')
  fireEvent.click(trigger)
  expect(screen.getByRole('radiogroup', { name: 'Effort' })).toBeTruthy()
  expect(screen.getByRole('radio', { name: 'High' }).getAttribute('aria-checked')).toBe('true')
  expect(screen.getByRole('switch', { name: 'Fast mode' })).toBeTruthy()
}

function send(text: string): void {
  fireEvent.change(screen.getByLabelText('Message'), { target: { value: text } })
  fireEvent.keyDown(screen.getByLabelText('Message'), { key: 'Enter' })
}

afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe('the model controls on every chat surface', () => {
  it('the project chat shows effort and fast mode, and its first message carries what the human picked', async () => {
    const api = server()
    const landing = { value: 'main', branches: ['main'], detected: 'main', missing: false, pick: () => undefined, picking: false }
    render(<ProjectChat threadId="th_project" onOpenThread={() => undefined} landing={landing} />, { wrapper: api.Wrapper })
    await expectControls()
    fireEvent.click(screen.getByRole('switch', { name: 'Fast mode' }))
    send('Plan the audit')
    await waitFor(() => expect(api.inputs('thread.send')).toEqual([{ threadId: 'th_project', text: 'Plan the audit', fast: true }]))
  })
})
