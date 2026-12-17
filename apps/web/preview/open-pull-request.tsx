import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider, useToast } from '../src/lib/toast'
import { OpenPullRequestDialog, type PullRequestProposal } from '../src/components/pull-request/OpenPullRequestDialog'
import { applyStoredTheme } from '../src/lib/theme'
import { makeDeadEnd } from './project-switching/design-panel'
import { StatesPanel, stateFromAddress, writeState } from './epics-hold-work-kit'
import { EPIC_PROPOSAL, FEATURE_PROPOSAL, PLAIN_PROPOSAL } from './pull-request-data'

/**
 * The "Open pull request" dialog (open-a-pull-request-instead-of-merging):
 * what would be sent, before anything is pushed. It opens from Merge's caret
 * on an epic's bar or a feature's, and from the Complete card.
 *
 * States: ?state=feature | epic | first-time | no-pictures | opening | failed.
 */

applyStoredTheme()
makeDeadEnd()

type StateKey = 'feature' | 'epic' | 'first-time' | 'no-pictures' | 'opening' | 'failed'

const STATES: {
  key: StateKey
  label: string
  hint: string
  proposal: PullRequestProposal
  media?: boolean
  busy?: boolean
  error?: string
}[] = [
  {
    key: 'feature',
    label: 'A feature',
    hint: 'A feature with no epic: what it does, how it was checked with the review’s screenshots, the walkthrough link, what the review found and fixed, the credit line. Preview shows it as GitHub will; Edit is the text.',
    proposal: FEATURE_PROPOSAL,
  },
  {
    key: 'epic',
    label: 'An epic',
    hint: 'An epic sending three features: the list, then a section per feature with its verdict and two screenshots; the rest of each review is in a closed fold-out.',
    proposal: EPIC_PROPOSAL,
  },
  {
    key: 'first-time',
    label: 'First time',
    hint: 'The remote has no media branch yet: the pictures are off until you tick the box, which says what it adds to your repo. The preview follows the box.',
    proposal: { ...FEATURE_PROPOSAL, firstMedia: true },
    media: false,
  },
  {
    key: 'no-pictures',
    label: 'No pictures',
    hint: 'The review read the diff and took no pictures: no media choice. The base here is master.',
    proposal: PLAIN_PROPOSAL,
  },
  {
    key: 'opening',
    label: 'Opening',
    hint: 'Pressed: the button names the step (pushing the pictures, pushing the branch, opening the request).',
    proposal: FEATURE_PROPOSAL,
    busy: true,
  },
  {
    key: 'failed',
    label: 'Failed',
    hint: 'The push was refused: the reason in git’s own words, the text kept, the button ready to try again.',
    proposal: FEATURE_PROPOSAL,
    error: 'The push was refused: the remote has commits this branch does not. Bring main in first, then open the pull request again.',
  },
]

function Page() {
  const [state, setState] = useState<StateKey>(() => stateFromAddress(STATES))
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const s = STATES.find((x) => x.key === state)!
  return (
    <div className="h-dvh bg-canvas">
      <OpenPullRequestDialog
        key={state}
        proposal={s.proposal}
        mediaDefault={s.media ?? true}
        busy={s.busy ?? busy}
        {...(s.busy ? { step: 'Pushing the branch…' } : {})}
        {...(s.error ? { error: s.error } : {})}
        onOpen={() => {
          setBusy(true)
          setTimeout(() => {
            setBusy(false)
            toast.push('Pull request #128 opened', 'success')
          }, 1400)
        }}
        onCancel={() => toast.push('The dialog would close')}
      />
      <StatesPanel
        states={STATES}
        state={state}
        onPick={(k) => {
          setState(k)
          setBusy(false)
          writeState(k)
        }}
      />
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
