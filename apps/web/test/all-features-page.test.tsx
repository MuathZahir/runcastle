// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ThreadEntry } from '@runcastle/core'
import type { FeatureListItem } from '../src/lib/api'
import type { FeatureShelf } from '../src/lib/routes'
import { listItem } from './fixtures'
import { openMenu } from './floating'

/**
 * The All features page (epics-hold-their-own-work decisions 2, 5, 7): the
 * shelves the sidebar gave up, as one page with a switch and an epic chip, and
 * the shell's view of it over faked tRPC with each row's "…" menu.
 */

const data = vi.hoisted(() => ({
  features: [] as FeatureListItem[],
  threads: [] as ThreadEntry[],
  archive: vi.fn(),
  unarchive: vi.fn(),
}))

vi.mock('../src/trpc', () => ({
  trpc: {
    useUtils: () => ({ feature: { list: { invalidate: vi.fn() } } }),
    feature: {
      list: { useQuery: () => ({ data: data.features, isPending: false }) },
      archive: { useMutation: () => ({ mutate: data.archive }) },
      moveToEpic: { useMutation: () => ({ isPending: false, mutate: vi.fn() }) },
      unarchive: { useMutation: () => ({ mutate: data.unarchive }) },
      delete: { useMutation: () => ({ isPending: false, mutate: vi.fn() }) },
    },
    thread: { list: { useQuery: () => ({ data: data.threads }) } },
  },
}))

const { AllFeaturesPage } = await import('../src/components/project/AllFeaturesPage')
const { AllFeaturesView } = await import('../src/components/project/AllFeaturesView')
const { ToastProvider } = await import('../src/lib/toast')

const NOW = new Date(2026, 10, 23, 12).getTime()

const chat = (id: string, title: string): ThreadEntry => ({
  id,
  title,
  role: 'project',
  state: 'idle',
  createdAt: NOW,
  updatedAt: NOW,
  runtime: 'claude-code',
  need: null,
})
const feature = (title: string, over: Parameters<typeof listItem>[0] & { chatId?: string } = {}): FeatureListItem => ({
  ...listItem({ id: title, lastActivityAt: NOW - 1000, ...over }),
  ...(over.chatId ? { chatId: over.chatId } : {}),
  title,
})

const chats = [chat('pay', 'Payment System'), chat('dark', 'Dark Mode')]
const features = [
  feature('Idea pay', { status: 'draft', chatId: 'pay' }),
  feature('Idea loose', { status: 'draft' }),
  feature('Receipts', { status: 'shipped', chatId: 'pay' }),
  feature('Themes', { status: 'shipped', chatId: 'dark' }),
  feature('Old', { status: 'archived', chatId: 'pay' }),
  feature('Moving', { working: true, chatId: 'pay' }),
  feature('Queued', { status: 'draft', upNext: true, chatId: 'pay' }),
]

/** The page with the shell's part played by state, as ProjectShell keeps the address. */
function Harness({ start, onOpen = () => {} }: { start: { shelf: FeatureShelf; epicId: string | null }; onOpen?: (id: string) => void }) {
  const [page, setPage] = useState(start)
  return (
    <AllFeaturesPage
      features={features}
      chats={chats}
      shelf={page.shelf}
      onShelf={(shelf) => setPage((p) => ({ ...p, shelf }))}
      epicId={page.epicId}
      onEpic={(epicId) => setPage((p) => ({ ...p, epicId }))}
      onOpen={onOpen}
      now={NOW}
    />
  )
}

const rowTitles = () =>
  screen
    .queryAllByRole('button')
    .map((b) => b.getAttribute('aria-label'))
    .filter((t): t is string => !!t && features.some((f) => f.title === t))

afterEach(() => {
  cleanup()
  data.features = []
  data.threads = []
  vi.clearAllMocks()
})

describe('AllFeaturesPage', () => {
  it('switches shelves, leaving features in motion and up-next drafts out', () => {
    const onOpen = vi.fn()
    render(<Harness start={{ shelf: 'backlog', epicId: null }} onOpen={onOpen} />)
    expect(rowTitles().sort()).toEqual(['Idea loose', 'Idea pay'])
    fireEvent.click(screen.getByRole('radio', { name: /Shipped/ }))
    expect(rowTitles().sort()).toEqual(['Receipts', 'Themes'])
    fireEvent.click(screen.getByRole('radio', { name: /Archived/ }))
    expect(rowTitles()).toEqual(['Old'])
    fireEvent.click(screen.getByRole('button', { name: 'Old' }))
    expect(onOpen).toHaveBeenCalledWith('Old')
  })

  it('narrows to an epic with a chip whose × shows every epic again', () => {
    render(<Harness start={{ shelf: 'shipped', epicId: 'pay' }} />)
    expect(rowTitles()).toEqual(['Receipts'])
    fireEvent.click(screen.getByRole('button', { name: 'Show every epic, not only Payment System' }))
    expect(rowTitles().sort()).toEqual(['Receipts', 'Themes'])
    expect(screen.queryByRole('button', { name: /Show every epic, not only/ })).toBeNull()
  })
})

/** The Backlog's groups, top to bottom, each as its name and its features'. */
const groups = () => screen.getAllByRole('region').map((r) => [r.getAttribute('aria-label'), within(r).queryAllByRole('button').map((b) => b.getAttribute('aria-label')).filter(Boolean)])

describe('the Backlog, under the epics its features came from (a-backlog-you-can-see)', () => {
  const closed = { ...chat('tour', 'Onboarding Tour'), closedAt: NOW }
  /** A routed New chat is no epic: what came from one has none. */
  const asked = { ...chat('asked', 'New chat'), ended: true as const, closedAt: 1 }
  const parked = [
    feature('Old idea', { status: 'draft', chatId: 'pay', lastActivityAt: NOW - 9000 }),
    feature('Quick one', { status: 'draft', startedInThreadId: 'pay', lastActivityAt: NOW - 3000 }),
    feature('Tour again', { status: 'draft', chatId: 'tour', lastActivityAt: NOW - 1000 }),
    feature('Loose', { status: 'draft', lastActivityAt: NOW }),
    feature('Asked for', { status: 'draft', startedInThreadId: 'asked', lastActivityAt: NOW - 50 }),
  ]
  const page = (over: Partial<Parameters<typeof AllFeaturesPage>[0]> = {}) =>
    render(
      <AllFeaturesPage
        features={parked}
        chats={[...chats, closed, asked]}
        shelf="backlog"
        onShelf={() => {}}
        epicId={null}
        onEpic={() => {}}
        onOpen={() => {}}
        now={NOW}
        {...over}
      />,
    )

  it('puts the epic last touched first and "No epic" last, whatever is newest, and marks a completed one', () => {
    page()
    expect(groups()).toEqual([
      ['Onboarding Tour', ['Tour again']],
      ['Payment System', ['Quick one', 'Old idea']],
      ['No epic', ['Loose', 'Asked for']],
    ])
    expect(within(screen.getByRole('region', { name: 'Onboarding Tour' })).getByText('Completed')).toBeTruthy()
    expect(screen.getAllByText('Completed')).toHaveLength(1)
  })

  it('opens an epic’s chat from its name', () => {
    const onOpenEpic = vi.fn()
    page({ onOpenEpic })
    fireEvent.click(screen.getByTitle('Open Payment System'))
    expect(onOpenEpic).toHaveBeenCalledWith('pay')
  })

  it('finds features by their epic’s name as well as their own', () => {
    page()
    const filter = screen.getByRole('textbox')
    fireEvent.change(filter, { target: { value: 'payment' } })
    expect(groups()).toEqual([['Payment System', ['Quick one', 'Old idea']]])
    fireEvent.change(filter, { target: { value: 'loose' } })
    expect(groups()).toEqual([['No epic', ['Loose']]])
  })

  it('narrowed to an epic, holds the ones that only came from it too', () => {
    page({ epicId: 'pay' })
    expect(groups().flatMap(([, rows]) => rows)).toEqual(['Quick one', 'Old idea'])
  })
})

describe('AllFeaturesView', () => {
  it('feeds the page from the feature and chat lists, moves the address, and gives each row its menu', () => {
    data.features = features
    data.threads = chats
    const onChange = vi.fn()
    const onOpenEpic = vi.fn()
    render(
      <ToastProvider>
        <AllFeaturesView projectId="proj_a" shelf="archived" epicId={null} onChange={onChange} onOpen={() => {}} onOpenEpic={onOpenEpic} />
      </ToastProvider>,
    )
    expect(rowTitles()).toEqual(['Old'])
    openMenu(screen.getByRole('button', { name: 'Feature actions' }))
    const items = screen.getAllByRole('menuitem').map((i) => i.textContent)
    expect(items).toEqual(['Copy link', 'Unarchive', 'Delete…'])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Unarchive' }))
    expect(data.unarchive).toHaveBeenCalledWith({ featureId: 'Old' })
    fireEvent.click(screen.getByRole('radio', { name: /Backlog/ }))
    expect(onChange).toHaveBeenCalledWith({ shelf: 'backlog', epicId: null })
    expect(within(document.body).queryByText('Moving')).toBeNull()
  })
})
