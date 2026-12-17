// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PullRequestProposal, PullRequestView } from '@runcastle/core'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { openMenu } from './floating'

/**
 * An epic's pull request wired to the server
 * (open-a-pull-request-instead-of-merging decisions 1, 3, 6, 7): the option
 * behind Merge's caret only where the project can open one, the dialog from
 * the server's proposal, what is sent on "Push and open", and View, Update and
 * Check now while a request is open. The same from the Complete card.
 */

/** Each mutation the components ask for: what it was sent, and a way to answer it as the server would. */
const server = vi.hoisted(() => ({
  sent: {} as Record<string, unknown[]>,
  answer: {} as Record<string, (result: unknown) => void>,
  fail: {} as Record<string, (message: string) => void>,
  support: { ok: true, repo: 'acme/app', reason: null } as { ok: boolean; repo: string | null; reason: string | null },
}))

vi.mock('../src/trpc', async () => {
  const { useState: useHookState } = await import('react')
  const mutation =
    (name: string) =>
    (opts: { onSuccess?: (r: never) => void; onError?: (e: { message: string }) => void } = {}) => {
      const [pending, setPending] = useHookState(false)
      server.answer[name] = (result) => {
        setPending(false)
        opts.onSuccess?.(result as never)
      }
      server.fail[name] = (message) => {
        setPending(false)
        opts.onError?.({ message })
      }
      return {
        isPending: pending,
        mutate: (input: unknown) => {
          ;(server.sent[name] ??= []).push(input)
          setPending(true)
        },
      }
    }
  const invalidate = { invalidate: () => Promise.resolve() }
  return {
    trpc: {
      useUtils: () => ({ thread: { list: invalidate, export: { fetch: vi.fn() } }, feature: { list: invalidate } }),
      project: { branches: { useQuery: () => ({ data: { branches: ['master', 'dev'], detected: 'master' } }) } },
      thread: {
        targetCarried: { useQuery: () => ({ data: undefined, isError: false }) },
        setTarget: { useMutation: mutation('setTarget') },
        mergeToMain: { useMutation: mutation('mergeToMain') },
        complete: { useMutation: mutation('complete') },
        reopen: { useMutation: mutation('reopen') },
        archive: { useMutation: mutation('archive') },
        unarchive: { useMutation: mutation('unarchive') },
        dismissCloseOffer: { useMutation: mutation('dismissCloseOffer') },
        rename: { useMutation: mutation('rename') },
      },
      pullRequest: {
        support: { useQuery: () => ({ data: server.support }) },
        propose: { useMutation: mutation('propose') },
        open: { useMutation: mutation('open') },
        update: { useMutation: mutation('update') },
        check: { useMutation: mutation('check') },
      },
    },
  }
})

import { EpicMerge, EpicPhoneBar } from '../src/components/project/EpicMerge'
import { EpicCompleteCard } from '../src/components/project/EpicCompleteCard'
import { useEpicActions } from '../src/components/epic-actions'
import { ToastProvider } from '../src/lib/toast'
import { TooltipProvider } from '../src/ui/tooltip'

const NOW = new Date(2026, 11, 7, 12, 0, 0).getTime()

const epic = (over: Partial<ThreadEntry> = {}): ThreadEntry => ({
  id: 'sess_billing',
  title: 'Billing Export',
  role: 'project',
  state: 'idle',
  createdAt: NOW - 3 * 86_400_000,
  updatedAt: NOW,
  runtime: 'claude-code',
  need: null,
  epicNamed: true,
  epicBranch: 'epic/billing-export',
  baseBranch: 'master',
  featuresOffMain: 3,
  notesOffMain: true,
  ...over,
})

const request = (over: Partial<PullRequestView> = {}): PullRequestView => ({
  id: 'pr_1',
  number: 42,
  url: 'https://github.com/acme/app/pull/42',
  state: 'open',
  base: 'master',
  unpushed: 0,
  completes: false,
  mediaUrl: null,
  ...over,
})

const BODY = ['Adds CSV export.', '', '![The export page](https://raw.example/shot-1.png)', '', 'Checked by the review.', ''].join('\n')

const proposal = (over: Partial<PullRequestProposal> = {}): PullRequestProposal => ({
  branch: 'epic/billing-export',
  base: 'master',
  repo: 'acme/app',
  title: 'Billing Export',
  body: BODY,
  shots: 1,
  video: false,
  firstMedia: true,
  pictures: {},
  mediaFolder: 'epic-billing-export-1',
  mediaDefault: true,
  creditDefault: true,
  featureIds: ['feat_1'],
  ...over,
})

const wrap = (node: ReactNode) =>
  render(
    <TooltipProvider>
      <ToastProvider>{node}</ToastProvider>
    </TooltipProvider>,
  )

const page = () => document.body.textContent ?? ''
const SUPPORTED = { ok: true, repo: 'acme/app', reason: null }

beforeEach(() => {
  for (const k of Object.keys(server.sent)) delete server.sent[k]
  server.support = SUPPORTED
})
afterEach(cleanup)

/** Merge's caret, opened, and "Open pull request into master…" chosen. */
function chooseOpenPullRequest() {
  openMenu(screen.getByRole('button', { name: 'Other ways to master' }))
  fireEvent.click(screen.getByRole('menuitem', { name: /Open pull request into master/ }))
}

describe("Merge's caret: Open pull request", () => {
  it('is there when the project can open one, and names the real base', () => {
    wrap(<EpicMerge epic={epic()} projectId="proj_1" />)
    expect(screen.getByRole('button', { name: /Merge to master/ })).toBeTruthy()
    openMenu(screen.getByRole('button', { name: 'Other ways to master' }))
    expect(screen.getByRole('menuitem', { name: 'Open pull request into master…' })).toBeTruthy()
  })

  it('is absent without a GitHub remote or a signed-in gh: the bar is the plain merge', () => {
    server.support = { ok: false, repo: null, reason: 'no-remote' }
    wrap(<EpicMerge epic={epic()} projectId="proj_1" />)
    expect(screen.getByRole('button', { name: /Merge to master/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Other ways to master' })).toBeNull()
  })

  it('asks the server for the proposal, and says it is being written until it comes', () => {
    wrap(<EpicMerge epic={epic()} projectId="proj_1" />)
    chooseOpenPullRequest()
    expect(server.sent.propose).toEqual([{ target: { kind: 'epic', threadId: 'sess_billing', completes: false } }])
    expect(screen.getByRole('dialog').textContent).toContain('Writing the description from the reviews…')
    expect(screen.queryByRole('button', { name: 'Push and open' })).toBeNull()
    act(() => server.answer.propose!(proposal()))
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Billing Export')
    expect(screen.getByRole('button', { name: 'Push and open' })).toBeTruthy()
  })

  it('says a failed proposal in a toast, in the server’s words, and shows no dialog', () => {
    wrap(<EpicMerge epic={epic()} projectId="proj_1" />)
    chooseOpenPullRequest()
    act(() => server.fail.propose!('gh is not signed in. Run gh auth login.'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(page()).toContain('gh is not signed in. Run gh auth login.')
  })

  it('takes the checkboxes’ defaults from the proposal', () => {
    wrap(<EpicMerge epic={epic()} projectId="proj_1" />)
    chooseOpenPullRequest()
    act(() => server.answer.propose!(proposal({ mediaDefault: false, creditDefault: false })))
    expect((screen.getByRole('checkbox', { name: /Include 1 screenshot/ }) as HTMLInputElement).checked).toBe(false)
    expect((screen.getByRole('checkbox', { name: /Built & verified with runcastle/ }) as HTMLInputElement).checked).toBe(false)
  })

  it('“Push and open” sends the description as the dialog made it, with the proposal’s media folder', () => {
    wrap(<EpicMerge epic={epic()} projectId="proj_1" />)
    chooseOpenPullRequest()
    act(() => server.answer.propose!(proposal()))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Billing export, part one' } })
    fireEvent.click(screen.getByRole('checkbox', { name: /Built & verified with runcastle/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Push and open' }))
    expect(server.sent.open).toEqual([
      {
        target: { kind: 'epic', threadId: 'sess_billing', completes: false },
        title: 'Billing export, part one',
        body: `${BODY.trimEnd()}\n`,
        media: true,
        credit: false,
        mediaFolder: 'epic-billing-export-1',
      },
    ])
    act(() => server.answer.open!(request()))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(page()).toContain('Pull request #42 opened')
  })

  it('leaves the pictures out of what is sent when the media box is unticked', () => {
    wrap(<EpicMerge epic={epic()} projectId="proj_1" />)
    chooseOpenPullRequest()
    act(() => server.answer.propose!(proposal()))
    fireEvent.click(screen.getByRole('checkbox', { name: /Include 1 screenshot/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Push and open' }))
    const sent = server.sent.open![0] as { body: string; media: boolean; credit: boolean }
    expect(sent.media).toBe(false)
    expect(sent.credit).toBe(true)
    expect(sent.body).not.toContain('![')
    expect(sent.body).toContain('Built & verified with')
  })

  it('shows the step from the epic’s busy note in the button while it opens', () => {
    const { rerender } = wrap(<EpicMerge epic={epic()} projectId="proj_1" />)
    chooseOpenPullRequest()
    act(() => server.answer.propose!(proposal()))
    fireEvent.click(screen.getByRole('button', { name: 'Push and open' }))
    expect(screen.getByRole('button', { name: /Opening…/ })).toBeTruthy()
    rerender(
      <TooltipProvider>
        <ToastProvider>
          <EpicMerge epic={epic({ busy: { kind: 'opening', step: 'Pushing the screenshots…' } })} projectId="proj_1" />
        </ToastProvider>
      </TooltipProvider>,
    )
    expect(screen.getByRole('button', { name: /Pushing the screenshots…/ })).toBeTruthy()
  })

  it('says a failure in the dialog and keeps the text as the human left it', () => {
    wrap(<EpicMerge epic={epic()} projectId="proj_1" />)
    chooseOpenPullRequest()
    act(() => server.answer.propose!(proposal()))
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'My own title' } })
    fireEvent.click(screen.getByRole('button', { name: 'Push and open' }))
    act(() => server.fail.open!('The push was rejected: master is protected.'))
    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain('The push was rejected: master is protected.')
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('My own title')
    // Trying again sends the same text.
    fireEvent.click(screen.getByRole('button', { name: 'Push and open' }))
    expect((server.sent.open![1] as { title: string }).title).toBe('My own title')
  })
})

describe("the epic's bar while a request is open", () => {
  it('shows View pull request in the merge button’s place, which opens it in a new tab', () => {
    const opened = vi.spyOn(window, 'open').mockReturnValue(null)
    wrap(<EpicMerge epic={epic({ pullRequest: request() })} projectId="proj_1" />)
    expect(screen.queryByRole('button', { name: /Merge to master/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /View pull request/ }))
    expect(opened).toHaveBeenCalledWith('https://github.com/acme/app/pull/42', '_blank', 'noopener,noreferrer')
    opened.mockRestore()
  })

  it('offers Update when the branch is ahead, pushes on the click, and says what went', () => {
    wrap(<EpicMerge epic={epic({ pullRequest: request({ unpushed: 2 }) })} projectId="proj_1" />)
    fireEvent.click(screen.getByRole('button', { name: /Update pull request/ }))
    expect(server.sent.update).toEqual([{ id: 'pr_1' }])
    expect(screen.getByRole('button', { name: /Pushing…/ })).toBeTruthy()
    act(() => server.answer.update!(request({ unpushed: 0 })))
    expect(page()).toContain('2 commits pushed to pull request #42')
  })

  it.each([
    ['merged', { checked: 1, merged: ['pr_1'], closed: [] }, 'Pull request #42 merged: 3 features on master'],
    ['closed without merging', { checked: 1, merged: [], closed: ['pr_1'] }, 'Pull request #42 was closed without merging'],
    ['still open', { checked: 1, merged: [], closed: [] }, 'Pull request #42 is still open'],
  ])('Check now asks GitHub and says it %s', (_what, answer, words) => {
    wrap(<EpicMerge epic={epic({ pullRequest: request() })} projectId="proj_1" />)
    openMenu(screen.getByRole('button', { name: 'Pull request actions' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Check now' }))
    expect(server.sent.check).toEqual([{ projectId: 'proj_1' }])
    act(() => server.answer.check!(answer))
    expect(page()).toContain(words)
  })

  it.each(['closed', 'merged'] as const)('a %s request is no request: Merge and its option are back', (state) => {
    wrap(<EpicMerge epic={epic({ pullRequest: request({ state }) })} projectId="proj_1" />)
    expect(screen.getByRole('button', { name: /Merge to master/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Other ways to master' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /View pull request/ })).toBeNull()
  })
})

describe("the phone's “…” sheet", () => {
  const phoneBar = (over: Partial<ThreadEntry> = {}) => wrap(<EpicPhoneBar epic={epic(over)} projectId="proj_1" title="Billing Export" onBack={() => {}} />)

  it('has Open pull request under Merge where the project can open one', () => {
    phoneBar()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.getByRole('button', { name: /^Merge to master/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Open pull request into master/ }))
    expect(server.sent.propose).toEqual([{ target: { kind: 'epic', threadId: 'sess_billing', completes: false } }])
  })

  it('has only Merge where it cannot', () => {
    server.support = { ok: false, repo: 'acme/app', reason: 'gh-missing' }
    phoneBar()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.getByRole('button', { name: /^Merge to master/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Open pull request/ })).toBeNull()
  })

  it('holds the request’s lines in the merge’s place while one is open', () => {
    phoneBar({ pullRequest: request({ unpushed: 1 }) })
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.queryByRole('button', { name: /^Merge to master/ })).toBeNull()
    // Its base on GitHub is fixed while it is open, so the target is not offered for change.
    expect(screen.queryByRole('button', { name: /^Merges into/ })).toBeNull()
    expect(screen.getByRole('button', { name: /^View pull request/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /^Check now/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Update pull request/ }))
    expect(server.sent.update).toEqual([{ id: 'pr_1' }])
  })
})

/** The Complete card as the epic's chat renders it. */
function Card({ chat }: { chat: ThreadEntry }) {
  const actions = useEpicActions({ features: [] })
  return (
    <>
      <EpicCompleteCard projectId="proj_1" chat={chat} features={[]} actions={actions} />
      {actions.dialogs}
    </>
  )
}

describe('the Complete card', () => {
  const offered = (over: Partial<ThreadEntry> = {}) => epic({ closeOfferedAt: NOW, ...over })

  it('opens a request that completes the epic when it merges', () => {
    wrap(<Card chat={offered()} />)
    expect(screen.getByRole('button', { name: 'Complete epic' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open pull request…' }))
    expect(server.sent.propose).toEqual([{ target: { kind: 'epic', threadId: 'sess_billing', completes: true } }])
    act(() => server.answer.propose!(proposal()))
    fireEvent.click(screen.getByRole('button', { name: 'Push and open' }))
    expect((server.sent.open![0] as { target: unknown }).target).toEqual({ kind: 'epic', threadId: 'sess_billing', completes: true })
  })

  it('has only Complete where the project cannot open one', () => {
    server.support = { ok: false, repo: null, reason: 'no-remote' }
    wrap(<Card chat={offered()} />)
    expect(screen.getByRole('button', { name: 'Complete epic' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Open pull request…' })).toBeNull()
    expect(page()).toContain('Merges 3 features to master, then closes the epic.')
  })

  it('waits on its own request: no buttons, and the epic completes when it merges', () => {
    wrap(<Card chat={offered({ pullRequest: request({ completes: true }) })} />)
    expect(page()).toContain('Pull request #42 is open. The epic completes when it merges into master.')
    expect(screen.getByRole('link', { name: 'Pull request #42' }).getAttribute('href')).toBe('https://github.com/acme/app/pull/42')
    expect(screen.queryByRole('button', { name: 'Complete epic' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Open pull request…' })).toBeNull()
  })

  it('offers both again once that request closed without merging', () => {
    wrap(<Card chat={offered({ pullRequest: request({ completes: true, state: 'closed' }) })} />)
    expect(screen.getByRole('button', { name: 'Complete epic' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Open pull request…' })).toBeTruthy()
  })
})
