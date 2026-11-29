// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SessionBranchApi } from '../src/lib/use-session-branch'
import { fakeTrpc } from './fake-trpc'

vi.mock('../src/lib/toast', () => ({ useToast: () => ({ push: () => undefined }) }))
vi.mock('../src/lib/live', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/live')>()),
  useLivePoll: () => false,
}))

const { ProjectChat } = await import('../src/components/project/ProjectChat')

const at = 1_700_000_000_000

const landing: SessionBranchApi = {
  value: 'main',
  branches: ['main', 'develop'],
  detected: 'main',
  missing: false,
  pick: () => {},
  picking: false,
}

/** The project's server: one chat with history, and a new empty one. */
function server() {
  return fakeTrpc({
    'thread.view': () => ({ items: [], state: 'idle', plan: [], tasks: [], agents: [], commands: [], process: 'stopped', cursor: -1 }),
    'thread.events': ({ threadId }: { threadId: string }) => ({
      events:
        threadId === 'th_old'
          ? [
              { i: 0, at, type: 'prompt', id: 'p1', text: 'Cut the notes idea into features', source: 'human' },
              { i: 1, at, type: 'agent_text', messageId: 'm1', text: 'Three features: capture, triage, export.' },
            ]
          : [],
    }),
    'thread.send': () => ({ promptId: 'p_new' }),
  })
}

describe('a project chat', () => {
  afterEach(() => {
    cleanup()
    localStorage.clear()
  })

  it('opens at once as its thread, finished or not, with the landing branch under the composer and no End session', async () => {
    const api = server()
    render(<ProjectChat threadId="th_old" onOpenThread={() => {}} landing={landing} />, { wrapper: api.Wrapper })

    const chat = screen.getByRole('region', { name: 'Epic chat' })
    expect(await screen.findByText('Three features: capture, triage, export.')).toBeTruthy()
    expect(chat.textContent).toContain('Lands on main')
    expect(screen.getByLabelText('Message')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /End session|Resume/ })).toBeNull()
  })

  it("names an epic's own branch under the composer, not main (an-epic-has-its-own-branch)", async () => {
    const api = server()
    render(<ProjectChat threadId="th_old" onOpenThread={() => {}} landing={landing} epic={{ branch: 'epic/notes-sync' }} />, { wrapper: api.Wrapper })
    const chat = screen.getByRole('region', { name: 'Epic chat' })
    await screen.findByText('Three features: capture, triage, export.')
    expect(chat.textContent).toContain('Works on epic/notes-sync')
    expect(chat.textContent).not.toContain('Lands on main')
    cleanup()

    render(<ProjectChat threadId="th_old" onOpenThread={() => {}} landing={landing} epic={{}} />, { wrapper: api.Wrapper })
    await screen.findByText('Three features: capture, triage, export.')
    expect(screen.getByRole('region', { name: 'Epic chat' }).textContent).not.toContain('Lands on')
  })

  it('offers the landing branch as a menu only while nothing has been said', async () => {
    const api = server()
    render(<ProjectChat threadId="th_new" onOpenThread={() => {}} landing={landing} />, { wrapper: api.Wrapper })
    expect(await screen.findByRole('button', { name: /Lands on main/ })).toBeTruthy()
    cleanup()

    render(<ProjectChat threadId="th_old" onOpenThread={() => {}} landing={landing} />, { wrapper: api.Wrapper })
    await screen.findByText('Three features: capture, triage, export.')
    expect(screen.queryByRole('button', { name: /Lands on main/ })).toBeNull()
  })

  it("shows an empty chat away from the home as a plain empty chat, without the home's question", async () => {
    const api = server()
    render(<ProjectChat threadId="th_new" onOpenThread={() => {}} landing={landing} />, { wrapper: api.Wrapper })
    expect(await screen.findByText('New chat')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'What are we building?' })).toBeNull()
  })

  it('starts a project’s first chat on its first message, and the question gives way', async () => {
    const api = server()
    function FirstChat() {
      const [threadId, setThreadId] = useState<string | null>(null)
      return (
        <ProjectChat
          threadId={threadId}
          start={async () => 'th_new'}
          startsAs={{ projectId: 'proj_1', kind: 'project' }}
          onStarted={setThreadId}
          onOpenThread={() => {}}
          landing={landing}
        />
      )
    }
    render(<FirstChat />, { wrapper: api.Wrapper })
    expect(await screen.findByRole('heading', { name: 'What are we building?' })).toBeTruthy()
    expect(api.inputs('thread.send')).toEqual([])

    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'A notes inbox for the project' } })
    fireEvent.keyDown(screen.getByLabelText('Message'), { key: 'Enter' })

    expect(await screen.findByText('A notes inbox for the project')).toBeTruthy()
    await waitFor(() => expect(api.inputs('thread.send')).toEqual([{ threadId: 'th_new', text: 'A notes inbox for the project' }]))
    expect(screen.queryByRole('heading', { name: 'What are we building?' })).toBeNull()
  })

  it('sends the first message of a new, empty chat to its own thread', async () => {
    const api = server()
    render(<ProjectChat threadId="th_new" onOpenThread={() => {}} landing={landing} />, { wrapper: api.Wrapper })

    fireEvent.change(screen.getByLabelText('Message'), { target: { value: 'A notes inbox for the project' } })
    fireEvent.keyDown(screen.getByLabelText('Message'), { key: 'Enter' })

    expect(await screen.findByText('A notes inbox for the project')).toBeTruthy()
    await waitFor(() => expect(api.inputs('thread.send')).toEqual([{ threadId: 'th_new', text: 'A notes inbox for the project' }]))
  })
})
