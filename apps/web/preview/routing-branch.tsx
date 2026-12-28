import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { PageTopbar } from '../src/ui/page'
import { ChatThread } from '../src/components/chat/thread/ChatThread'
import { RoutingCard } from '../src/components/chat/thread/RoutingCard'
import type { ThreadItem } from '../src/lib/chat-thread'
import { applyStoredTheme } from '../src/lib/theme'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { DesignBar, killLinks } from './calm-design-bar'
import { EPICS, PROMPT, STATES, type State } from './routing-branch-data'

/**
 * The routing card names the branch (you-choose-the-branch-when-work-starts
 * decisions 1-3, 5-9): one line above the accept button says where new work
 * starts from and merges back to, and is the menu that changes it. While a
 * pick is owed the card cannot be accepted. The real RoutingCard and
 * BranchMenu over sample data, docked under a New chat.
 *
 * States: ?state=remembered | must-pick | one-candidate | changed | several | gone | remote | open-epic.
 */

applyStoredTheme()
installSilentEventSource()
killLinks()

const params = new URLSearchParams(location.search)
const pickState = (): State['key'] => STATES.find((s) => s.key === params.get('state'))?.key ?? 'remembered'

const items = (s: State): ThreadItem[] => [
  { kind: 'user', id: 'u1', text: PROMPT[s.prompt] },
  { kind: 'agent', id: 'a1', text: s.pieces.length === 1 ? 'I read it as one piece of work. Here is where I would send it.' : 'I read three pieces of work in that. Here is where I would send each.' } as ThreadItem,
]

/** Pick a branch from the card's menu, as a click would: the "Changed" state sits behind one. */
function usePick(state: State) {
  useEffect(() => {
    if (!state.pick) return
    const t = setTimeout(() => {
      document.querySelector<HTMLButtonElement>('[data-route-branch] button')?.click()
      setTimeout(() => {
        const rows = [...document.querySelectorAll<HTMLElement>('[cmdk-item]')]
        rows.find((r) => r.textContent?.startsWith(state.pick!))?.click()
        // A scripted click counts as the keyboard, so the trigger would keep a
        // focus ring a mouse pick never shows: let go of the focus once it lands.
        setTimeout(() => (document.activeElement as HTMLElement | null)?.blur(), 50)
      }, 150)
    }, 150)
    return () => clearTimeout(t)
  }, [state])
}

function Chat({ state }: { state: State }) {
  usePick(state)
  return (
    <section className="flex min-h-0 flex-1 flex-col overflow-clip rounded-lg border border-border bg-canvas" aria-label="New chat">
      <PageTopbar crumbs={[{ label: 'Tiny Notes' }, { label: 'New' }]} trail />
      <div className="relative flex min-h-0 flex-1 flex-col bg-surface">
        <ChatThread
          items={items(state)}
          state="idle"
          footer={
            <div className="flex flex-col gap-1.5">
              <RoutingCard key={state.key} pieces={state.pieces} notes={false} epics={EPICS} branch={state.branch} onRoute={() => {}} onSay={() => {}} />
              <span className="px-4 text-xs text-text-tertiary">Nothing moves until you accept</span>
            </div>
          }
        />
      </div>
    </section>
  )
}

function Page() {
  const [key, setKey] = useState<State['key']>(pickState)
  useDesignReport(key, {})
  const state = STATES.find((s) => s.key === key)!
  const go = (k: State['key']) => {
    setKey(k)
    history.replaceState(null, '', `?state=${k}`)
  }
  return (
    <div className="flex h-screen flex-col bg-canvas">
      <DesignBar states={STATES} state={key} onPick={go} hint={state.hint} />
      <div className="flex min-h-0 flex-1 p-3">
        <Chat state={state} />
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
