import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { applyStoredTheme } from '../src/lib/theme'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { DesignBar, killLinks } from './calm-design-bar'
import { PICTURES } from './docs-pictures'

/**
 * The runcastle.dev/docs pictures, live (the-site-s-and-readme-s-pictures-show-today-s-app):
 * each one as docs-pages.tsx renders it for the site, at its width, with the
 * caption the page puts under it. The first three replace pictures of screens
 * that are gone; the rest are the same pictures in today's look.
 *
 * States: ?state=plan | round | models | wizard | design | review | drive | orchestrator | notes.
 */

applyStoredTheme()
installSilentEventSource()
killLinks()

type Key = keyof typeof PICTURES & string

const STATES: { key: Key; label: string; hint: string }[] = [
  { key: 'plan', label: 'Plan (new)', hint: 'Docs → Features, “Planning”: the agent says what it will build and what it decided without you, then starts.' },
  { key: 'round', label: 'Workers (new)', hint: 'Docs → Features, “Build”: the lead’s card of the two workers it started.' },
  { key: 'models', label: 'Models (new)', hint: 'Docs → Get started: Settings → Models with today’s five kinds of work.' },
  { key: 'wizard', label: 'Wizard', hint: 'Docs → Get started: first run, connect a coding agent.' },
  { key: 'design', label: 'Design', hint: 'Docs → Features: a design waiting for Approve.' },
  { key: 'review', label: 'Review', hint: 'Docs → Features: the review package card.' },
  { key: 'drive', label: 'Drive', hint: 'Docs → Features: a test drive with one note.' },
  { key: 'orchestrator', label: 'Orchestrator', hint: 'Docs → Orchestrator: checking an idea against what is built.' },
  { key: 'notes', label: 'Notes', hint: 'Docs → Orchestrator: open notes waiting for triage.' },
]

const params = new URLSearchParams(location.search)
const pick = (): Key => STATES.find((s) => s.key === params.get('state'))?.key ?? 'plan'

function Page() {
  const [state, setState] = useState<Key>(pick)
  useDesignReport(state, {})
  const go = (k: Key) => {
    setState(k)
    history.replaceState(null, '', `?state=${k}`)
  }
  const pic = PICTURES[state]!
  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <DesignBar states={STATES} state={state} onPick={go} hint={STATES.find((s) => s.key === state)!.hint} />
      <div className="flex flex-1 justify-center px-6 py-12">
        <figure className="m-0 flex w-full flex-col gap-3" style={{ maxWidth: pic.width }}>
          <div className="text-left text-base text-text">{pic.el}</div>
          <figcaption className="text-center text-sm text-text-tertiary">{pic.caption}</figcaption>
        </figure>
      </div>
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
