import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { PageTopbar } from '../src/ui/page'
import { applyStoredTheme } from '../src/lib/theme'
import { ChatThread } from '../src/components/chat/thread/ChatThread'
import { Composer } from '../src/components/chat/thread/Composer'
import { IconCube } from '../src/icons'
import type { ThreadItem } from '../src/lib/chat-thread'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { DesignPanel, makeDeadEnd } from './design-panel-kit'
import { STATES, type StateKey } from './review-package-data'

/**
 * A review package in a feature lead's chat, and the page it opens
 * (ready-hands-you-what-to-test). The thread, card, page and call rows are the
 * real components, reading a made-up pass from a faked route. One state per
 * `?state=`. A dead end on purpose: there is no video behind the walkthrough,
 * and "Drive this", links and downloads do nothing here.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

const keys = Object.keys(STATES) as StateKey[]
const initial = keys.find((k) => k === new URLSearchParams(location.search).get('state')) ?? 'ready'

let current = STATES[initial].pack
const realFetch = window.fetch.bind(window)
window.fetch = (input, init) => {
  const url = String(input)
  if (url.includes('/package.json')) return Promise.resolve(Response.json(current))
  if (url.includes('/api/reviews/')) return Promise.resolve(Response.json([]))
  return realFetch(input, init)
}

/** The lead's chat around the package: the review's handback, the fix, and the ready message the package now ends. */
function thread(ready: boolean, ticketId: string): ThreadItem[] {
  const handback: ThreadItem[] = [
    { kind: 'user', id: 'u1', text: 'Go ahead and build it.' },
    {
      kind: 'work',
      id: 'w1',
      seconds: 1260,
      steps: [{ kind: 'tools', id: 't1', calls: [{ id: 'c1', kind: 'other', title: 'start_review', status: 'completed' }] }],
    },
    { kind: 'review_package', id: 'p1', ticketId, older: ready },
  ]
  if (!ready) {
    return [
      ...handback,
      { kind: 'agent', id: 'a1', text: 'The review found one defect: a long table runs past the page edge at A5. Fixing it now.', model: 'Opus 5.5' },
    ]
  }
  return [
    ...handback,
    { kind: 'agent', id: 'a1', text: 'The review found one defect: a long table runs past the page edge at A5. Fixing it now.', model: 'Opus 5.5' },
    {
      kind: 'work',
      id: 'w2',
      seconds: 340,
      steps: [{ kind: 'tools', id: 't2', calls: [{ id: 'c2', kind: 'other', title: 'declare_ready', status: 'completed' }] }],
    },
    {
      kind: 'agent',
      id: 'a2',
      text: 'Export notes as PDF is ready to test, with the A5 fix in. I prepared four scenarios, one per state worth checking; Test drive opens the first. Exporting from the notes list is one click from the opening screen, so it has none.',
      model: 'Opus 5.5',
    },
    { kind: 'review_package', id: 'p2', ticketId },
  ]
}

const client = new QueryClient()

function Page() {
  const [state, setState] = useState<StateKey>(initial)
  const [draft, setDraft] = useState('')
  const view = STATES[state]
  current = view.pack
  useDesignReport(state)

  const pick = (k: StateKey) => {
    current = STATES[k].pack
    client.clear()
    history.replaceState(null, '', `${location.pathname}?state=${k}`)
    setState(k)
  }

  // An opened state is reached the way a person reaches it: a click on the newest card.
  useEffect(() => {
    if (!view.open) return
    const timer = setTimeout(() => {
      const cards = document.querySelectorAll<HTMLElement>('[aria-label="Open the review package"]')
      cards[cards.length - 1]?.click()
    }, 200)
    return () => clearTimeout(timer)
  }, [state, view.open])

  return (
    <div className="flex h-dvh flex-col bg-canvas p-2">
      <section className="flex min-h-0 flex-1 flex-col overflow-clip rounded-lg border border-border-subtle bg-canvas" aria-label="Feature chat">
        <PageTopbar crumbs={[{ label: 'Notes app', icon: <IconCube /> }, { label: 'Export notes as PDF' }]} trail />
        <div className="relative flex min-h-0 flex-1 flex-col bg-surface">
          <ChatThread
            key={state}
            items={thread(view.ready, view.pack.ticketId)}
            state="idle"
            footer={<Composer value={draft} onChange={setDraft} commands={[]} files={[]} state="idle" onSend={() => setDraft('')} attachments={[]} placeholder="Reply to the lead" />}
          />
        </div>
      </section>
      <DesignPanel states={keys.map((key) => ({ key, label: STATES[key].label, hint: STATES[key].hint }))} state={state} onPick={pick} />
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={client}>
      <TooltipProvider>
        <ToastProvider>
          <Page />
        </ToastProvider>
      </TooltipProvider>
    </QueryClientProvider>
  </StrictMode>,
)
