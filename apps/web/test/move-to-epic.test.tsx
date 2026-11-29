// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { FeatureActionsMenu } from '../src/components/FeatureActionsMenu'
import { useFeatureRowActions } from '../src/components/feature-row-actions'
import { canMoveToEpic, NO_OPEN_EPIC } from '../src/components/move-to-epic'
import type { FeatureListItem } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { ToastProvider } from '../src/lib/toast'
import { fakeTrpc } from './fake-trpc'
import { listItem } from './fixtures'
import { openMenu } from './floating'

/**
 * "Move to an epic" (docs/features/an-epic-can-take-a-feature-that-has-no-epic
 * decisions 5, 7, 8): on a feature row's "⋯" for a feature with no epic, a
 * second list of the open epics, newest first; a pick moves it at once with
 * feature.moveToEpic. Tier 2: the lists exist only once open.
 */

const chat = (id: string, title: string, over: Partial<ThreadEntry> = {}): ThreadEntry => ({
  id,
  title,
  role: 'project',
  state: 'idle',
  createdAt: 0,
  updatedAt: 0,
  runtime: 'claude-code',
  need: null,
  epicNamed: true,
  ...over,
})

const feature = (id: string, over: Partial<FeatureListItem> = {}): FeatureListItem =>
  ({ ...listItem({ id, slug: `${id}-slug` }), title: id, chatId: null, ...over }) as FeatureListItem

function Row({ f }: { f: FeatureListItem }) {
  const { actionsFor } = useFeatureRowActions({ projectId: 'p1' })
  return <FeatureActionsMenu actions={actionsFor(f)} />
}

function withServer(handlers: Parameters<typeof fakeTrpc>[0]) {
  const server = fakeTrpc(handlers)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <server.Wrapper>
      <ToastProvider>{children}</ToastProvider>
    </server.Wrapper>
  )
  return { server, wrapper }
}

afterEach(cleanup)

describe('Move to an epic', () => {
  it('is offered only to a draft or a feature in progress that has no epic', () => {
    expect(canMoveToEpic({ id: 'a', chatId: null, status: 'draft' })).toBe(true)
    expect(canMoveToEpic({ id: 'a', chatId: null, status: 'active' })).toBe(true)
    expect(canMoveToEpic({ id: 'a', chatId: 'epic', status: 'draft' })).toBe(false)
    expect(canMoveToEpic({ id: 'a', chatId: null, status: 'shipped' })).toBe(false)
    expect(canMoveToEpic({ id: 'a', chatId: null, status: 'archived' })).toBe(false)
  })

  it('lists the open epics newest first and moves the feature to the one picked', async () => {
    const f = feature('f1', { status: 'draft' })
    const { server, wrapper } = withServer({
      'thread.list': () => [
        chat('old', 'Billing', { updatedAt: 1 }),
        chat('new', 'Pre-Launch Polish', { updatedAt: 5 }),
        chat('done', 'Closed One', { updatedAt: 9, closedAt: 9 }),
        chat('routing', 'New chat', { updatedAt: 9, epicNamed: false }),
      ],
      'feature.list': () => [f],
      'feature.moveToEpic': () => ({ featureId: 'f1', chatId: 'new', epicName: 'Pre-Launch Polish' }),
    })
    render(<Row f={f} />, { wrapper })
    openMenu(screen.getByRole('button', { name: 'Feature actions' }))
    const line = () => screen.getByRole('menuitem', { name: 'Move to an epic' })
    await waitFor(() => expect(line().getAttribute('data-disabled')).toBeNull())
    fireEvent.click(line())
    await screen.findByRole('menuitem', { name: 'Pre-Launch Polish' })
    const rows = screen.getAllByRole('menuitem').map((r) => r.textContent)
    expect(rows.indexOf('Pre-Launch Polish')).toBeLessThan(rows.indexOf('Billing'))
    expect(rows).not.toContain('Closed One')
    expect(rows).not.toContain('New chat')

    fireEvent.click(screen.getByRole('menuitem', { name: 'Pre-Launch Polish' }))
    await waitFor(() => expect(server.inputs('feature.moveToEpic')).toEqual([{ featureId: 'f1', chatId: 'new' }]))
    expect(await screen.findByText('Moved to Pre-Launch Polish')).toBeTruthy()
  })

  it('is greyed, saying so, when no epic is open', async () => {
    const f = feature('f1', { status: 'active' })
    const { wrapper } = withServer({ 'thread.list': () => [], 'feature.list': () => [f] })
    render(<Row f={f} />, { wrapper })
    openMenu(screen.getByRole('button', { name: 'Feature actions' }))
    await waitFor(() =>
      expect(screen.getByRole('menuitem', { name: 'Move to an epic' }).getAttribute('title')).toBe(NO_OPEN_EPIC),
    )
    expect(screen.getByRole('menuitem', { name: 'Move to an epic' }).getAttribute('data-disabled')).not.toBeNull()
  })

  it('is not offered on a feature of an epic', () => {
    const f = feature('f1', { status: 'draft', chatId: 'new' })
    const { wrapper } = withServer({ 'thread.list': () => [chat('new', 'Pre-Launch Polish')], 'feature.list': () => [f] })
    render(<Row f={f} />, { wrapper })
    openMenu(screen.getByRole('button', { name: 'Feature actions' }))
    expect(screen.queryByRole('menuitem', { name: 'Move to an epic' })).toBeNull()
  })
})
