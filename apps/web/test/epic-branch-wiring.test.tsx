// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ThreadEntry } from '../src/lib/chat-thread'

/**
 * The epic's branch wired to the server (an-epic-has-its-own-branch decisions
 * 3, 8, 9, 13): the bar's Merge to main and its refusal card, Complete's
 * refusal, Archive and Unarchive through their mutations, and the All epics
 * page's Archived tab over the real hook.
 */

/** Each mutation the components ask for: what it was sent, and a way to answer it as the server would. */
const server = vi.hoisted(() => ({
  sent: {} as Record<string, unknown[]>,
  /** What each query answers, by name; undefined while in flight. */
  data: {} as Record<string, unknown>,
  /** The inputs each enabled query was read with. */
  read: {} as Record<string, unknown[]>,
  answer: {} as Record<string, (result: unknown) => void>,
  fail: {} as Record<string, (message: string) => void>,
  /** What `pullRequest.support` answers: these tests are of a project that cannot open requests. */
  support: { ok: false, repo: null, reason: 'no-remote' } as { ok: boolean; repo: string | null; reason: string | null },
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
  const query =
    (name: string) =>
    (input: unknown, opts: { enabled?: boolean } = {}) => {
      if (opts.enabled === false) return { data: undefined, isError: false }
      ;(server.read[name] ??= []).push(input)
      return { data: server.data[name], isError: false }
    }
  const invalidate = { invalidate: () => Promise.resolve() }
  return {
    trpc: {
      useUtils: () => ({ thread: { list: invalidate, export: { fetch: vi.fn() } }, feature: { list: invalidate } }),
      project: { branches: { useQuery: query('branches') } },
      thread: {
        targetCarried: { useQuery: query('targetCarried') },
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

import { EpicMerge, EpicPhoneBar, EpicTarget, askEpicWords } from '../src/components/project/EpicMerge'
import { useEpicActions } from '../src/components/epic-actions'
import { ConversationsPage } from '../src/components/project/ConversationsPage'
import { ToastProvider } from '../src/lib/toast'
import { TooltipProvider } from '../src/ui/tooltip'
import { readDraft, writeDraft } from '../src/lib/drafts'
import { setEpicRefusal } from '../src/lib/epic-refusals'
import { epicBaseOf, epicsFrom } from '../src/lib/feature-ui/epics'
import { threadIsActive } from '../src/lib/sidebar-threads'
import type { FeatureListItem } from '../src/lib/api'

const NOW = new Date(2026, 10, 28, 12, 0, 0).getTime()
const DAY = 24 * 3_600_000

const epic = (over: Partial<ThreadEntry> = {}): ThreadEntry => ({
  id: 'sess_billing',
  title: 'Billing Export',
  role: 'project',
  state: 'idle',
  createdAt: NOW - 3 * DAY,
  updatedAt: NOW - DAY,
  runtime: 'claude-code',
  need: null,
  epicNamed: true,
  epicBranch: 'epic/billing-export',
  baseBranch: 'main',
  featuresOffMain: 3,
  notesOffMain: true,
  ...over,
})

const wrap = (node: ReactNode) =>
  render(
    <TooltipProvider>
      <ToastProvider>{node}</ToastProvider>
    </TooltipProvider>,
  )

/** The toasts on screen, by their words. */
const toasts = () => document.body.textContent ?? ''

beforeEach(() => {
  for (const k of Object.keys(server.sent)) delete server.sent[k]
  for (const k of Object.keys(server.read)) delete server.read[k]
  for (const k of Object.keys(server.data)) delete server.data[k]
  server.data.branches = { current: 'dev', detected: 'main', branches: ['main', 'dev', 'release', 'epic/billing-export'], remoteBranches: [] }
})
afterEach(() => {
  cleanup()
  setEpicRefusal('sess_billing', null)
  writeDraft('sess_billing', '', true)
})

describe("the epic's Merge to main on a phone (merge-from-the-phone decision 2)", () => {
  const phoneBar = (over: Partial<ThreadEntry> = {}) => wrap(<EpicPhoneBar epic={epic(over)} projectId="proj_1" title="Billing Export" onBack={() => {}} />)

  it('is a line of the “…” sheet that merges, and says what reached main', () => {
    phoneBar()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    fireEvent.click(screen.getByRole('button', { name: /^Merge to main/ }))
    expect(server.sent.mergeToMain).toEqual([{ threadId: 'sess_billing' }])
    act(() => server.answer.mergeToMain!({ ok: true, merged: true, target: 'main', sha: 'abc' }))
    expect(toasts()).toContain('3 features merged to main')
  })

  it('shows a refusal under the bar, with Ask the epic on a conflict', () => {
    phoneBar()
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    fireEvent.click(screen.getByRole('button', { name: /^Merge to main/ }))
    const message = 'main has moved and conflicts with this epic. Ask the epic to bring main in.'
    act(() => server.answer.mergeToMain!({ ok: false, kind: 'conflict', target: 'main', files: ['src/billing.ts'], message }))
    expect(screen.getByRole('alert').textContent).toContain(message)
    fireEvent.click(screen.getByRole('button', { name: 'Ask the epic' }))
    expect(readDraft('sess_billing')).toBe(askEpicWords(['src/billing.ts'], 'main'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('has no Merge line when main already holds everything, only where it merges', () => {
    phoneBar({ featuresOffMain: 0, notesOffMain: false })
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.queryByRole('button', { name: /^Merge to main/ })).toBeNull()
    expect(screen.getByRole('button', { name: /^Merges into main/ })).toBeTruthy()
  })

  it('names the real target, and changes it through a sheet of branches and a confirm (an-epic-names-its-real-target decision 5)', () => {
    server.data.targetCarried = { from: 'dev', carried: 12 }
    phoneBar({ baseBranch: 'dev' })
    fireEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.getByRole('button', { name: /^Merge to dev/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Merges into dev/ }))
    // The epic's own branch is not a place it can merge into.
    expect(screen.queryByRole('button', { name: /epic\/billing-export/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^release/ }))
    expect(document.body.textContent).toContain('12 commits from dev that release lacks come along.')
    fireEvent.click(screen.getByRole('button', { name: 'Change to release' }))
    expect(server.sent.setTarget).toEqual([{ threadId: 'sess_billing', branch: 'release' }])
  })
})

describe("the epic bar's Merge to main", () => {
  it('merges the epic, says Merging while it runs, and says what reached main', () => {
    wrap(<EpicMerge epic={epic()} projectId="proj_1" />)
    fireEvent.click(screen.getByRole('button', { name: /Merge to main/ }))
    expect(server.sent.mergeToMain).toEqual([{ threadId: 'sess_billing' }])
    expect(screen.getByRole('button', { name: /Merging/ })).toBeTruthy()
    act(() => server.answer.mergeToMain!({ ok: true, merged: true, target: 'main', sha: 'abc' }))
    expect(screen.queryByRole('button', { name: /Merging/ })).toBeNull()
    expect(toasts()).toContain('3 features merged to main')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('names the uncommitted files a dirty checkout holds, in the server’s words', () => {
    wrap(<EpicMerge epic={epic()} projectId="proj_1" />)
    fireEvent.click(screen.getByRole('button', { name: /Merge to main/ }))
    const message = '2 uncommitted file(s) in your checkout the merge would touch: src/a.ts, src/b.ts. Commit or discard them first.'
    act(() => server.answer.mergeToMain!({ ok: false, kind: 'dirty', target: 'main', files: ['src/a.ts', 'src/b.ts'], message }))
    const card = screen.getByRole('alert')
    expect(card.textContent).toContain(message)
    // Only a conflict is the epic's to fix.
    expect(screen.queryByRole('button', { name: 'Ask the epic' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('on a conflict, Ask the epic puts the ask in the epic’s composer and the card goes', () => {
    wrap(<EpicMerge epic={epic()} projectId="proj_1" />)
    fireEvent.click(screen.getByRole('button', { name: /Merge to main/ }))
    const message = 'main has moved and conflicts with this epic. Ask the epic to bring main in.'
    act(() => server.answer.mergeToMain!({ ok: false, kind: 'conflict', target: 'main', files: ['src/billing.ts'], message }))
    expect(screen.getByRole('alert').textContent).toContain(message)
    fireEvent.click(screen.getByRole('button', { name: 'Ask the epic' }))
    expect(readDraft('sess_billing')).toBe(askEpicWords(['src/billing.ts'], 'main'))
    expect(readDraft('sess_billing')).toContain('bring main into the epic’s branch')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('says a drive holding the slot in a toast', () => {
    wrap(<EpicMerge epic={epic()} projectId="proj_1" />)
    fireEvent.click(screen.getByRole('button', { name: /Merge to main/ }))
    act(() => server.fail.mergeToMain!('A test drive holds the slot. Stop it first.'))
    expect(toasts()).toContain('A test drive holds the slot')
    expect(screen.getByRole('button', { name: /Merge to main/ })).toBeTruthy()
  })

  it('has no button once everything is on main', () => {
    wrap(<EpicMerge epic={epic({ featuresOffMain: 0, notesOffMain: false })} projectId="proj_1" />)
    expect(screen.queryByRole('button', { name: /Merge to main/ })).toBeNull()
  })
})

describe("the epic bar's target menu (an-epic-names-its-real-target)", () => {
  const bar = (over: Partial<ThreadEntry> = {}) => wrap(<EpicTarget epic={epic({ baseBranch: 'main', ...over })} projectId="proj_1" />)

  it('names the target in the status, and asks once with the count before changing it', () => {
    server.data.targetCarried = { from: 'main', carried: 12 }
    bar()
    fireEvent.click(screen.getByRole('button', { name: /3 not on main/ }))
    expect(screen.queryByRole('option', { name: /epic\/billing-export/ })).toBeNull()
    fireEvent.click(screen.getByRole('option', { name: /^dev/ }))
    expect(server.read.targetCarried).toContainEqual({ threadId: 'sess_billing', branch: 'dev' })
    const confirm = screen.getByRole('dialog', { name: 'Merge into dev from now on?' })
    expect(confirm.textContent).toContain('12 commits from main that dev lacks come along.')
    fireEvent.click(screen.getByRole('button', { name: 'Change to dev' }))
    expect(server.sent.setTarget).toEqual([{ threadId: 'sess_billing', branch: 'dev' }])
    act(() => server.answer.setTarget!({ target: 'dev', changed: true }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('leaves the count out when nothing comes along, and Cancel changes nothing', () => {
    server.data.targetCarried = { from: 'main', carried: 0 }
    bar()
    fireEvent.click(screen.getByRole('button', { name: /3 not on main/ }))
    fireEvent.click(screen.getByRole('option', { name: /^release/ }))
    expect(screen.getByRole('dialog').textContent).not.toContain('come along')
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(server.sent.setTarget).toBeUndefined()
  })

  it('says a deleted target is gone, offers no Merge, and still picks another (decision 8)', () => {
    server.data.targetCarried = { from: 'old', carried: null }
    wrap(
      <>
        <EpicTarget epic={epic({ baseBranch: 'old', baseBranchGone: true })} projectId="proj_1" />
        <EpicMerge epic={epic({ baseBranch: 'old', baseBranchGone: true })} projectId="proj_1" />
      </>,
    )
    expect(screen.queryByRole('button', { name: /Merge to/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /old is gone/ }))
    fireEvent.click(screen.getByRole('option', { name: /^dev/ }))
    const confirm = screen.getByRole('dialog')
    expect(confirm.textContent).not.toContain('come along')
    expect((screen.getByRole('button', { name: 'Change to dev' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('is read only while a pull request is open: the status names the request, not a menu', () => {
    bar({
      pullRequest: { id: 'pr_1', number: 7, url: 'https://github.com/acme/billing/pull/7', state: 'open', base: 'main', unpushed: 0, completes: false, mediaUrl: null },
    })
    expect(screen.queryByRole('button', { name: /3 not on main/ })).toBeNull()
    expect(screen.getAllByRole('status').map((s) => s.textContent).join(' ')).toContain('Pull request #7')
  })

  it('is off while the epic merges (decision 10)', () => {
    bar({ busy: { kind: 'merging', step: 'Merging…' } })
    expect((screen.getByRole('button', { name: /3 not on main/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('merges to the real target and says so', () => {
    wrap(<EpicMerge epic={epic({ baseBranch: 'dev' })} projectId="proj_1" />)
    fireEvent.click(screen.getByRole('button', { name: /Merge to dev/ }))
    act(() => server.answer.mergeToMain!({ ok: true, merged: true, target: 'dev', sha: 'abc' }))
    expect(toasts()).toContain('3 features merged to dev')
  })
})

/** The hook as a surface uses it, its API handed to the test. */
function Actions({ onArchived, onApi, children }: { onArchived?: (ids: string[]) => void; onApi: (a: ReturnType<typeof useEpicActions>) => void; children?: ReactNode }) {
  const api = useEpicActions({ features: [], ...(onArchived ? { onArchived } : {}) })
  onApi(api)
  return (
    <>
      {children}
      {api.dialogs}
    </>
  )
}

const select = (actions: ReturnType<typeof useEpicActions>, t: ThreadEntry, key: string) =>
  act(() => actions.menuFor(t).find((a) => a.key === key)!.onSelect({ current: null }))

describe("an epic's Complete, Archive and Unarchive", () => {
  let api: ReturnType<typeof useEpicActions>
  const onApi = (a: ReturnType<typeof useEpicActions>) => (api = a)

  it('archives through the server, then leaves the archived epic’s page', () => {
    const onArchived = vi.fn()
    wrap(<Actions onApi={onApi} onArchived={onArchived} />)
    select(api, epic(), 'archive')
    expect(server.sent.archive).toEqual([{ threadIds: ['sess_billing'] }])
    expect(onArchived).not.toHaveBeenCalled()
    act(() => server.answer.archive!({ archived: ['sess_billing'] }))
    expect(onArchived).toHaveBeenCalledWith(['sess_billing'])
    expect(toasts()).toContain('Epic archived')
    expect(toasts()).not.toContain('comes with the server change')
  })

  it('unarchives an archived epic, the one thing its menu offers', () => {
    wrap(<Actions onApi={onApi} />)
    const archived = epic({ archivedAt: NOW - DAY })
    expect(api.menuFor(archived).map((a) => a.key)).toEqual(['rename', 'look', 'export', 'unarchive'])
    select(api, archived, 'unarchive')
    expect(server.sent.unarchive).toEqual([{ threadIds: ['sess_billing'] }])
  })

  it('completes through the server; a refused merge says why in a toast when the epic is not in front', () => {
    wrap(<Actions onApi={onApi} />)
    select(api, epic(), 'complete')
    expect(server.sent.complete).toEqual([{ threadIds: ['sess_billing'] }])
    const message = "The epic's folder has 1 uncommitted file(s): notes.md. Ask the epic to commit them first."
    act(() => server.answer.complete!({ ok: false, kind: 'dirty', target: '', files: ['notes.md'], message, threadId: 'sess_billing', completed: [] }))
    expect(toasts()).toContain(message)
  })

  it('a refused Complete shows on the bar’s card when the epic is in front, not in a toast', () => {
    wrap(
      <Actions onApi={onApi}>
        <EpicMerge epic={epic()} projectId="proj_1" />
      </Actions>,
    )
    select(api, epic(), 'complete')
    const message = 'main has moved and conflicts with this epic. Ask the epic to bring main in.'
    act(() => server.answer.complete!({ ok: false, kind: 'conflict', target: 'main', files: ['a.ts'], message, threadId: 'sess_billing', completed: [] }))
    const card = screen.getByRole('alert')
    expect(card.textContent).toContain(message)
    // The words are the card's alone: no toast repeats them.
    expect(document.body.textContent!.split(message).length - 1).toBe(1)
    expect(screen.getByRole('button', { name: 'Ask the epic' })).toBeTruthy()
  })

  it('says a completed epic is done', () => {
    wrap(<Actions onApi={onApi} />)
    select(api, epic(), 'complete')
    act(() => server.answer.complete!({ ok: true, completed: ['sess_billing'] }))
    expect(toasts()).toContain('Epic completed')
  })
})

/** All epics as ProjectWorkspace wires it: the page over the hook. */
function AllEpics({ threads }: { threads: ThreadEntry[] }) {
  const actions = useEpicActions({ features: [] })
  const [shown] = useState(threads)
  return (
    <>
      <ConversationsPage threads={shown} onOpen={() => {}} actionsFor={actions.menuFor} blockedFor={actions.blockedFor} bulk={actions.bulk} now={NOW} />
      {actions.dialogs}
    </>
  )
}

describe('All epics → Archived', () => {
  const threads = [
    epic({ id: 'e_open', title: 'Open one' }),
    epic({ id: 'e_done', title: 'Done one', closedAt: NOW - 2 * DAY }),
    epic({ id: 'e_arch', title: 'Shelved one', archivedAt: NOW - DAY }),
  ]

  it('counts each tab from closedAt and archivedAt, and lists the archived epic on Archived alone', () => {
    wrap(<AllEpics threads={threads} />)
    expect(screen.getByRole('radio', { name: /Open\s*1/ })).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Completed\s*1/ })).toBeTruthy()
    expect(screen.getByRole('radio', { name: /Archived\s*1/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Shelved one' })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: /Archived/ }))
    expect(screen.getByRole('button', { name: 'Shelved one' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Open one' })).toBeNull()
  })

  it('unarchives the ticked ones through the server', () => {
    wrap(<AllEpics threads={threads} />)
    fireEvent.click(screen.getByRole('radio', { name: /Archived/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tick Shelved one' }))
    fireEvent.click(screen.getByRole('button', { name: 'Unarchive 1' }))
    expect(server.sent.unarchive).toEqual([{ threadIds: ['e_arch'] }])
  })

  it('archives and completes several open epics through the server', () => {
    const many = [epic({ id: 'e1', title: 'One' }), epic({ id: 'e2', title: 'Two' }), threads[2]!]
    wrap(<AllEpics threads={many} />)
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tick One' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tick Two' }))
    fireEvent.click(screen.getByRole('button', { name: 'Archive 2' }))
    expect(server.sent.archive).toEqual([{ threadIds: ['e1', 'e2'] }])
    fireEvent.click(screen.getByRole('button', { name: 'Select' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tick One' }))
    fireEvent.click(screen.getByRole('button', { name: 'Complete 1' }))
    expect(server.sent.complete).toEqual([{ threadIds: ['e1'] }])
  })
})

describe('the epic branch in the sidebar and on a feature', () => {
  const feature = (over: Partial<FeatureListItem>): FeatureListItem => ({ id: 'f1', chatId: 'sess_billing', ...over }) as FeatureListItem

  it("carries the server's off-main count to the sidebar's epic card", () => {
    const { epics } = epicsFrom([epic({ featuresOffMain: 2 })], [], () => true)
    expect(epics[0]!.offMain).toBe(2)
  })

  it('leaves an archived epic out of the sidebar, even in front', () => {
    const at = { current: 'sess_billing', features: [], now: NOW }
    expect(threadIsActive(epic(), at)).toBe(true)
    expect(threadIsActive(epic({ archivedAt: NOW - DAY }), at)).toBe(false)
  })

  it("names the epic's branch as a feature's merge target only when it is the feature's base", () => {
    const chats = [epic()]
    expect(epicBaseOf(feature({ baseBranch: 'epic/billing-export' }), chats)).toBe('epic/billing-export')
    // Started before the epic had a branch: it merges into main.
    expect(epicBaseOf(feature({ baseBranch: 'main' }), chats)).toBeNull()
    expect(epicBaseOf(feature({ chatId: null, baseBranch: 'epic/billing-export' }), chats)).toBeNull()
  })
})
