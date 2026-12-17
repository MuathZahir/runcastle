import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider, useToast } from '../src/lib/toast'
import { IconButton } from '../src/ui'
import { DropdownMenuItem } from '../src/ui/dropdown-menu'
import { PageTopbar } from '../src/ui/page'
import { FeatureStatusLine } from '../src/components/workspace/FeatureStatusLine'
import { HeaderAction } from '../src/components/workspace/HeaderAction'
import { MergeFeatureDialog } from '../src/components/MergeFeatureDialog'
import { EpicPullRequestButton, pullRequestTip, type EpicPullRequest } from '../src/components/EpicMainBar'
import { OpenPullRequestDialog } from '../src/components/pull-request/OpenPullRequestDialog'
import { IconMore, IconPullRequest, ProgressIcon } from '../src/icons'
import type { MergeSummary, NextAction } from '../src/lib/feature-ui'
import type { FeatureStatus } from '../src/lib/feature-ui/status-line'
import { applyStoredTheme } from '../src/lib/theme'
import { makeDeadEnd } from './project-switching/design-panel'
import { StatesPanel, stateFromAddress, writeState } from './epics-hold-work-kit'
import { FEATURE_PROPOSAL } from './pull-request-data'

/**
 * A feature with no epic, whose Merge lands on the project's base branch
 * (open-a-pull-request-instead-of-merging): Merge's caret holds "Open pull
 * request into main…", and while a request is open the bar says so and Merge
 * gives its place to the request's own button, as on an epic's bar.
 *
 * States: ?state=ready | pr-open | pr-behind | merged | closed | in-epic | no-github.
 */

applyStoredTheme()
makeDeadEnd()

type StateKey = 'ready' | 'pr-open' | 'pr-behind' | 'merged' | 'closed' | 'in-epic' | 'no-github'

const STATES: { key: StateKey; label: string; hint: string }[] = [
  {
    key: 'ready',
    label: 'Ready',
    hint: 'A feature with no epic. Merge still merges on this machine; its caret holds "Open pull request into main…". Click it to walk the flow.',
  },
  {
    key: 'pr-open',
    label: 'Request open',
    hint: 'The status names the request and Merge gives its place to "View pull request". The caret holds "Check now": press it and GitHub says it merged.',
  },
  {
    key: 'pr-behind',
    label: 'Request behind',
    hint: 'A commit landed after the request opened. Nothing is pushed without a click: the button becomes "Update pull request".',
  },
  { key: 'merged', label: 'Merged on GitHub', hint: 'The request merged: the feature is shipped, exactly as after a merge on this machine.' },
  {
    key: 'closed',
    label: 'Closed unmerged',
    hint: 'The request was closed on GitHub without merging: a line says so once, and Merge and its caret are back.',
  },
  {
    key: 'in-epic',
    label: 'Inside an epic',
    hint: 'This feature merges into its epic’s branch, not the base: plain Merge, no caret. The epic’s own bar offers the request.',
  },
  { key: 'no-github', label: 'No GitHub', hint: 'No GitHub remote, or gh is not signed in: plain Merge, as today.' },
]

const TITLE = 'Export as CSV'
const BRANCH = 'feature/export-as-csv'
const BASE = 'main'
const MERGE: NextAction = { label: 'Merge', kind: 'merge' }
const DRIVE: NextAction = { label: 'Start test drive', kind: 'testDriveStart' }

const summary = {
  headline: TITLE,
  rows: [
    { key: 'commits', label: 'Commits', value: '9 commits, 14 files', tone: 'ok' },
    { key: 'review', label: 'Review', value: 'Passed, 1 finding fixed', tone: 'ok' },
  ],
  warnings: [],
  next: 'Merges into main, then removes the worktree.',
} as unknown as MergeSummary

function Page() {
  const [state, setState] = useState<StateKey>(() => stateFromAddress(STATES))
  const [dialog, setDialog] = useState<'merge' | 'request' | null>(null)
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState<'updating' | 'checking' | null>(null)
  const toast = useToast()
  const go = (k: StateKey) => {
    setState(k)
    setDialog(null)
    setBusy(false)
    setChecking(null)
    writeState(k)
  }

  const pr: EpicPullRequest | null =
    state === 'pr-open' ? { number: 131, url: '#', unpushed: 0 } : state === 'pr-behind' ? { number: 131, url: '#', unpushed: 1 } : null
  const shipped = state === 'merged'
  const status: FeatureStatus = shipped
    ? { kind: 'merged', label: 'Merged' }
    : pr
      ? {
          kind: 'idle',
          label: pr.unpushed > 0 ? `Pull request #${pr.number} open · ${pr.unpushed} not pushed` : `Pull request #${pr.number} open`,
          why: `${pullRequestTip(pr, BRANCH, BASE)} The feature ships when it merges.`,
        }
      : { kind: 'needsYou', label: 'Ready to test', why: 'Test drive ▸ Export a long list' }
  // The request is the feature's state once it is open; the drive stays in reach.
  const offersRequest = state === 'ready' || state === 'closed'

  return (
    <div className="flex h-dvh flex-col bg-canvas p-4">
      <section className="flex min-h-0 flex-1 flex-col overflow-clip border border-border bg-canvas" aria-label={TITLE}>
        <PageTopbar
          crumbs={[{ label: TITLE, icon: <ProgressIcon state={shipped ? 'shipped' : 'active'} progress={1} size={14} label="" /> }]}
          status={<FeatureStatusLine status={status} />}
          actions={
            <>
              {!shipped && (
                <span className="mr-1 flex">
                  <HeaderAction action={DRIVE} busy={false} onAction={() => toast.push('The test drive would start')} />
                </span>
              )}
              {!shipped && !pr && (
                <HeaderAction
                  action={state === 'in-epic' ? { ...MERGE, hint: 'Merge into epic/reports' } : { ...MERGE, hint: `Merge into ${BASE}` }}
                  busy={false}
                  quiet
                  onAction={() => setDialog('merge')}
                  {...(offersRequest
                    ? {
                        menu: {
                          kind: 'merge' as const,
                          menuLabel: `Other ways to ${BASE}`,
                          items: (
                            <DropdownMenuItem icon={<IconPullRequest />} onSelect={() => setDialog('request')}>
                              Open pull request into {BASE}…
                            </DropdownMenuItem>
                          ),
                        },
                      }
                    : {})}
                />
              )}
              {pr && (
                <EpicPullRequestButton
                  pullRequest={pr}
                  busy={checking}
                  onView={() => toast.push('GitHub would open on pull request #131')}
                  onUpdate={() => {
                    setChecking('updating')
                    setTimeout(() => {
                      go('pr-open')
                      toast.push('Pushed 1 commit to pull request #131', 'success')
                    }, 1200)
                  }}
                  onCheck={() => {
                    setChecking('checking')
                    setTimeout(() => {
                      go('merged')
                      toast.push('Pull request #131 merged into main: Export as CSV is shipped', 'success')
                    }, 1200)
                  }}
                />
              )}
              <IconButton label="More" icon={<IconMore />} />
            </>
          }
        />
        <div className="flex min-h-0 flex-1 flex-col justify-end gap-3 p-4">
          {state === 'closed' && (
            <p className="m-0 text-sm text-text-secondary" role="status">
              Pull request #131 was closed on GitHub without merging. Nothing landed on {BASE}; you can merge here or open a new one.
            </p>
          )}
          <div className="rounded-md bg-surface p-4 font-mono text-sm text-text-tertiary ring-1 ring-inset ring-border">
            <p className="m-0">
              ●{' '}
              {shipped
                ? 'Pull request #131 merged into main. The feature is shipped and its folder is removed.'
                : pr
                  ? 'Pull request #131 is open. I’ll see it when it merges.'
                  : 'Ready for you to drive. Lists now export as CSV from the list’s menu.'}
            </p>
            <p className="m-0 mt-4">&gt; ▏</p>
          </div>
        </div>
      </section>

      {dialog === 'merge' && (
        <MergeFeatureDialog
          title={TITLE}
          branch={BRANCH}
          base={state === 'in-epic' ? 'epic/reports' : BASE}
          summary={summary}
          busy={false}
          onConfirm={() => {
            go('merged')
            toast.push('Merged into main on this machine — nothing was pushed', 'success')
          }}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog === 'request' && (
        <OpenPullRequestDialog
          proposal={FEATURE_PROPOSAL}
          mediaDefault
          busy={busy}
          {...(busy ? { step: 'Pushing the branch…' } : {})}
          onOpen={() => {
            setBusy(true)
            setTimeout(() => {
              go('pr-open')
              toast.push('Pull request #131 opened', 'success')
            }, 1400)
          }}
          onCancel={() => setDialog(null)}
        />
      )}
      <StatesPanel states={STATES} state={state} onPick={go} />
    </div>
  )
}

const rootEl = document.getElementById('root')
if (!rootEl) throw new Error('#root not found')
createRoot(rootEl).render(
  <StrictMode>
    <TooltipProvider>
      <ToastProvider>
        <Page />
      </ToastProvider>
    </TooltipProvider>
  </StrictMode>,
)
