// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DependencyRef } from '@runcastle/core'
import type { FeatureListItem } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { listItem } from './fixtures'

/**
 * An epic page's Features panel rendered
 * (docs/features/an-epic-s-page-lists-its-features decisions 7–9, 12): what is
 * open at first, what a click unfolds, the find field, and where rows lead.
 */

vi.mock('../src/lib/prefetch-feature', () => ({ usePrefetchProps: () => () => ({}) }))

let epic = 0
const { EpicFeatures } = await import('../src/components/project/EpicFeatures')

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const onOpen = vi.fn()
const onOpenArchived = vi.fn()

const own = (title: string, over: Partial<FeatureListItem> = {}): FeatureListItem =>
  ({ ...listItem({ id: title, slug: title.toLowerCase().replace(/ /g, '-'), ...over }), title, chatId: 'epic_1' }) as FeatureListItem
const shipped = (n: number) =>
  Array.from({ length: n }, (_, i) => own(`Shipped ${i + 1}`, { status: 'shipped', lastActivityAt: Date.now() - (i + 1) * 60_000 }))
const blocker = { id: 'd', slug: 'sync', title: 'Sync', status: 'active', satisfied: false, upNext: false } as unknown as DependencyRef

const at = (features: FeatureListItem[], epicId: string) =>
  render(
    <EpicFeatures epicId={epicId} color="teal" projectId="proj_1" features={features.map((f) => ({ ...f, chatId: epicId }))} chats={[]} onOpen={onOpen} onOpenArchived={onOpenArchived} />,
  )
/** An epic nobody has opened yet: how its shelves are left is kept between mounts. */
const mount = (features: FeatureListItem[]) => at(features, `epic_${++epic}`)
const region = (name: string) => screen.getByRole('region', { name })
const links = (name: string) => within(region(name)).queryAllByRole('link').map((a) => a.textContent)
const fold = (name: string) => within(region(name)).getByRole('button', { name: new RegExp(`^${name}`) })

describe('the Features panel', () => {
  it('shows what is in progress, with Parked and Shipped one line each until opened', () => {
    mount([own('Sync engine', { working: true }), own('Share a note', { status: 'draft' }), ...shipped(2)])
    expect(links('In progress')).toEqual(['Sync engine'])
    expect(links('Parked')).toEqual([])
    expect(links('Shipped')).toEqual([])
    expect(fold('Parked').textContent).toBe('Parked1')
    expect(fold('Shipped').getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(fold('Shipped'))
    expect(links('Shipped')).toEqual(['Shipped 1', 'Shipped 2'])
    fireEvent.click(fold('Shipped'))
    expect(links('Shipped')).toEqual([])
  })

  it('lists a follow-up that only came from the epic, outside how far the epic is', () => {
    const followUp = { ...own('Faster sync', { status: 'draft' }), chatId: null, startedInThreadId: 'epic_from' } as FeatureListItem
    const chats = [{ id: 'epic_from', role: 'project', title: 'Notes Sync', humanNamed: true }] as unknown as ThreadEntry[]
    const panel = (features: FeatureListItem[]) =>
      render(<EpicFeatures epicId="epic_from" color="teal" projectId="proj_1" features={features} chats={chats} onOpen={onOpen} onOpenArchived={onOpenArchived} />)
    panel([...[own('Share a note', { status: 'draft' }), ...shipped(2)].map((f) => ({ ...f, chatId: 'epic_from' })), followUp])
    expect(fold('Parked').textContent).toBe('Parked2')
    expect(links('Parked')).toContain('Faster sync')
    expect(screen.getByText('of 3 shipped')).toBeTruthy()
    cleanup()
    // Nothing belongs to the epic yet: the follow-up alone, with no "0 shipped".
    panel([followUp])
    expect(links('Parked')).toEqual(['Faster sync'])
    expect(screen.queryByText(/shipped/)).toBeNull()
  })

  it('opens the first group that has features when nothing is in progress', () => {
    mount([own('Share a note', { status: 'draft' }), ...shipped(1)])
    expect(screen.queryByRole('region', { name: 'In progress' })).toBeNull()
    expect(links('Parked')).toEqual(['Share a note'])
    expect(links('Shipped')).toEqual([])
    cleanup()
    mount(shipped(1))
    expect(links('Shipped')).toEqual(['Shipped 1'])
  })

  it('shows five shipped, ten more at a time, and goes back', () => {
    mount(shipped(17))
    expect(links('Shipped')).toHaveLength(5)
    expect(screen.queryByRole('button', { name: 'Show less' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show 10 more' }))
    expect(links('Shipped')).toHaveLength(15)
    fireEvent.click(screen.getByRole('button', { name: 'Show 2 more' }))
    expect(links('Shipped')).toHaveLength(17)
    expect(screen.queryByRole('button', { name: /^Show \d+ more$/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Show less' }))
    expect(links('Shipped')).toHaveLength(5)
  })

  it('keeps its shelves as they were left, after a find and after a visit to a feature', () => {
    const rows = [own('Sync engine'), ...shipped(17)]
    at(rows, 'epic_kept')
    fireEvent.click(fold('Shipped'))
    fireEvent.click(screen.getByRole('button', { name: 'Show 10 more' }))
    const find = screen.getByRole('textbox', { name: 'Find a feature' })
    fireEvent.change(find, { target: { value: 'sync' } })
    fireEvent.keyDown(find, { key: 'Escape' })
    expect(links('Shipped')).toHaveLength(15)
    cleanup()
    at(rows, 'epic_kept')
    expect(links('Shipped')).toHaveLength(15)
    cleanup()
    at(rows, 'epic_other')
    expect(links('Shipped')).toEqual([])
  })

  it('says how far the epic is', () => {
    const { container } = mount([own('Sync engine'), ...shipped(2)])
    expect(container.textContent).toContain('2of 3 shipped')
    cleanup()
    expect(mount(shipped(2)).container.textContent).toContain('2shipped')
  })

  it('marks each row with its state', () => {
    mount([
      own('Idle one'),
      own('Queued one', { status: 'draft', upNext: true, dependsOn: [blocker] }),
      own('Blocked one', { status: 'draft', dependsOn: [blocker] }),
      ...shipped(1),
    ])
    fireEvent.click(fold('Parked'))
    fireEvent.click(fold('Shipped'))
    const markOf = (title: string) => within(screen.getByText(title).closest('a')!).getByRole('img').getAttribute('aria-label')
    expect(markOf('Idle one')).toBe('Idle')
    expect(markOf('Queued one')).toBe('Up next')
    expect(markOf('Blocked one')).toBe('Blocked')
    expect(markOf('Shipped 1')).toBe('Shipped')
  })

  it('links each row to its feature', () => {
    mount([own('Sync engine')])
    const link = screen.getByRole('link', { name: /Sync engine/ })
    expect(link.getAttribute('href')).toBe('/p/proj_1/f/sync-engine')
    fireEvent.click(link)
    expect(onOpen).toHaveBeenCalledWith('Sync engine')
  })

  it('has a find field from eight features, looking through the folded groups too', () => {
    mount([own('Sync engine'), ...shipped(6)])
    expect(screen.queryByRole('textbox', { name: 'Find a feature' })).toBeNull()
    cleanup()
    mount([own('Sync engine'), own('Share a note', { status: 'draft' }), ...shipped(6)])
    const find = screen.getByRole('textbox', { name: 'Find a feature' })
    fireEvent.change(find, { target: { value: 'sh' } })
    expect(links('Matches')).toHaveLength(7)
    expect(screen.queryByRole('region', { name: 'Parked' })).toBeNull()
    fireEvent.change(find, { target: { value: 'nothing like it' } })
    expect(screen.getByText('No matches')).toBeTruthy()
    fireEvent.keyDown(find, { key: 'Escape' })
    expect(links('In progress')).toEqual(['Sync engine'])
  })

  it('keeps archived ones behind a link, never in the list', () => {
    mount([own('Sync engine'), own('Regex search', { status: 'archived' })])
    expect(screen.queryByText('Regex search')).toBeNull()
    fireEvent.click(screen.getByRole('link', { name: '1 archived' }))
    expect(onOpenArchived).toHaveBeenCalledOnce()
  })

  it('says so when the epic has no features yet', () => {
    mount([])
    expect(screen.getByText('No features yet')).toBeTruthy()
  })
})
