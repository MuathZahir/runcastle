import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { trpc, trpcLinks } from '../src/trpc'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { cx } from '../src/ui'
import { Page, PageTopbar } from '../src/ui/page'
import { IconHome } from '../src/icons'
import { applyStoredTheme } from '../src/lib/theme'
import { useIsPhone } from '../src/lib/use-phone'
import { SidebarBackdrop, SidebarBackdropDrawn, SidebarHead } from '../src/components/SidebarParts'
import { SidebarEpics } from '../src/components/SidebarEpics'
import { DesktopRail, PhoneRail, ProjectRailContext, type ProjectRailApi } from '../src/components/ProjectRail'
import { PortfolioContent } from '../src/components/PortfolioHome'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { fakeTrpcFetch } from '../../../.runcastle/preview/fake-api'
import { withShell } from '../../../.runcastle/preview/shell-fakes'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { DesignPanel, makeDeadEnd } from './design-panel-kit'
import { sidebarGroups, withLone } from './lone-features-data'
import { sample } from './project-logos-data'

/**
 * Projects show their own logo (docs/features/projects-show-their-own-logo):
 * the project strip and the All projects page, with every project's simple icon
 * and a spinner where something works. Click a tile to open that project, the
 * grid tile for All projects.
 *
 * States: ?state=strip | all-projects | phone | phone-all | letters.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

type StateKey = 'strip' | 'all-projects' | 'phone' | 'phone-all' | 'letters'

const STATES: { key: StateKey; label: string; hint: string; icons: boolean; home: boolean; phone?: boolean }[] = [
  { key: 'strip', label: 'Strip', icons: true, home: false, hint: 'Your fourteen projects. A spinner where something works, the same dots as today where one needs you. Projects with no icon keep their letters.' },
  { key: 'all-projects', label: 'All projects', icons: true, home: true, hint: 'The same icons and spinners on the cards and the quiet lines.' },
  { key: 'phone', label: 'Phone', icons: true, home: false, phone: true, hint: 'The phone’s project row, over the list.' },
  { key: 'phone-all', label: 'Phone, all', icons: true, home: true, phone: true, hint: 'All projects on the phone.' },
  { key: 'letters', label: 'No icons', icons: false, home: false, hint: 'No project has one: today’s letters, with the spinner.' },
]

const pickState = (): StateKey => STATES.find((s) => s.key === new URLSearchParams(location.search).get('state'))?.key ?? 'strip'
const noop = () => {}

function List({ name, phone }: { name: string; phone: boolean }) {
  const groups = useMemo(() => sidebarGroups(withLone('mixed')), [])
  return (
    <nav aria-label="Project" className="relative isolate flex h-full min-h-0 flex-col p-2">
      <SidebarBackdrop />
      {phone && <PhoneRail />}
      <SidebarHead name={name} phone={phone}>
        {null}
      </SidebarHead>
      <div className="-mx-2 mt-3 flex min-h-0 flex-1 flex-col gap-5 overflow-x-hidden overflow-y-auto px-2 pt-px pb-2 [scrollbar-width:none]">
        <SidebarEpics
          epics={groups.epics}
          lone={groups.lone}
          routing={[]}
          total={6}
          currentChat={null}
          currentFeature={null}
          onOpenEpic={noop}
          onSelectFeature={noop}
          onAllEpics={noop}
          onAllFeatures={noop}
          featureActions={() => []}
          onNewEpic={noop}
          newDraft=""
          onShipped={noop}
          onMoreParked={noop}
          now={Date.now()}
        />
      </div>
    </nav>
  )
}

function Screen({ home, framed, icons }: { home: boolean; framed: boolean; icons: boolean }) {
  const narrow = useIsPhone()
  const phone = framed || narrow
  const [currentId, setCurrent] = useState<string | null>(home ? null : 'proj_1')
  const s = useMemo(() => sample(icons, currentId), [icons, currentId])
  const [order, setOrder] = useState<string[] | null>(null)
  const rail = useMemo<ProjectRailApi>(
    () => ({
      tiles: order ? order.flatMap((id) => s.tiles.find((t) => t.id === id) ?? []) : s.tiles,
      currentId,
      enter: setCurrent,
      goHome: () => setCurrent(null),
      open: noop,
      reorder: setOrder,
    }),
    [s, order, currentId],
  )
  const name = s.tiles.find((t) => t.id === currentId)?.name ?? ''
  const all = <PortfolioContent entries={s.entries} faces={s.faces} nav={{ enterProject: setCurrent, showOpen: noop }} onOpenEpic={setCurrent} phone={phone} queueLine={null} catchUp={null} />
  const phoneScreen = currentId ? (
    <List name={name} phone />
  ) : (
    <div className="relative isolate flex h-full min-h-0 flex-col p-2">
      <SidebarBackdrop />
      <PhoneRail />
      <main className="-mx-2 min-h-0 flex-1 overflow-y-auto px-3 pt-4 pb-6">{all}</main>
    </div>
  )
  return (
    <ProjectRailContext.Provider value={rail}>
      {phone ? (
        <div className={cx('flex h-dvh justify-center bg-canvas', !narrow && 'items-center')}>
          <div
            className={cx('flex h-full flex-col overflow-hidden bg-canvas', !narrow && 'h-[844px] max-h-[calc(100dvh-48px)] rounded-[28px] shadow-[0_0_0_1px_var(--color-border)]')}
            style={{ width: narrow ? '100%' : 390 }}
          >
            {phoneScreen}
          </div>
        </div>
      ) : (
        <div className="flex h-dvh min-h-0 bg-canvas">
          <div className="relative isolate flex h-full min-h-0 shrink-0">
            <SidebarBackdrop />
            <DesktopRail />
            {currentId && (
              <SidebarBackdropDrawn.Provider value>
                <div className="flex h-full w-[288px] shrink-0 flex-col">
                  <List name={name} phone={false} />
                </div>
              </SidebarBackdropDrawn.Provider>
            )}
          </div>
          <section className="my-2 mr-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface">
            {currentId ? (
              <p className="m-auto text-sm text-text-tertiary">The open chat. Nothing changes here.</p>
            ) : (
              <>
                <PageTopbar crumbs={[{ label: 'Projects', icon: <IconHome /> }]} />
                <Page routeKey="portfolio" width="wide" className="relative isolate">
                  <SidebarBackdrop />
                  {all}
                </Page>
              </>
            )}
          </section>
        </div>
      )}
    </ProjectRailContext.Provider>
  )
}

function Root() {
  const [state, setState] = useState<StateKey>(pickState)
  useDesignReport(state)
  const s = STATES.find((x) => x.key === state)!
  return (
    <>
      <Screen key={state} home={s.home} framed={!!s.phone} icons={s.icons} />
      <DesignPanel
        states={STATES}
        state={state}
        onPick={(k) => {
          setState(k)
          history.replaceState(null, '', `?state=${k}`)
        }}
      />
    </>
  )
}

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
const client = trpc.createClient({ links: trpcLinks('/api/trpc', fakeTrpcFetch('/api/trpc', withShell())) })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <trpc.Provider client={client} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <ToastProvider>
            <Root />
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </trpc.Provider>
  </StrictMode>,
)
