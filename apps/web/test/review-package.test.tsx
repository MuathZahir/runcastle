// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReviewPackage } from '@runcastle/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ReviewPackageCard } from '../src/components/review/ReviewPackageCard'
import { ReviewPackagePage } from '../src/components/review/ReviewPackagePage'
import { FeatureSummaryCard } from '../src/components/summary/FeatureSummary'
import { packageScenarios, packageStale, packageStops } from '../src/lib/feature-ui/review-package'
import { atWidth } from './phone-width'

vi.mock('../src/components/Markdown', () => ({ Markdown: ({ source }: { source: string }) => <p>{source}</p> }))

const finding = (over: Partial<ReviewPackage['findings'][number]>): ReviewPackage['findings'][number] => ({
  id: 'f1',
  kind: 'defect',
  severity: 'high',
  title: 'The table is cut off',
  location: 'The exported PDF',
  citation: 'Spec line',
  detail: 'Two columns are missing.',
  reproStep: 'Export at A5.',
  ...over,
})

const pack = (over: Partial<ReviewPackage> = {}): ReviewPackage => ({
  ticketId: 't1',
  featureId: 'f1',
  seq: 3,
  round: 2,
  passKind: 'review',
  verdict: 'Notes export to PDF.',
  account: 'The long account.',
  commitsSince: 0,
  hasWalkthrough: true,
  groups: [
    {
      id: 'g1',
      name: 'A note',
      shots: [
        { id: 's1', src: 'data:,1', caption: 'The dialog' },
        { id: 's2', src: 'data:,2', caption: 'The PDF' },
      ],
      calls: [],
    },
  ],
  findings: [finding({}), finding({ id: 'f2', kind: 'observation', severity: 'low', title: 'Spacing is loose', detail: 'Rows sit far apart.', reproStep: '' })],
  empty: null,
  ...over,
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('what a package says about itself', () => {
  it('warns only when the branch moved on since the pictures', () => {
    expect(packageStale(pack())).toBeNull()
    expect(packageStale(pack({ commitsSince: null }))).toBeNull()
    expect(packageStale(pack({ commitsSince: 1 }))).toBe('1 commit since these pictures. They may be out of date.')
  })

  it('offers to drive only the groups that are scenarios', () => {
    const groups = [
      { id: 'a.ts', file: 'a.ts', name: 'A', check: 'Look at A.', shots: [], calls: [] },
      { id: 'others', name: 'Other checks', shots: [], calls: [] },
    ]
    expect(packageScenarios(pack({ groups })).map((g) => g.file)).toEqual(['a.ts'])
  })

  it('lists one findings stop, however many findings', () => {
    expect(packageStops(pack()).map((stop) => stop.kind)).toEqual(['video', 'findings', 'shot', 'shot'])
  })
})

describe('the card', () => {
  it('opens from anywhere on it', () => {
    const onOpen = vi.fn()
    render(<ReviewPackageCard pack={pack()} onOpen={onOpen} />)
    fireEvent.click(screen.getByRole('button', { name: 'Open the review package' }))
    expect(onOpen).toHaveBeenCalledOnce()
  })

  it('says why a pass that drove has no pictures', () => {
    render(<ReviewPackageCard pack={pack({ groups: [], findings: [], hasWalkthrough: false, empty: 'The review took no screenshots.' })} onOpen={() => undefined} />)
    expect(screen.getByText('The review took no screenshots.')).toBeTruthy()
  })

  it('lists each scenario as a button that drives it', () => {
    const onDrive = vi.fn()
    const groups = [{ id: 'cart/empty.ts', file: 'cart/empty.ts', name: 'Empty cart', check: 'Checkout is off.', shots: [], calls: [] }]
    render(<ReviewPackageCard pack={pack({ groups })} onOpen={() => undefined} onDrive={onDrive} />)
    fireEvent.click(screen.getByRole('button', { name: 'Drive Empty cart' }))
    expect(onDrive).toHaveBeenCalledWith('cart/empty.ts')
  })

  it('warns above the pictures when commits came after the review', () => {
    render(<ReviewPackageCard pack={pack({ commitsSince: 3 })} onOpen={() => undefined} />)
    expect(screen.getByRole('note').textContent).toBe('3 commits since these pictures. They may be out of date.')
  })
})

describe('the page', () => {
  const open = (p = pack()) => render(<ReviewPackagePage pack={p} walkthrough={<div>the video</div>} onClose={() => undefined} />)
  const stage = () => within(screen.getByRole('region', { name: 'In front' }))

  it('opens on the first picture and steps through everything', () => {
    open()
    expect(stage().getByText('3 of 4')).toBeTruthy()
    expect(stage().getByRole('img', { name: 'The dialog' })).toBeTruthy()
    fireEvent.click(stage().getByRole('button', { name: 'Next' }))
    expect(stage().getByRole('img', { name: 'The PDF' })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    fireEvent.keyDown(window, { key: 'ArrowLeft' })
    expect(stage().getByText('2 of 4')).toBeTruthy()
  })

  it('names no round, ticket or build in its header', () => {
    open()
    expect(screen.queryByText(/Round 2|Ticket #|this build/i)).toBeNull()
  })

  it('warns over the stage when commits came after the review', () => {
    open(pack({ commitsSince: 2 }))
    expect(stage().getByRole('note').textContent).toBe('2 commits since these pictures. They may be out of date.')
  })

  it('shows every finding on one page, in full, defects first', () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: /^Findings/ }))
    const headings = stage().getAllByRole('heading').map((h) => h.textContent)
    expect(headings).toEqual(['Defects', 'The table is cut off', 'Observations', 'Spacing is loose'])
    expect(stage().getByText('Two columns are missing.')).toBeTruthy()
    expect(stage().getByText('Export at A5.')).toBeTruthy()
  })

  it('on a phone, reaches the walkthrough, the findings and every picture, and closes', () => {
    atWidth(true)
    const onClose = vi.fn()
    render(<ReviewPackagePage pack={pack()} walkthrough={<div>the video</div>} onClose={onClose} />)
    fireEvent.click(screen.getByRole('button', { name: /^Walkthrough/ }))
    expect(stage().getByText('the video')).toBeTruthy()
    fireEvent.click(stage().getByRole('button', { name: 'Next' }))
    expect(stage().getByText('Two columns are missing.')).toBeTruthy()
    fireEvent.click(stage().getByRole('button', { name: 'Next' }))
    expect(stage().getByRole('img', { name: 'The dialog' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('needs no stage for a pass that left only words', () => {
    open(pack({ hasWalkthrough: false, groups: [], findings: [], empty: 'This review read the code, so it has no screenshots.' }))
    expect(screen.queryByRole('region', { name: 'In front' })).toBeNull()
    expect(screen.getAllByText('This review read the code, so it has no screenshots.')).toHaveLength(1)
  })
})

const summary: NonNullable<ReviewPackage['summary']> = {
  got: 'Notes export to PDF from the share menu.',
  worthKnowing: [{ n: 3, title: 'Fonts are embedded', line: 'Embeds the fonts rather than linking them, so files are 2 MB bigger.' }],
  otherDecisions: [
    { n: 4, title: 'The button sits in the share menu' },
    { n: 5, title: 'A5 is the default size' },
  ],
  leftUndone: ['Printing straight from the app'],
}

describe('the finished summary', () => {
  it('leads with what you got and the decisions worth knowing, the rest folded to counts', () => {
    render(<FeatureSummaryCard summary={summary} />)
    expect(screen.getByText('Finished')).toBeTruthy()
    expect(screen.getByText('Notes export to PDF from the share menu.')).toBeTruthy()
    expect(within(screen.getByRole('list', { name: 'Worth knowing' })).getByText(/Embeds the fonts/)).toBeTruthy()
    expect(screen.queryByText('A5 is the default size')).toBeNull()
    expect(screen.queryByText('Printing straight from the app')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '2 more decisions' }))
    expect(within(screen.getByRole('list', { name: 'Other decisions' })).getByText('A5 is the default size')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '1 left undone' }))
    expect(screen.queryByRole('list', { name: 'Other decisions' })).toBeNull()
    expect(within(screen.getByRole('list', { name: 'Left undone' })).getByText('Printing straight from the app')).toBeTruthy()
  })

  it('counts every decision as made without you when none is worth knowing', () => {
    render(<FeatureSummaryCard summary={{ ...summary, worthKnowing: [], leftUndone: [] }} />)
    expect(screen.queryByRole('list', { name: 'Worth knowing' })).toBeNull()
    expect(screen.getByRole('button', { name: '2 decisions made without you' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /left undone/ })).toBeNull()
  })

  it('opens the review page with it, in place of the verdict and the bare decision titles', () => {
    const decided = [{ n: 4, title: 'The button sits in the share menu' }]
    render(<ReviewPackagePage pack={pack({ summary, decidedWithoutYou: decided })} walkthrough={<div>the video</div>} onClose={() => undefined} />)
    expect(screen.getByText('Notes export to PDF from the share menu.')).toBeTruthy()
    expect(screen.queryByText('Notes export to PDF.')).toBeNull()
    expect(screen.queryByText('Decided without you')).toBeNull()
  })

  it('leaves a review page from before the summary as it was', () => {
    const decided = [{ n: 4, title: 'The button sits in the share menu' }]
    render(<ReviewPackagePage pack={pack({ decidedWithoutYou: decided })} walkthrough={<div>the video</div>} onClose={() => undefined} />)
    expect(screen.queryByText('Finished')).toBeNull()
    expect(screen.getByText('Notes export to PDF.')).toBeTruthy()
    expect(screen.getByText('Decided without you')).toBeTruthy()
  })
})
