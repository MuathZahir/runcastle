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
import { makeDeadEnd } from './design-panel-kit'
import { DesignBar } from './calm-design-bar'
import { STATES, type StateKey } from './finished-summary-data'

/**
 * A finished feature's one summary (a-finished-feature-tells-you-what-matters-in-one-summary):
 * the lead's chat at ready, the review page it opens, and a feature that merged
 * itself. The thread, the summary card, the package card and the page are the
 * real components on made-up data. One state per `?state=`. A dead end: links,
 * "Drive this" and downloads do nothing here.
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

/** The lead's chat around the summary: the go-ahead, the work, then the one card (with the review's package when one ran). */
function thread(key: StateKey): ThreadItem[] {
  const view = STATES[key]
  const start: ThreadItem[] = [
    { kind: 'user', id: 'u1', text: 'Go ahead and build it.' },
    {
      kind: 'work',
      id: 'w1',
      seconds: 1600,
      steps: [{ kind: 'tools', id: 't1', calls: [{ id: 'c1', kind: 'other', title: 'declare_ready', status: 'completed' }] }],
    },
  ]
  const ticket = view.pack ? { ticketId: view.pack.ticketId } : {}
  const summary: ThreadItem[] = view.summary ? [{ kind: 'feature_summary', id: 's1', summary: view.summary, ...ticket }] : []
  // A package no summary closes (a review mid-feature, or an older feature) is its own card.
  const pack: ThreadItem[] = view.pack && !view.summary ? [{ kind: 'review_package', id: 'p1', ticketId: view.pack.ticketId }] : []
  const merged: ThreadItem[] = view.merged
    ? [{ kind: 'notice', id: 'n1', text: 'Runcastle merged this into main as 4f1c2a9e0b7d. To undo it: git revert -m 1 4f1c2a9e0b7d3c5a8e6f1b2d9c0a7e4f3b2d1c6a' }]
    : []
  return [...start, ...pack, ...summary, ...merged]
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

  // An opened state is reached the way a person reaches it: a click on the package card.
  useEffect(() => {
    if (!view.open) return
    const timer = setTimeout(() => {
      const cards = document.querySelectorAll<HTMLElement>('[aria-label="Open the review package"]')
      cards[cards.length - 1]?.click()
    }, 200)
    return () => clearTimeout(timer)
  }, [state, view.open])

  return (
    <div className="flex h-dvh flex-col bg-canvas">
      {/* Above the opened page's window, which covers everything else. */}
      <div style={{ position: 'relative', zIndex: 1000 }}>
        <DesignBar
          states={keys.map((key) => ({ key, label: STATES[key].label }))}
          state={state}
          onPick={pick}
          hint={view.hint}
        />
      </div>
      <section className="m-2 flex min-h-0 flex-1 flex-col overflow-clip rounded-lg border border-border bg-canvas" aria-label="Feature chat">
        <PageTopbar crumbs={[{ label: 'Notes app', icon: <IconCube /> }, { label: 'Export notes as PDF' }]} trail />
        <div className="relative flex min-h-0 flex-1 flex-col bg-surface">
          <ChatThread
            key={state}
            items={thread(state)}
            state="idle"
            footer={<Composer value={draft} onChange={setDraft} commands={[]} files={[]} state="idle" onSend={() => setDraft('')} attachments={[]} placeholder="Reply to the lead" />}
          />
        </div>
      </section>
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
