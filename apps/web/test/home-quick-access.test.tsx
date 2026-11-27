// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ThreadEntry } from '@runcastle/core'
import { HomeQuickAccess } from '../src/components/project/HomeQuickAccess'
import type { HomeGroup } from '../src/lib/home-groups'
import { listItem, need } from './fixtures'

/** The home's quick access panel (a-home-screen-worth-opening), tier 2. */

afterEach(cleanup)

const feat = (id: string, threadId: string | null, why = 'Which policy?') => ({
  kind: 'feature' as const,
  id,
  feature: { ...listItem({ id }), title: `Feature ${id}`, need: need(why) },
  why,
  threadId,
})
const chatRow = {
  kind: 'chat' as const,
  id: 'ch1',
  chat: { id: 'ch1', title: 'Plan the export', role: 'project', state: 'idle', createdAt: 0, updatedAt: 0, runtime: 'claude-code', need: null } as ThreadEntry,
  why: 'Where the work goes',
}
const noteRow = { kind: 'note' as const, id: 'n1', text: 'Fix the footer', at: Date.now() }

const needs = (total?: number): HomeGroup => ({
  key: 'needs',
  label: 'Waiting on you',
  items: [feat('a', 'th_a'), feat('b', null), chatRow],
  total: total ?? 3,
})
const notes = (): HomeGroup => ({ key: 'notes', label: 'Open notes', items: [noteRow], total: 1 })

function setup(groups: HomeGroup[]) {
  const open = {
    onOpenFeature: vi.fn(),
    onOpenFeatureChat: vi.fn(),
    onOpenChat: vi.fn(),
    onOpenNotes: vi.fn(),
    onTriage: vi.fn(),
    onOpenAll: vi.fn(),
  }
  render(<HomeQuickAccess groups={groups} {...open} />)
  return open
}

describe('HomeQuickAccess', () => {
  it('renders nothing for no groups', () => {
    const { container } = render(
      <HomeQuickAccess groups={[]} onOpenFeature={vi.fn()} onOpenFeatureChat={vi.fn()} onOpenChat={vi.fn()} onOpenNotes={vi.fn()} onTriage={vi.fn()} onOpenAll={vi.fn()} />,
    )
    expect(container.innerHTML).toBe('')
  })

  it('renders a labelled section per group inside the Quick access landmark', () => {
    setup([needs(), notes()])
    const nav = screen.getByRole('navigation', { name: 'Quick access' })
    expect(within(nav).getByRole('region', { name: 'Waiting on you' })).toBeTruthy()
    expect(within(nav).getByRole('region', { name: 'Open notes' })).toBeTruthy()
  })

  it('opens a feature\'s chat when its need names a thread, else the feature', () => {
    const open = setup([needs()])
    fireEvent.click(screen.getByRole('button', { name: /Feature a/ }))
    expect(open.onOpenFeatureChat).toHaveBeenCalledWith('a', 'th_a')
    fireEvent.click(screen.getByRole('button', { name: /Feature b/ }))
    expect(open.onOpenFeature).toHaveBeenCalledWith('b')
    expect(open.onOpenFeature).toHaveBeenCalledTimes(1)
  })

  it('opens a chat row\'s chat and a note row\'s notes', () => {
    const open = setup([needs(), notes()])
    fireEvent.click(screen.getByRole('button', { name: /Plan the export/ }))
    expect(open.onOpenChat).toHaveBeenCalledWith('ch1')
    fireEvent.click(screen.getByRole('button', { name: /Fix the footer/ }))
    expect(open.onOpenNotes).toHaveBeenCalledTimes(1)
  })

  it('offers Triage only in the notes group', () => {
    const open = setup([needs(), notes()])
    const triage = screen.getAllByRole('button', { name: 'Triage' })
    expect(triage).toHaveLength(1)
    expect(within(screen.getByRole('region', { name: 'Open notes' })).getByRole('button', { name: 'Triage' })).toBe(triage[0])
    fireEvent.click(triage[0]!)
    expect(open.onTriage).toHaveBeenCalledTimes(1)
  })

  it('shows View all on the waiting group only when more wait than are shown', () => {
    cleanup()
    setup([needs(3)])
    expect(screen.queryByRole('button', { name: /View all/ })).toBeNull()
    cleanup()
    const open = setup([needs(7), notes()])
    const all = screen.getAllByRole('button', { name: /View all/ })
    expect(all).toHaveLength(1)
    fireEvent.click(all[0]!)
    expect(open.onOpenAll).toHaveBeenCalledWith('needs')
  })
})
