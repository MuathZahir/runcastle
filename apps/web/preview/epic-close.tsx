import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import type { ThreadItem } from '../src/lib/chat-thread'
import { ChatThread } from '../src/components/chat/thread/ChatThread'
import { Composer } from '../src/components/chat/thread/Composer'
import { EpicCompleteOffer, EpicClosedLine } from '../src/components/chat/thread/EpicClose'
import { EpicGlyph } from '../src/components/SidebarEpics'
import { applyStoredTheme } from '../src/lib/theme'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { makeDeadEnd } from './project-switching/design-panel'
import { StatesPanel, stateFromAddress, writeState } from './epics-hold-work-kit'

/**
 * An epic's chat once its work is done (docs/features/close-and-delete-epics
 * decisions 8, 10): the close offer runcastle draws at the end of the chat
 * after the last merge, and the line a closed epic shows above its composer.
 * Close epic, Not now, Reopen and sending all work here.
 *
 * States: ?state=offer | offer-drafts | closed.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

type StateKey = 'offer' | 'offer-drafts' | 'closed'

const now = Date.now()
const HOUR = 3_600_000
const DAY = 24 * HOUR

/** The epic this chat is, as the sidebar draws it. */
const EPIC = { title: 'Billing Export', color: 'amber', icon: 'credit-card' } as const

/** Its last three merges, newest first. */
const RECENT = [
  { title: 'Invoice PDF branding', mergedAt: now - 2 * HOUR },
  { title: 'Export as CSV', mergedAt: now - 26 * HOUR },
  { title: 'Tax lines on invoices', mergedAt: now - 3 * DAY },
]

const ITEMS: ThreadItem[] = [
  { kind: 'user', id: 'u1', text: 'Billing needs a CSV export and branded invoice PDFs. Can you cut those?' },
  {
    kind: 'agent',
    id: 'a1',
    model: 'Opus 5.5',
    text: 'Two features, then: **Export as CSV** and **Invoice PDF branding**. The CSV one is small; the PDF one waits on your logo files. Starting the CSV one now.',
  },
  { kind: 'user', id: 'r1', from: 'runcastle', text: 'Export as CSV merged into main.' },
  { kind: 'agent', id: 'a2', model: 'Opus 5.5', text: 'Export as CSV is in main. Invoice PDF branding was the last one open; it merged this morning too.' },
  { kind: 'user', id: 'r2', from: 'runcastle', text: 'Invoice PDF branding merged into main.' },
]

const STATES: { key: StateKey; label: string; hint: string; drafts: number; closedAt?: number }[] = [
  { key: 'offer', label: 'Offer', hint: 'The epic\'s agent saw the last merge and judged the epic finished, so it showed runcastle\'s card at the end of the chat. Not now hides it.', drafts: 0 },
  { key: 'offer-drafts', label: 'Offer, drafts parked', hint: 'The same, with two drafts parked: they stay on All features → Backlog when it closes.', drafts: 2 },
  { key: 'closed', label: 'Closed', hint: 'A closed epic opened from All epics → Closed: the line above the composer. Reopen, or send a message, and it goes.', drafts: 2, closedAt: now - 3 * DAY },
]

function Page() {
  const [state, setState] = useState<StateKey>(() => stateFromAddress(STATES))
  const s = STATES.find((x) => x.key === state)!
  const [closedAt, setClosedAt] = useState<number | undefined>(s.closedAt)
  const [offer, setOffer] = useState(s.closedAt === undefined)
  const [items, setItems] = useState(ITEMS)
  const [draft, setDraft] = useState('')
  const go = (next: StateKey) => {
    const n = STATES.find((x) => x.key === next)!
    setState(next)
    setClosedAt(n.closedAt)
    setOffer(n.closedAt === undefined)
    setItems(ITEMS)
    setDraft('')
    writeState(next)
  }
  const send = () => {
    if (!draft.trim()) return
    setItems((is) => [...is, { kind: 'user', id: `u${is.length}`, text: draft }])
    setDraft('')
    setClosedAt(undefined)
    setOffer(false)
  }
  return (
    <div className="flex h-dvh justify-center bg-canvas p-2">
      <section className="flex max-w-[960px] min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface">
        <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-4">
          <EpicGlyph color={EPIC.color} icon={EPIC.icon} />
          <span className="text-md font-medium text-text">{EPIC.title}</span>
        </header>
        <div className="relative flex min-h-0 flex-1 flex-col">
          <ChatThread
            key={state}
            items={items}
            state="idle"
            tail={
              offer ? (
                <EpicCompleteOffer
                  epic={EPIC}
                  startedAt={now - 23 * DAY}
                  recent={RECENT}
                  shipped={28}
                  drafts={s.drafts}
                  target="main"
                  onComplete={() => {
                    setOffer(false)
                    setClosedAt(Date.now())
                  }}
                  onLater={() => setOffer(false)}
                />
              ) : undefined
            }
            footer={
              <div className="flex flex-col gap-1">
                {closedAt !== undefined && <EpicClosedLine closedAt={closedAt} onReopen={() => setClosedAt(undefined)} />}
                <Composer value={draft} onChange={setDraft} state="idle" onSend={send} placeholder="Message the epic" />
              </div>
            }
          />
        </div>
      </section>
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
