import { StrictMode, useEffect, useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider } from '../src/lib/toast'
import { cx, IconButton } from '../src/ui'
import { CollapseSidebarButton } from '../src/components/Frame'
import { AllFeaturesRow, SidebarBackdrop, SidebarBackdropDrawn, SidebarHead, SidebarStatusLine } from '../src/components/SidebarParts'
import { EpicGlyph, SidebarEpics } from '../src/components/SidebarEpics'
import { DesktopRail, PhoneRail, ProjectRailContext, type ProjectRailApi } from '../src/components/ProjectRail'
import { IconList, IconMore, IconPanelRight, IconPencil, IconSearch } from '../src/icons'
import { EpicIcon } from '../src/lib/epic-look'
import type { FeatureListItem } from '../src/lib/api'
import type { ThreadEntry } from '../src/lib/chat-thread'
import type { FeatureAction } from '../src/components/FeatureActionsMenu'
import { shortcut } from '../src/lib/platform'
import { applyStoredTheme, useTheme } from '../src/lib/theme'
import { useIsPhone } from '../src/lib/use-phone'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { makeDeadEnd } from './project-switching/design-panel'
import { TOTAL_EPICS } from './epics-hold-work-data'
import { sidebarGroups, withLone, type Mix } from './lone-features-data'
import { stateFromAddress, writeState } from './epics-hold-work-kit'
import { renderAsk } from './new-ask-box'
import { DoorStyles, EMPTY_DRAFT, NewScreen, toAttachments, type Door, type NewDraft } from './new-door'

/**
 * New work finds its own home (docs/features/new-work-finds-its-own-home):
 * the sidebar with "Quick features" — small work the New screen made into a
 * feature with no epic — in their own section under the epics. Every epic is
 * the same card, busy or idle. "New" sits above both sections: its first reply
 * decides where the work goes, so it no longer says "New epic".
 *
 * States: ?state=mixed | one | many | today | narrow | phone. Click, type or
 * paste in "What are we building?" to open New.
 */

applyStoredTheme()
installSilentEventSource()
makeDeadEnd()

const noop = () => {}
const SIDEBAR_W = 400

type StateKey = 'mixed' | 'one' | 'many' | 'today' | 'narrow' | 'phone'

const STATES: {
  key: StateKey
  label: string
  hint: string
  mix: Mix
  width?: number
}[] = [
  {
    key: 'mixed',
    label: 'Three lone',
    hint: 'Three lone features: one needs you, one working, one idle.',
    mix: 'mixed',
  },
  {
    key: 'one',
    label: 'One lone',
    hint: 'One small feature, working.',
    mix: 'one',
  },
  {
    key: 'many',
    label: 'Six lone',
    hint: 'Six lone features, one up next: the busiest case.',
    mix: 'many',
  },
  {
    key: 'today',
    label: 'No lone',
    hint: 'No lone features at all: only epics.',
    mix: 'none',
  },
  {
    key: 'narrow',
    label: 'Default width',
    hint: 'Three lone features at the default 248px sidebar.',
    mix: 'mixed',
    width: 248,
  },
  {
    key: 'phone',
    label: 'Phone',
    hint: 'The phone list at 390px, three lone features.',
    mix: 'mixed',
  },
]

const featureActions = (): FeatureAction[] => [{ key: 'copy-link', label: 'Copy link', onSelect: noop }]
const epicActions = (): FeatureAction[] => [
  { key: 'rename', label: 'Rename…', icon: <IconPencil />, onSelect: noop },
  {
    key: 'look',
    label: 'Colour and icon…',
    icon: <EpicIcon icon="palette" size={14} />,
    onSelect: noop,
  },
]

function useRail(): ProjectRailApi {
  const [currentId, setCurrent] = useState<string | null>('proj_1')
  return useMemo(
    () => ({
      tiles: [
        {
          id: 'proj_1',
          name: 'runcastle',
          initials: 'R',
          needsYou: false,
          shortcut: 1,
        },
        {
          id: 'proj_2',
          name: 'JanaLearn',
          initials: 'JL',
          needsYou: true,
          shortcut: 2,
        },
      ],
      currentId,
      enter: setCurrent,
      goHome: () => setCurrent(null),
      open: noop,
      reorder: noop,
    }),
    [currentId],
  )
}

type Went = { kind: 'epic'; chat: ThreadEntry } | { kind: 'feature'; f: FeatureListItem } | { kind: 'page'; words: string } | { kind: 'new' }

function DesignSidebar({
  state,
  phone,
  onGo,
  went,
  door,
}: {
  state: StateKey
  phone: boolean
  onGo: (w: Went) => void
  went: Went | null
  door?: Door
}) {
  const theme = useTheme()
  const P = useMemo(() => withLone(STATES.find((s) => s.key === state)!.mix), [state])
  const { epics, lone } = sidebarGroups(P)
  const chatOf = (id: string) => P.chats.find((t) => t.id === id)!
  const selectFeature = (id: string) => onGo({ kind: 'feature', f: P.features.find((f) => f.id === id)! })
  const renderNew = renderAsk(epics, door)
  return (
    <nav aria-label="Project" className="relative isolate flex h-full min-h-0 flex-col p-2">
      <SidebarBackdrop />
      {phone && <PhoneRail />}
      <SidebarHead name="runcastle" phone={phone}>
        {!phone && (
          <>
            <IconButton label="Search or jump to" kbd={shortcut('K')} size="sm" icon={<IconSearch />} tooltipSide="bottom" />
            <IconButton label="Create" size="sm" icon={<IconPencil />} tooltipSide="bottom" />
            <CollapseSidebarButton />
          </>
        )}
      </SidebarHead>
      <div className="-mx-2 mt-3 flex min-h-0 flex-1 flex-col gap-5 overflow-x-hidden overflow-y-auto px-2 pt-px pb-2 [scrollbar-color:var(--color-border)_transparent] [scrollbar-width:thin]">
        <SidebarEpics
          epics={epics}
          lone={lone}
          renderNew={renderNew}
          total={TOTAL_EPICS}
          currentChat={went?.kind === 'epic' ? went.chat.id : null}
          currentFeature={went?.kind === 'feature' ? went.f.id : null}
          onOpenEpic={(id) => onGo({ kind: 'epic', chat: chatOf(id) })}
          onSelectFeature={selectFeature}
          onAllEpics={() => onGo({ kind: 'page', words: 'All epics' })}
          {...(phone ? {} : { epicActions })}
          featureActions={featureActions}
          onNewEpic={() => onGo({ kind: 'new' })}
          newEpicOpen={went?.kind === 'new'}
          onShipped={(id) =>
            onGo({
              kind: 'page',
              words: `All features · Shipped · ${chatOf(id).title}`,
            })
          }
          onMoreParked={(id) =>
            onGo({
              kind: 'page',
              words: `All features · Backlog · ${chatOf(id).title}`,
            })
          }
          now={Date.now()}
        />
        <div className="flex flex-col">
          <AllFeaturesRow
            icon={<IconList />}
            current={went?.kind === 'page'}
            onOpen={() => onGo({ kind: 'page', words: 'All features · Backlog' })}
          />
        </div>
      </div>
      {!phone && (
        <div className="flex shrink-0 flex-col gap-2 pt-2">
          <SidebarStatusLine
            healthTone="success"
            healthTip="Server ok — live updates streaming"
            notify={{ state: 'on', title: '', onToggle: noop }}
            theme={theme.resolved}
            onToggleTheme={theme.toggle}
            onOpenSettings={noop}
          />
        </div>
      )}
    </nav>
  )
}

function Panel({ went, draft, setDraft }: { went: Went | null; draft: NewDraft; setDraft: (d: NewDraft) => void }) {
  return (
    <section className="my-2 mr-2 flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border-subtle px-3 text-sm text-text-secondary">
        {went?.kind === 'epic' && <EpicGlyph small color={went.chat.color} icon={went.chat.icon} />}
        <span className="truncate">
          {went?.kind === 'epic' ? went.chat.title : went?.kind === 'feature' ? went.f.title : went?.kind === 'page' ? went.words : 'New'}
        </span>
        <span className="ml-auto flex items-center gap-1">
          <IconButton size="md" label="More" icon={<IconMore />} />
          <IconButton size="md" label="Panel" icon={<IconPanelRight />} />
        </span>
      </div>
      {went?.kind === 'new' ? (
        <NewScreen draft={draft} setDraft={setDraft} />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-1 px-8 text-center text-sm text-pretty text-text-tertiary">
          {went?.kind === 'feature'
            ? went.f.chatId
              ? 'The feature’s page'
              : 'The lone feature’s page. Its Details links to the New chat it started in.'
            : went?.kind === 'epic'
              ? 'The epic’s chat'
              : went?.kind === 'page'
                ? `Opens ${went.words}`
                : 'Click or type in “What are we building?” at the top of the sidebar.'}
        </div>
      )}
    </section>
  )
}

/** "Design · states". */
function DesignPanel({
  state,
  onPick,
  tuck,
}: {
  state: StateKey
  onPick: (s: StateKey) => void
  /** New is open: fold away so the composer's Send shows. */
  tuck: boolean
}) {
  const theme = useTheme()
  const phone = useIsPhone()
  const [open, setOpen] = useState(!phone)
  useEffect(() => {
    if (tuck) setOpen(false)
  }, [tuck])
  const pill = (on: boolean) =>
    cx(
      'h-6 cursor-pointer rounded-md px-2 text-left whitespace-nowrap',
      on ? 'bg-surface-selected text-text' : 'hover:bg-surface-hover hover:text-text-secondary',
    )
  if (!open)
    return (
      <button
        type="button"
        data-design-panel
        onClick={() => setOpen(true)}
        style={{ position: 'fixed', right: 12, bottom: 12, zIndex: 1000 }}
        className="h-7 cursor-pointer rounded-md border border-dashed border-border-strong bg-surface-raised px-2.5 font-mono text-xs text-text-tertiary shadow-popover"
      >
        Design · states
      </button>
    )
  return (
    <div
      data-design-panel
      style={{
        position: 'fixed',
        right: 12,
        bottom: 12,
        width: 360,
        zIndex: 1000,
      }}
      className="flex flex-col gap-1 rounded-lg border border-dashed border-border-strong bg-surface-raised p-1.5 text-xs text-text-tertiary shadow-popover"
    >
      <div className="flex items-center px-1.5 pt-0.5">
        <span className="font-mono text-text-secondary">Design · states</span>
        <button type="button" onClick={() => setOpen(false)} className={cx(pill(false), 'ml-auto')}>
          Hide
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {STATES.map((s) => (
          <button key={s.key} type="button" aria-pressed={s.key === state} onClick={() => onPick(s.key)} className={pill(s.key === state)}>
            {s.label}
          </button>
        ))}
        <button type="button" onClick={theme.toggle} className={cx(pill(false), 'ml-auto')}>
          {theme.resolved === 'dark' ? 'Light theme' : 'Dark theme'}
        </button>
      </div>
      <p className="m-0 px-2 pb-0.5 leading-4">{STATES.find((s) => s.key === state)!.hint}</p>
    </div>
  )
}

function Page() {
  const [state, setState] = useState<StateKey>(() => stateFromAddress(STATES))
  useDesignReport(state)
  const [went, setWent] = useState<Went | null>(null)
  const [draft, setDraft] = useState<NewDraft>(EMPTY_DRAFT)
  const onNew = went?.kind === 'new'
  const door: Door = {
    draft: draft.text,
    open: (seed, images) => {
      const from = draft.sent === null ? draft : EMPTY_DRAFT
      const next = {
        text: from.text + seed,
        attachments: [...from.attachments, ...toAttachments(images)],
        sent: null,
      }
      setDraft(next)
      setWent({ kind: 'new' })
    },
  }
  const isPhone = useIsPhone()
  const rail = useRail()
  const go = (next: StateKey) => {
    setState(next)
    setWent(null)
    setDraft(EMPTY_DRAFT)
    writeState(next)
  }
  const phoneFrame = state === 'phone' || isPhone
  const panel = <DesignPanel state={state} onPick={go} tuck={onNew} />
  return (
    <ProjectRailContext.Provider value={rail}>
      {phoneFrame ? (
        <div
          className={cx('flex h-dvh justify-center', isPhone ? 'bg-canvas' : 'items-center bg-[color-mix(in_oklab,var(--color-canvas)_70%,black)]')}
        >
          <div
            className={cx(
              'flex h-full flex-col overflow-hidden bg-canvas',
              !isPhone && 'my-6 h-[844px] max-h-[calc(100dvh-48px)] rounded-[28px] shadow-[0_0_0_1px_var(--color-border)]',
            )}
            style={{ width: isPhone ? '100%' : 390 }}
          >
            <DesignSidebar key={state} state={state} phone onGo={setWent} went={went} door={door} />
          </div>
        </div>
      ) : (
        <div className="flex h-dvh bg-canvas">
          <div className="relative isolate flex h-full shrink-0">
            <SidebarBackdrop />
            <DesktopRail />
            <SidebarBackdropDrawn.Provider value>
              <div
                className="flex h-full shrink-0 flex-col"
                style={{
                  width: STATES.find((x) => x.key === state)!.width ?? SIDEBAR_W,
                }}
              >
                <DesignSidebar key={state} state={state} phone={false} onGo={setWent} went={went} door={door} />
              </div>
            </SidebarBackdropDrawn.Provider>
          </div>
          <Panel went={went} draft={draft} setDraft={setDraft} />
        </div>
      )}
      {panel}
      <DoorStyles />
    </ProjectRailContext.Provider>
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
