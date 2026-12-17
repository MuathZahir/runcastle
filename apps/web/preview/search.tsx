import { StrictMode, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { cx, IconButton } from '../src/ui'
import { CommandPalette } from '../src/components/CommandPalette'
import { CollapseSidebarButton } from '../src/components/Frame'
import { PhoneListHead } from '../src/components/phone/PhoneListHead'
import { ProjectRailContext, type ProjectRailApi } from '../src/components/ProjectRail'
import { SidebarEpics } from '../src/components/SidebarEpics'
import { SidebarBackdrop, SidebarHead } from '../src/components/SidebarParts'
import { IconPencil, IconSearch } from '../src/icons'
import type { ThreadEntry } from '../src/lib/chat-thread'
import { epicsFrom } from '../src/lib/feature-ui/epics'
import { shelfOf } from '../src/lib/feature-ui/epic-shelf'
import { shortcut } from '../src/lib/platform'
import type { ProjectNavApi } from '../src/lib/use-project-nav'
import { applyStoredTheme } from '../src/lib/theme'
import { useIsPhone } from '../src/lib/use-phone'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { makeDeadEnd } from './project-switching/design-panel'
import { now, project } from './epics-hold-work-data'
import { StatesPanel, stateFromAddress, writeState } from './epics-hold-work-kit'

/**
 * Search finds epics, and works on the phone
 * (docs/features/search-finds-epics-and-works-on-the-phone): the real command
 * palette over a project with 7 open, 4 completed and 2 archived epics. Two
 * addresses share this file: `search.html` is the desktop's floating panel;
 * `search-phone.html`, at 390px, is the phone's list with its new search icon
 * and the full-screen search it opens. Choosing a row goes nowhere: the page
 * says what it would open.
 *
 * States: ?state=start | epic | completed | none, and on the phone also list.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

const noop = () => {}
const DAY = 24 * 3_600_000
const forPhone = location.pathname.includes('search-phone')

const P = project()
/** The six old epics: four completed, the last two archived. */
const CHATS: ThreadEntry[] = P.chats.map((t, i) =>
  i < 7 ? { ...t, epicNamed: true } : i < 11 ? { ...t, closedAt: now - (i - 5) * 4 * DAY } : { ...t, closedAt: now - 40 * DAY, archivedAt: now - (i + 10) * DAY },
)

type StateKey = 'list' | 'start' | 'epic' | 'completed' | 'none'
interface State {
  key: StateKey
  label: string
  hint: string
  /** What is typed; null with search shut. */
  query: string | null
}

const STATES: State[] = [
  ...(forPhone
    ? [{ key: 'list' as const, label: 'List', hint: 'The phone’s list with its new search icon, beside the “+”. Tap it: search opens over the whole screen.', query: null }]
    : []),
  { key: 'start', label: 'Just opened', hint: 'Nothing typed: the open epics, then every feature with its epic and state.', query: '' },
  { key: 'epic', label: 'An epic’s name', hint: '“billing” finds the epic, then its features, though none of them has the word in its own name.', query: 'billing' },
  { key: 'completed', label: 'Old epics', hint: '“e” finds nearly every epic: open ones first, then completed, then archived, each with when.', query: 'e' },
  { key: 'none', label: 'No matches', hint: 'Nothing has the words typed.', query: 'zebra' },
]

const PROJECTS = [
  { id: 'proj_1', name: 'runcastle', repoPath: '/home/you/code/runcastle', position: 0 },
  { id: 'proj_2', name: 'JanaLearn', repoPath: '/home/you/code/janalearn', position: 1 },
  { id: 'proj_3', name: 'tiny-notes', repoPath: '/home/you/code/tiny-notes', position: 2 },
] as ProjectNavApi['projects']

/** Type into the real field, as a person would: the palette keeps its own words. */
function typeInto(words: string) {
  const input = document.querySelector<HTMLInputElement>('[role="dialog"] input')
  if (!input) return
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, words)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function Page() {
  const phone = useIsPhone()
  const [state, setState] = useState<StateKey>(() => stateFromAddress(STATES))
  const [open, setOpen] = useState(state !== 'list')
  const [went, setWent] = useState<string | null>(null)
  const go = (words: string) => () => setWent(words)

  const pick = (next: StateKey) => {
    setState(next)
    setWent(null)
    setOpen(next !== 'list')
    // After the phone's Back step has settled, which is written on the same address.
    setTimeout(() => writeState(next), 60)
  }
  useEffect(() => {
    const query = STATES.find((s) => s.key === state)!.query
    if (query !== null) typeInto(query)
  }, [state])

  const nav: ProjectNavApi = {
    projects: PROJECTS,
    loading: false,
    doctorError: null,
    recheckDoctor: noop,
    view: 'project',
    currentProjectId: 'proj_1',
    currentProject: PROJECTS![0],
    goHome: go('All projects'),
    enterProject: go('another project'),
    showOpen: go('Open a project'),
    cancelOpen: noop,
  }
  const rail = useMemo<ProjectRailApi>(
    () => ({
      tiles: [
        { id: 'proj_1', name: 'runcastle', initials: 'R', needsYou: false, shortcut: 1 },
        { id: 'proj_2', name: 'JanaLearn', initials: 'JL', needsYou: true, shortcut: 2 },
        { id: 'proj_3', name: 'tiny-notes', initials: 'TN', needsYou: false, shortcut: 3 },
      ],
      currentId: 'proj_1',
      enter: noop,
      goHome: noop,
      open: noop,
      reorder: noop,
    }),
    [],
  )
  const { epics, other } = useMemo(() => epicsFrom(CHATS, P.features, (t) => shelfOf(t) === 'open'), [])
  const titleOf = (id: string) => CHATS.find((t) => t.id === id)?.title ?? P.features.find((f) => f.id === id)?.title ?? id

  return (
    <ProjectRailContext.Provider value={rail}>
      <div className="flex h-dvh bg-canvas">
        <nav aria-label="Project" className={cx('relative isolate flex h-full min-h-0 flex-col p-2', phone ? 'w-full' : 'w-[340px] shrink-0')}>
          <SidebarBackdrop />
          {phone ? (
            <PhoneListHead nav={nav} onOpenNote={noop} onOpenSearch={() => setOpen(true)} />
          ) : (
            <SidebarHead name="runcastle">
              <IconButton label="Search or jump to" kbd={shortcut('K')} size="sm" icon={<IconSearch />} tooltipSide="bottom" onClick={() => setOpen(true)} />
              <IconButton label="Jot a note" size="sm" icon={<IconPencil />} tooltipSide="bottom" />
              <CollapseSidebarButton />
            </SidebarHead>
          )}
          <div className="-mx-2 mt-3 flex min-h-0 flex-1 flex-col gap-5 overflow-x-hidden overflow-y-auto px-2 pt-px pb-2 [scrollbar-width:thin]">
            <SidebarEpics
              epics={epics}
              lone={other}
              total={CHATS.length}
              currentChat={null}
              currentFeature={null}
              onOpenEpic={(id) => setWent(titleOf(id))}
              onSelectFeature={(id) => setWent(titleOf(id))}
              onAllEpics={go('All epics')}
              onAllFeatures={go('All features')}
              featureActions={() => []}
              onNewEpic={noop}
              onShipped={noop}
              onMoreParked={noop}
              now={now}
            />
          </div>
        </nav>
        {!phone && (
          <section className="my-2 mr-2 flex min-w-0 flex-1 items-center justify-center rounded-lg border border-border bg-surface text-sm text-text-tertiary">
            {went ? `Opens: ${went}` : 'The page behind search'}
          </section>
        )}
      </div>
      {open && (
        <CommandPalette
          key={state}
          open
          onClose={() => setOpen(false)}
          features={P.features}
          threads={CHATS}
          onOpenEpic={(id) => setWent(`the chat of ${titleOf(id)}`)}
          selectedFeatureId={null}
          onSelect={(id) => setWent(titleOf(id))}
          onOpenSettings={go('Settings')}
          onOpenProjectChat={go('Epics')}
          onOpenNote={go('New note')}
          onToggleSidebar={noop}
          onOpenGlossary={go('Glossary')}
          onOpenPhoneSetup={go('Phone setup')}
          nav={nav}
        />
      )}
      <StatesPanel states={STATES} state={state} onPick={pick} />
    </ProjectRailContext.Provider>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <TooltipProvider>
      <ToastProvider>
        <Page />
      </ToastProvider>
    </TooltipProvider>
  </StrictMode>,
)
