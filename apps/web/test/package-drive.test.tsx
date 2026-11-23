// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { reviewPackageUrl, type ReviewPackage } from '@runcastle/core'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { FeatureLinksContext, RuncastleDisplay } from '../src/components/chat/thread/FeatureCardItems'
import { ThreadCardsContext } from '../src/components/design/ThreadCards'
import { ThreadReviewPackage } from '../src/components/review/ThreadReviewPackage'
import { packageDriveAction } from '../src/lib/feature-ui'

/**
 * "Drive this" on a review package in a chat (ready-hands-you-what-to-test
 * decision 12), and the one line an earlier copy shrinks to (decision 6).
 * Tier 2: the package is fetched, and the button is clicked.
 */

const PACK: ReviewPackage = {
  ticketId: 'w_review',
  featureId: 'feat_1',
  seq: null,
  round: null,
  passKind: 'review',
  verdict: 'Notes export to PDF.',
  account: '',
  commitsSince: 0,
  hasWalkthrough: false,
  groups: [
    { id: 'a', name: 'Empty note', file: '.runcastle/scenarios/notes/empty-note.ts', check: 'Export is off.', shots: [], calls: [] },
  ],
  findings: [],
  empty: 'No pictures.',
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function mount(node: ReactNode) {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(PACK), { status: 200 })))
  render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>)
}

const page = (onDriveScenario: (file: string) => void) => ({
  featureId: 'feat_1',
  onOpenDetails: vi.fn(),
  onOpenDesign: vi.fn(),
  onDriveScenario,
})

describe('Drive this', () => {
  it('on the feature’s page, drives the scenario through the page', async () => {
    const drive = vi.fn()
    mount(
      <ThreadCardsContext.Provider value={page(drive)}>
        <ThreadReviewPackage ticketId="w_review" featureId="feat_1" />
      </ThreadCardsContext.Provider>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Drive Empty note' }))
    expect(drive).toHaveBeenCalledWith('.runcastle/scenarios/notes/empty-note.ts')
  })

  it('on a Review worker’s handback card too', async () => {
    const drive = vi.fn()
    mount(
      <ThreadCardsContext.Provider value={page(drive)}>
        <RuncastleDisplay display={{ reviewPackage: { workerId: 'w_review', label: 'Review' } }} agentText="handed back" />
      </ThreadCardsContext.Provider>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Drive Empty note' }))
    expect(drive).toHaveBeenCalledWith('.runcastle/scenarios/notes/empty-note.ts')
  })

  it('in another chat, opens the feature the package is from', async () => {
    const openFeature = vi.fn()
    mount(
      <FeatureLinksContext.Provider value={{ features: [], openFeature }}>
        <ThreadReviewPackage ticketId="w_review" featureId="feat_1" />
      </FeatureLinksContext.Provider>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Drive Empty note' }))
    expect(openFeature).toHaveBeenCalledWith('feat_1')
  })

  it('starts a drive, switches this feature’s running one, or is refused as the Test drive button is', () => {
    expect(packageDriveAction({ refusal: undefined, driving: false })).toEqual({ kind: 'start' })
    expect(packageDriveAction({ refusal: undefined, driving: true })).toEqual({ kind: 'switch' })
    expect(packageDriveAction({ refusal: 'The review is driving', driving: true })).toEqual({ kind: 'refuse', reason: 'The review is driving' })
  })
})

describe('an earlier copy', () => {
  it('shrinks the handback card to one line when the package was posted again below', async () => {
    mount(<RuncastleDisplay display={{ reviewPackage: { workerId: 'w_review', label: 'Review' } }} agentText="handed back" older />)
    expect(await screen.findByText(/shown again below/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Drive Empty note' })).toBeNull()
    expect(vi.mocked(fetch)).toHaveBeenCalledWith(reviewPackageUrl('w_review'))
  })
})
