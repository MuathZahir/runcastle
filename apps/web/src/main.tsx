import { MutationCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { GlossaryProvider } from './components/GlossaryDialog'
import { refetchOnFocus, staleTimeOf } from './lib/live'
import { unhandledMutationError } from './lib/mutation-errors'
import { registerPhoneWorker } from './lib/phone-push'
import { applyStoredTheme } from './lib/theme'
import { pushToast, ToastProvider } from './lib/toast'
import { PrefetchFeatureProvider } from './lib/prefetch-feature'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
// theme.css first: it declares the tokens styles.css aliases (apps/web/STYLE.md).
import './theme.css'
import './styles.css'
import { trpc, trpcLinks } from './trpc'
import { TooltipProvider } from './ui/tooltip'

// Paint the stored theme onto <html> before the first render (lib/theme.ts).
applyStoredTheme()
registerPhoneWorker()

// A tab opened before a runcastle update still names the old build's lazy
// chunks (the terminal, the design view, …), which the server no longer has.
// Reload once onto the new build rather than leave that part broken; the
// stamp keeps a chunk that is truly missing from reloading forever.
const RELOADED_FOR_CHUNK = 'runcastle.reloadedForChunk'
window.addEventListener('vite:preloadError', (event) => {
  const last = Number(sessionStorage.getItem(RELOADED_FOR_CHUNK) ?? 0)
  if (Date.now() - last < 60_000) return
  sessionStorage.setItem(RELOADED_FOR_CHUNK, String(Date.now()))
  event.preventDefault()
  window.location.reload()
})

function Root() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        // The safety net under every mutation: a call site that forgets its own
        // `onError` would otherwise fail in total silence — the button just
        // stops working. Handled mutations opt out (see `unhandledMutationError`)
        // so nothing gets reported twice.
        mutationCache: new MutationCache({
          onError: (error, _vars, _ctx, mutation) => {
            const message = unhandledMutationError(error, mutation)
            if (message) pushToast(message)
          },
        }),
        defaultOptions: {
          queries: {
            retry: false,
            // Refetch when the tab comes back. This was `false`, which is what
            // made a backgrounded tab look frozen: TanStack Query skips
            // `refetchInterval` ticks while the document is hidden AND browsers
            // throttle those timers to ~1/min, and the interval is not
            // rescheduled on return — so with no focus refetch the UI could sit
            // stale for a minute until someone reloaded the page. The SSE feed
            // (lib/live.ts) is the primary path now; this is its safety net for
            // when the stream is down, so a query the live stream keeps current
            // skips it while the stream is up (`refetchOnFocus`). Queries that
            // are genuinely expensive (`setup.doctor`) opt out locally.
            refetchOnWindowFocus: refetchOnFocus,
            // A list read moments ago is not read again by a reader that
            // mounts or switches on after it (`staleTimeOf` in lib/live.ts).
            staleTime: staleTimeOf,
            refetchOnReconnect: true,
          },
        },
      }),
  )
  const [trpcClient] = useState(() =>
    trpc.createClient({
      // Same-origin URL — Vite proxies `/api` to the server on 4512.
      links: trpcLinks('/api/trpc'),
    }),
  )

  return (
    <trpc.Provider client={trpcClient} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ToastProvider>
            {/* Once, so every Term hint and menu can open the one Glossary. */}
            <GlossaryProvider>
              <PrefetchFeatureProvider>
                <App />
              </PrefetchFeatureProvider>
            </GlossaryProvider>
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </trpc.Provider>
  )
}

const rootEl = document.getElementById('root')
if (!rootEl) throw new Error('#root not found')
createRoot(rootEl).render(
  <StrictMode>
    <Root />
  </StrictMode>,
)
