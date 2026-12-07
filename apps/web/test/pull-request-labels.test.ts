import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe as group, expect, it } from 'vitest'
import { CREDIT_LINE } from '@runcastle/core'
import { EpicMainStatus, EpicMergeButton, EpicPullRequestButton, offMainTip, pullRequestTip, refusalWords } from '../src/components/EpicMainBar'
import { EpicCompleteOffer, completeWords } from '../src/components/chat/thread/EpicClose'
import { describe, mediaWords } from '../src/components/pull-request/OpenPullRequestDialog'
import { askEpicWords, mergedWords } from '../src/components/project/EpicMerge'
import { checkFound, checkWords, openRequestOf, updatedWords } from '../src/components/project/EpicPullRequest'
import { baseStarts, baseWords } from '../src/lib/base-branch'
import { TooltipProvider } from '../src/ui/tooltip'

/**
 * What the pull request screens SAY (open-a-pull-request-instead-of-merging
 * decisions 1, 2, 6). Tier 1: the words and the markup at rest, with a base
 * branch that is not called main. What a click does is in
 * `epic-pull-request-wiring.test.tsx`.
 */
const html = (node: ReturnType<typeof createElement>): string => renderToStaticMarkup(createElement(TooltipProvider, null, node))
/** The words a reader meets, tags dropped. */
const words = (node: ReturnType<typeof createElement>): string => html(node).replace(/<[^>]+>/g, '')

const PR = { id: 'pr_1', number: 42, url: 'https://github.com/acme/app/pull/42', state: 'open' as const, base: 'master', unpushed: 0, completes: false, mediaUrl: null }

group('the description as it is sent (decision 2)', () => {
  const BODY = [
    'Adds CSV export.',
    '',
    '### How it was checked',
    '',
    '![The export page](https://raw.example/shot-1.png)',
    '',
    '[Watch the walkthrough](https://raw.example/walkthrough.webm)',
    '',
    '<details>',
    '<summary>More screenshots</summary>',
    '',
    '![Empty state](https://raw.example/shot-2.png)',
    '',
    '</details>',
    '',
    'Found and fixed: one defect.',
    '',
  ].join('\n')

  it('keeps the pictures and ends with the credit line when both are on', () => {
    const sent = describe(BODY, true, true)
    expect(sent).toContain('![The export page](https://raw.example/shot-1.png)')
    expect(sent).toContain('[Watch the walkthrough](https://raw.example/walkthrough.webm)')
    expect(sent.endsWith(`\n\n---\n${CREDIT_LINE}\n`)).toBe(true)
  })

  it('drops the pictures, the video link and a fold-out left empty when media is off', () => {
    const sent = describe(BODY, false, true)
    expect(sent).not.toContain('![')
    expect(sent).not.toContain('walkthrough.webm')
    expect(sent).not.toContain('<details>')
    expect(sent).toContain('Adds CSV export.')
    expect(sent).toContain('Found and fixed: one defect.')
    expect(sent).not.toMatch(/\n{3,}/)
    expect(sent).toContain(CREDIT_LINE)
  })

  it('has no credit line when it is off, and is the text as written', () => {
    expect(describe(BODY, true, false)).toBe(`${BODY.trimEnd()}\n`)
    expect(describe(BODY, false, false)).not.toContain(CREDIT_LINE)
  })

  it('names what the media checkbox adds', () => {
    expect(mediaWords(6, true)).toBe('6 screenshots and the walkthrough video')
    expect(mediaWords(1, false)).toBe('1 screenshot')
    expect(mediaWords(0, true)).toBe('the walkthrough video')
  })
})

group('labels name the real base branch (decision 6)', () => {
  it('says the branch by its name, and "the base branch" only when it is unknown', () => {
    expect(baseWords('master')).toBe('master')
    expect(baseWords(undefined)).toBe('the base branch')
    expect(baseWords('')).toBe('the base branch')
    expect(baseStarts('prod')).toBe('prod')
    expect(baseStarts(null)).toBe('The base branch')
  })

  it("the epic's status counts what is not on master", () => {
    expect(words(createElement(EpicMainStatus, { branch: 'epic/billing', base: 'master', features: 3, notes: false }))).toBe('3 not on master')
    expect(words(createElement(EpicMainStatus, { branch: 'epic/billing', base: 'master', features: 0, notes: true }))).toBe('Notes not on master')
    expect(words(createElement(EpicMainStatus, { branch: 'epic/billing', base: 'master', features: 0, notes: false }))).toBe('On master')
    expect(offMainTip('epic/billing', 2, true, 'master')).toBe('2 features merged into epic/billing, and the epic’s notes, not on master yet')
  })

  it('the merge button and its toasts say master', () => {
    const button = html(createElement(EpicMergeButton, { base: 'master', features: 3, notes: false, onMerge: () => {} }))
    expect(button).toContain('Merge to master')
    expect(button).not.toContain('main')
    expect(mergedWords(3, true, 'master')).toBe('3 features merged to master')
    expect(mergedWords(0, true, 'master')).toBe('The epic’s notes merged to master')
    expect(mergedWords(3, false, 'master')).toBe('Everything is on master already')
    expect(mergedWords(1, true, undefined)).toBe('1 feature merged to the base branch')
  })

  it('a conflict and its ask name master', () => {
    expect(refusalWords({ kind: 'conflict' }, 'master')).toBe('master has moved and conflicts with this epic. Ask the epic to bring master in.')
    expect(refusalWords({ kind: 'conflict' })).toBe('The base branch has moved and conflicts with this epic. Ask the epic to bring the base branch in.')
    expect(askEpicWords(['a.ts'], 'master')).toBe(
      'master has moved and conflicts with this epic. Please bring master into the epic’s branch and sort out the conflicts. The conflicting files: a.ts.',
    )
  })

  it('the Complete card says where its features merge', () => {
    expect(completeWords(2, 'master')).toBe('Merges 2 features to master, then closes the epic.')
    expect(completeWords(0, 'master')).toBe('Everything is on master; this closes the epic.')
  })
})

group("the epic's bar while a pull request is open (decision 1)", () => {
  it('shows the request as the status, and what is not pushed', () => {
    const status = (unpushed: number) => words(createElement(EpicMainStatus, { branch: 'epic/billing', base: 'master', features: 3, notes: false, pullRequest: { ...PR, unpushed } }))
    expect(status(0)).toBe('Pull request #42 open')
    expect(status(2)).toBe('Pull request #42 · 2 not pushed')
    expect(pullRequestTip({ ...PR, unpushed: 1 }, 'epic/billing', 'master')).toBe(
      'Pull request #42 asks to merge epic/billing into master. 1 newer commit is not in it yet.',
    )
    expect(pullRequestTip({ ...PR, completes: true }, 'epic/billing', 'master')).toContain('into master. Runcastle finishes here when it merges on GitHub. The epic completes when it merges.')
  })

  it('offers View when nothing is newer, Update when the branch is ahead, and says what runs', () => {
    const button = (unpushed: number, busy: 'updating' | 'checking' | null = null) =>
      words(createElement(EpicPullRequestButton, { pullRequest: { ...PR, unpushed }, busy, onView: () => {}, onUpdate: () => {}, onCheck: () => {} }))
    expect(button(0)).toBe('View pull request')
    expect(button(3)).toBe('Update pull request')
    expect(button(3, 'updating')).toBe('Pushing…')
    expect(button(0, 'checking')).toBe('Checking…')
  })

  it('takes only an OPEN request as one that has the work', () => {
    expect(openRequestOf({ pullRequest: PR })).toBe(PR)
    expect(openRequestOf({ pullRequest: { ...PR, state: 'closed' } })).toBeNull()
    expect(openRequestOf({ pullRequest: { ...PR, state: 'merged' } })).toBeNull()
    expect(openRequestOf({})).toBeNull()
  })

  it('says what Check now found', () => {
    const epic = { title: 'Billing Export', features: 3 }
    expect(checkFound({ merged: ['pr_1'], closed: [] }, 'pr_1')).toBe('merged')
    expect(checkFound({ merged: [], closed: ['pr_1'] }, 'pr_1')).toBe('closed')
    expect(checkFound({ merged: ['pr_9'], closed: [] }, 'pr_1')).toBe('open')
    expect(checkWords('open', PR, epic, 'master')).toBe('Pull request #42 is still open')
    expect(checkWords('closed', PR, epic, 'master')).toBe('Pull request #42 was closed without merging')
    expect(checkWords('merged', PR, epic, 'master')).toBe('Pull request #42 merged: 3 features on master')
    expect(checkWords('merged', PR, { ...epic, features: 0 }, 'master')).toBe('Pull request #42 merged into master')
    expect(checkWords('merged', { ...PR, completes: true }, epic, 'master')).toBe('Pull request #42 merged; Billing Export completed')
  })

  it('says what Update pushed', () => {
    expect(updatedWords(2, 42)).toBe('2 commits pushed to pull request #42')
    expect(updatedWords(1, 42)).toBe('1 commit pushed to pull request #42')
    expect(updatedWords(0, 42)).toBe('Pull request #42 is up to date')
  })
})

group('the Complete card (decision 1)', () => {
  const card = (over: Partial<Parameters<typeof EpicCompleteOffer>[0]> = {}) =>
    words(
      createElement(EpicCompleteOffer, {
        epic: { title: 'Billing Export' },
        shipped: 3,
        drafts: 0,
        startedAt: 0,
        recent: [],
        offMain: 2,
        base: 'master',
        now: 1000,
        onComplete: () => {},
        onLater: () => {},
        ...over,
      }),
    )

  it('offers Open pull request beside Complete only when it is handed the way', () => {
    expect(card({ onOpenPullRequest: () => {} })).toContain('Open pull request…')
    expect(card()).not.toContain('Open pull request…')
    expect(card()).toContain('Merges 2 features to master, then closes the epic.')
  })

  it('has no request to open when the base already holds everything', () => {
    expect(card({ offMain: 0, onOpenPullRequest: () => {} })).not.toContain('Open pull request…')
  })

  it('waits on a request opened from it: no buttons, and what happens when it merges', () => {
    const waiting = card({ pullRequest: { number: 42, url: PR.url } })
    expect(waiting).toContain('Pull request #42 is open. The epic completes when it merges into master.')
    expect(waiting).not.toContain('Complete epic')
    expect(waiting).not.toContain('Not now')
  })
})
