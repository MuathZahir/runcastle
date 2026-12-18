// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CatchUpMerge } from '@runcastle/core'
import { CatchUp } from '../src/components/project/CatchUp'
import { TooltipProvider } from '../src/ui/tooltip'

/** The home's catch-up after time away (a-catch-up-after-time-away), tier 2. */

afterEach(cleanup)

const NOW = 10 * 60 * 60_000
const SHA = 'abcdef1234567890abcdef1234567890abcdef12'

function merge(n: number, more: Partial<CatchUpMerge> = {}): CatchUpMerge {
  return {
    eventId: n,
    featureId: `feat_${n}`,
    slug: `f-${n}`,
    title: `Feature ${n}`,
    projectId: 'proj_1',
    projectName: 'notes-app',
    at: NOW - n * 60 * 60_000,
    base: 'trunk',
    sha: SHA,
    decidedWithoutYou: [],
    ...more,
  }
}

function setup(merged: CatchUpMerge[], everyProject = false) {
  const on = { onMarkCaughtUp: vi.fn(), onOpenFeature: vi.fn() }
  const view = render(
    <TooltipProvider>
      <CatchUp merged={merged} everyProject={everyProject} now={NOW} {...on} />
    </TooltipProvider>,
  )
  return { ...on, container: view.container }
}

describe('CatchUp', () => {
  it('renders nothing when nothing merged', () => {
    const { container } = setup([])
    expect(container.textContent).toBe('')
  })

  it('lists each merge on one line, a pull request by its number', () => {
    setup([merge(1), merge(2, { sha: null, pullRequest: { number: 42, url: 'https://github.com/x/y/pull/42' } })])
    expect(screen.getByRole('region', { name: 'While you were away' })).toBeTruthy()
    expect(screen.getByText('merged 1h ago')).toBeTruthy()
    expect(screen.getByText('#42 merged on GitHub 2h ago')).toBeTruthy()
  })

  it('names the project on Portfolio Home', () => {
    setup([merge(1)], true)
    expect(screen.getByText('notes-app · merged 1h ago')).toBeTruthy()
  })

  it('opens an older line to what was decided without the human and the undo command', () => {
    const writeText = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const { onOpenFeature } = setup([merge(1, { decidedWithoutYou: [{ n: 3, title: 'Kept for 30 days' }] })])
    expect(screen.queryByText('Kept for 30 days')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Feature 1/ }))
    expect(screen.getByText('Decided without you')).toBeTruthy()
    expect(screen.getByText('Kept for 30 days')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Copy the undo command' }))
    expect(writeText).toHaveBeenCalledWith(`git revert -m 1 ${SHA}`)
    fireEvent.click(screen.getByRole('button', { name: /Open the feature/ }))
    expect(onOpenFeature).toHaveBeenCalledWith(expect.objectContaining({ featureId: 'feat_1' }))
  })

  it('keeps a line with a summary to one line, a dot marking a decision worth knowing', () => {
    const summary = {
      got: 'Notes export to PDF.',
      worthKnowing: [{ n: 3, title: 'Made on the server', line: 'PDFs are made on the server; exporting needs it running.' }],
      otherDecisions: [{ n: 4, title: 'Files are named after the note' }],
      leftUndone: ['Exporting several notes at once.'],
    }
    const { onOpenFeature } = setup([merge(1, { summary })])
    expect(screen.getByRole('img', { name: '1 decision worth knowing' })).toBeTruthy()
    expect(screen.queryByText('Notes export to PDF.')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Feature 1/ }))
    expect(screen.getByText('Notes export to PDF.')).toBeTruthy()
    // The decisions and what was left undone stay on the summary itself.
    expect(screen.queryByText(/PDFs are made on the server/)).toBeNull()
    expect(screen.queryByText(/several notes/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '1 decision worth knowing' }))
    expect(onOpenFeature).toHaveBeenCalledWith(expect.objectContaining({ featureId: 'feat_1' }))
  })

  it('links a pull request instead of an undo command', () => {
    setup([merge(1, { sha: null, pullRequest: { number: 42, url: 'https://github.com/x/y/pull/42' } })])
    fireEvent.click(screen.getByRole('button', { name: /Feature 1/ }))
    expect(screen.getByRole('link', { name: /Pull request #42/ }).getAttribute('href')).toBe('https://github.com/x/y/pull/42')
    expect(screen.queryByText(/git revert/)).toBeNull()
  })

  it('shows four lines and the rest behind "Show N more"', () => {
    setup([1, 2, 3, 4, 5, 6].map((n) => merge(n)))
    expect(screen.getAllByRole('listitem')).toHaveLength(4)
    fireEvent.click(screen.getByRole('button', { name: /Show 2 more/ }))
    expect(screen.getAllByRole('listitem')).toHaveLength(6)
  })

  it('marks caught up on its click', () => {
    const { onMarkCaughtUp } = setup([merge(1)])
    fireEvent.click(screen.getByRole('button', { name: /Mark caught up/ }))
    expect(onMarkCaughtUp).toHaveBeenCalledOnce()
  })
})
