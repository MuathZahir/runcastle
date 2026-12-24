import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { FeatureListItem } from '../lib/api'
import type { ProjectNavApi } from '../lib/use-project-nav'
import type { ThreadEntry } from '../lib/chat-thread'
import { epicShelfWords } from '../lib/feature-ui/epic-shelf'
import { findEpics, findFeatures, searchEpics } from '../lib/palette-search'
import { useBackStep } from '../lib/use-history-sync'
import { useIsPhone } from '../lib/use-phone'
import { matchesProjectChat } from '../lib/project-workspace'
import { shortcut } from '../lib/platform'
import { useTheme } from '../lib/theme'
import { cx, EmptyState, IconButton, Kbd } from '../ui'
import { FLOATING_ITEM, FLOATING_ITEM_MARKED, FLOATING_LABEL } from '../ui/floating'
import {
  IconArrowLeft,
  IconFolder,
  IconHome,
  IconList,
  IconMoon,
  IconOrchestrator,
  IconPanelLeft,
  IconPanelRight,
  IconMessage,
  IconPencil,
  IconPhone,
  IconPlus,
  IconSearch,
  IconSettings,
  IconSun,
  IconX,
} from '../icons'
import { useFeatureCommands, type FeatureCommand } from '../lib/feature-commands'
import { usePrefetchProps, usePrefetchThreadProps, type PrefetchProps } from '../lib/prefetch-feature'
import { EpicGlyph } from './SidebarEpics'
import { FeatureProgressIcon, featureStateWords } from './SidebarParts'

/**
 * ⌘K command palette (decision 12). Four labeled groups — Epics, Features,
 * Projects, Actions — over one flat row list, with Linear/Raycast keyboarding:
 * ↑↓ wrap, ↵ activates, esc closes. The query filters epics by name, features by
 * slug, title or their epic's name, projects by name, and actions by their match
 * terms; switching a project from here never disturbs background runs.
 *
 * On a phone it is the whole screen, opened from the list's search icon
 * (docs/features/search-finds-epics-and-works-on-the-phone): the field and the
 * way back on top, two-line rows under it, and only the actions a phone has.
 *
 * The palette opens on its whole hand. Every action is listed on an empty query
 * — hiding an action until the right noun was typed is what once made one
 * unfindable, and a palette whose job is
 * discovery cannot ask you to already know the word. The group labels are
 * always drawn for the same reason: they say what the palette can find.
 */

export interface CommandPaletteProps {
  open: boolean
  onClose: () => void
  features: FeatureListItem[]
  /** The project's chats: its epics, and each feature's own. */
  threads: readonly ThreadEntry[]
  /** Open an epic's chat, whether it is open, completed or archived. */
  onOpenEpic: (threadId: string) => void
  selectedFeatureId: string | null
  onSelect: (featureId: string) => void
  onOpenSettings: () => void
  /** Give the panel over to the Orchestrator, on its latest chat. */
  onOpenProjectChat: () => void
  /** Open the note capture popover — the third door onto it (decisions #3). */
  onOpenNote: () => void
  /** Open the one queue of waiting questions (also G); offered while any waits. */
  onOpenQueue?: () => void
  /** How many questions wait across the project's chats. */
  questionsWaiting?: number
  /** Collapse or expand the sidebar (also ⌘/Ctrl B). */
  onToggleSidebar?: () => void
  /** Show or hide the feature's details panel — offered only on a feature. */
  onToggleDetails?: () => void
  /** Open the Glossary (ready-to-publish decision 16). */
  onOpenGlossary?: () => void
  /** Open Settings → General at "On your phone" (decision 9). */
  onOpenPhoneSetup?: () => void
  nav: ProjectNavApi
}

type ActionKind =
  | 'home'
  | 'openProject'
  | 'settings'
  | 'projectChat'
  | 'newNote'
  | 'queue'
  | 'theme'
  | 'sidebar'
  | 'details'
  | 'glossary'
  | 'phoneSetup'

type Row =
  | { kind: 'command'; command: FeatureCommand }
  | { kind: 'epic'; epic: ThreadEntry }
  | { kind: 'feature'; feature: FeatureListItem }
  | { kind: 'project'; id: string; name: string }
  | { kind: 'action'; action: Action }

interface Action {
  kind: ActionKind
  glyph: ReactNode
  label: string
  kbd?: string
  run: () => void
}

/** The Glossary row's words, old ones too: someone who learned "burn" is looking for its new name. */
const GLOSSARY_TERMS = 'glossary help words terms meaning burn afk lane thread session'
/** The phone row's words. */
const PHONE_SETUP_TERMS = 'use runcastle on your phone mobile tailscale qr code help'

/** The actions a phone leaves out: what they open is the computer's. */
const COMPUTER_ONLY: readonly ActionKind[] = ['settings', 'sidebar', 'details', 'phoneSetup']

/** Does a typed query find this row's words? An empty query finds everything. */
const finds = (q: string, terms: string) => q === '' || terms.includes(q)

export function CommandPalette(props: CommandPaletteProps) {
  const {
    open,
    onClose,
    features,
    threads,
    onOpenEpic,
    selectedFeatureId,
    onSelect,
    onOpenSettings,
    onOpenProjectChat,
    onOpenNote,
    onOpenQueue,
    questionsWaiting = 0,
    onToggleSidebar,
    onToggleDetails,
    onOpenGlossary,
    onOpenPhoneSetup,
    nav,
  } = props
  const theme = useTheme()
  const phone = useIsPhone()
  // The phone's own Back closes it, as it does a Dialog.
  useBackStep(open && phone, () => {
    onClose()
    return true
  })
  // The open feature's header actions (you-always-know-what-s-waiting decision 8).
  const featureCommands = useFeatureCommands()

  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const rowRefs = useRef<(HTMLDivElement | null)[]>([])

  // Reset query + selection and grab focus each time the palette opens — again
  // a frame later, because a menu closing as the palette opens (Radix hands the
  // focus back to its trigger) would otherwise take it straight back.
  useEffect(() => {
    if (!open) return
    setQuery('')
    setActiveIndex(0)
    inputRef.current?.focus()
    const retry = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(retry)
  }, [open])

  // Escape closes the palette wherever the focus has wandered. The input's own
  // handler stops the key first (so a Dialog underneath never sees it); this
  // catches the rest.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // Any filter change snaps the active row back to the top.
  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  const q = query.trim().toLowerCase()

  const epicOf = useMemo(() => searchEpics(threads, features), [threads, features])
  const epics = useMemo(() => findEpics(threads, features, q), [threads, features, q])
  const filteredFeatures = useMemo(() => findFeatures(features, q, epicOf), [features, q, epicOf])

  const otherProjects = useMemo(
    () => (nav.projects ?? []).filter((p) => p.id !== nav.currentProjectId),
    [nav.projects, nav.currentProjectId],
  )
  const filteredProjects = useMemo(
    () => (q === '' ? otherProjects : otherProjects.filter((p) => p.name.toLowerCase().includes(q))),
    [otherProjects, q],
  )

  // The project-scoped rows' terms live in lib/ because they are the
  // searchable half of their discoverability, and are tested there.
  const actions = useMemo<Action[]>(() => {
    const nextTheme = theme.resolved === 'dark' ? 'light' : 'dark'
    const all: (Action & { shows: boolean })[] = [
      ...(onOpenQueue && questionsWaiting > 0
        ? [
            {
              kind: 'queue' as const,
              shows: finds(q, 'answer questions waiting queue grill'),
              glyph: <IconMessage />,
              label: `Answer ${questionsWaiting} waiting ${questionsWaiting === 1 ? 'question' : 'questions'}`,
              kbd: 'G',
              run: onOpenQueue,
            },
          ]
        : []),
      {
        // New is a conversation (decisions.md #12): the chat's terms already
        // answer to the words someone types looking to start one.
        kind: 'projectChat',
        shows: matchesProjectChat(q),
        glyph: <IconOrchestrator />,
        label: 'Epics',
        run: onOpenProjectChat,
      },
      {
        kind: 'newNote',
        shows: finds(q, 'new note jot capture'),
        glyph: <IconPencil />,
        label: 'New note',
        kbd: shortcut('J'),
        run: onOpenNote,
      },
      {
        kind: 'settings',
        shows: finds(q, 'settings preferences'),
        glyph: <IconSettings />,
        label: 'Settings',
        run: onOpenSettings,
      },
      {
        kind: 'theme',
        shows: finds(q, `toggle theme dark light appearance ${nextTheme}`),
        glyph: theme.resolved === 'dark' ? <IconSun /> : <IconMoon />,
        label: `Switch to ${nextTheme} theme`,
        run: theme.toggle,
      },
      ...(onToggleSidebar
        ? [
            {
              kind: 'sidebar' as const,
              shows: finds(q, 'toggle sidebar hide show collapse expand'),
              glyph: <IconPanelLeft />,
              label: 'Toggle sidebar',
              kbd: shortcut('B'),
              run: onToggleSidebar,
            },
          ]
        : []),
      ...(onToggleDetails
        ? [
            {
              kind: 'details' as const,
              shows: finds(q, 'toggle details panel inspector hide show'),
              glyph: <IconPanelRight />,
              label: 'Toggle details panel',
              run: onToggleDetails,
            },
          ]
        : []),
      ...(onOpenGlossary
        ? [
            {
              kind: 'glossary' as const,
              shows: finds(q, GLOSSARY_TERMS),
              glyph: <IconList />,
              label: 'Glossary',
              run: onOpenGlossary,
            },
          ]
        : []),
      ...(onOpenPhoneSetup
        ? [
            {
              kind: 'phoneSetup' as const,
              shows: finds(q, PHONE_SETUP_TERMS),
              glyph: <IconPhone />,
              label: 'Use runcastle on your phone',
              run: onOpenPhoneSetup,
            },
          ]
        : []),
      {
        kind: 'home',
        shows: finds(q, 'all projects home'),
        glyph: <IconFolder />,
        label: 'All projects',
        run: nav.goHome,
      },
      {
        kind: 'openProject',
        shows: finds(q, 'open a project'),
        glyph: <IconPlus />,
        label: 'Open a project…',
        run: nav.showOpen,
      },
    ]
    return all.filter((a) => a.shows && !(phone && COMPUTER_ONLY.includes(a.kind)))
  }, [
    q,
    theme.resolved,
    theme.toggle,
    onOpenProjectChat,
    onOpenNote,
    onOpenQueue,
    questionsWaiting,
    onOpenSettings,
    onToggleSidebar,
    onToggleDetails,
    onOpenGlossary,
    onOpenPhoneSetup,
    nav,
    phone,
  ])

  const commands = useMemo(
    () => (featureCommands?.commands ?? []).filter((c) => finds(q, c.label.toLowerCase())),
    [featureCommands, q],
  )

  const rows = useMemo<Row[]>(() => {
    const r: Row[] = commands.map((command) => ({ kind: 'command' as const, command }))
    for (const epic of epics) r.push({ kind: 'epic', epic })
    for (const f of filteredFeatures) r.push({ kind: 'feature', feature: f })
    for (const p of filteredProjects) r.push({ kind: 'project', id: p.id, name: p.name })
    for (const action of actions) r.push({ kind: 'action', action })
    return r
  }, [commands, epics, filteredFeatures, filteredProjects, actions])

  const featureAhead = usePrefetchProps()
  const threadAhead = usePrefetchThreadProps()

  if (!open) return null

  /** What loads a row's chat ahead: an epic's or a feature's, resting on it or choosing it. */
  const ahead = (row: Row | undefined): Partial<PrefetchProps> =>
    row?.kind === 'epic' ? threadAhead(row.epic.id) : row?.kind === 'feature' ? featureAhead(row.feature.id) : {}

  const move = (delta: number) => {
    if (rows.length === 0) return
    const next = (activeIndex + delta + rows.length) % rows.length
    setActiveIndex(next)
    rowRefs.current[next]?.scrollIntoView({ block: 'nearest' })
  }

  const activate = (index: number) => {
    const row = rows[index]
    if (!row) return
    // Enter chooses a row no click reached.
    ahead(row).onClickCapture?.()
    switch (row.kind) {
      // A disabled action stays listed with its reason, and does nothing.
      case 'command':
        if (row.command.disabled) return
        row.command.run()
        break
      case 'epic':
        onOpenEpic(row.epic.id)
        break
      case 'feature':
        onSelect(row.feature.id)
        break
      case 'project':
        nav.enterProject(row.id)
        break
      case 'action':
        row.action.run()
        break
    }
    onClose()
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      move(1)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      move(-1)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      activate(activeIndex)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      // The palette can sit above Dialog-owned overlays such as Settings. Do
      // not let this same Escape reach Dialog's window listener after the
      // palette unmounts and focus returns to the overlay underneath it.
      e.stopPropagation()
      onClose()
    }
  }

  const commandsEnd = commands.length
  const epicsEnd = commandsEnd + epics.length
  const featuresEnd = epicsEnd + filteredFeatures.length
  const projectsEnd = featuresEnd + filteredProjects.length

  // The row the keyboard is on. A phone has none until something is typed:
  // a lit first row would read as chosen.
  const lit = (i: number) => i === activeIndex && (!phone || q !== '' || i > 0)

  /** One row: on a phone `trailing` moves under the name, in a taller row. */
  const item = (
    i: number,
    key: string,
    glyph: ReactNode,
    label: string,
    trailing: ReactNode,
    title: string = label,
    disabled = false,
  ) => (
    <div
      key={key}
      ref={(el) => {
        rowRefs.current[i] = el
      }}
      role="option"
      aria-selected={i === activeIndex}
      aria-disabled={disabled || undefined}
      data-selected={lit(i)}
      className={cx(
        FLOATING_ITEM,
        FLOATING_ITEM_MARKED,
        'hover:bg-transparent',
        phone ? 'min-h-13 gap-3 active:bg-fill' : 'min-h-8',
        disabled && 'text-text-tertiary',
      )}
      onMouseMove={() => i !== activeIndex && setActiveIndex(i)}
      onClick={() => activate(i)}
      onPointerEnter={ahead(rows[i]).onPointerEnter}
      onPointerLeave={ahead(rows[i]).onPointerLeave}
    >
      {glyph}
      {phone ? (
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate">{label}</span>
          {trailing}
        </span>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate" title={title}>
            {label}
          </span>
          {trailing}
        </>
      )}
    </div>
  )

  const group = (label: string) => <div className={cx(FLOATING_LABEL, 'pt-2.5')}>{label}</div>
  /** A row's leading icon, in the quiet icon colour; an epic's keeps its own. */
  const slot = (glyph: ReactNode, quiet = true) => (
    <span
      className={cx(
        'inline-flex shrink-0 items-center justify-center [&>svg]:size-4',
        phone ? 'size-5' : 'size-4',
        quiet && '[&_svg]:text-icon',
      )}
    >
      {glyph}
    </span>
  )
  const aside = (words: ReactNode) => <span className="shrink-0 truncate text-xs text-text-tertiary">{words}</span>
  const keys = (kbd: string | undefined) => (kbd && !phone ? <Kbd>{kbd}</Kbd> : null)

  /** A feature's epic and state: two columns on the desktop, one line under its name on a phone. */
  const featureAside = (f: FeatureListItem) => {
    const epic = epicOf(f)
    const words = featureStateWords(f)
    // Being open is its own fact, apart from its state (findings F10.8).
    const current = f.id === selectedFeatureId && <span className="shrink-0 text-text-secondary">Current</span>
    const its = epic && (
      <>
        <EpicGlyph small color={epic.color} icon={epic.icon} />
        <span className="min-w-0 truncate" title={`Epic: ${epic.title}`}>
          {epic.title}
        </span>
      </>
    )
    return phone ? (
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-text-tertiary">
        {its && (
          <>
            <span className="flex max-w-[60%] min-w-0 shrink-0 items-center gap-1">{its}</span>
            <span aria-hidden>·</span>
          </>
        )}
        {current}
        <span className="min-w-0 truncate">{words}</span>
      </span>
    ) : (
      <span className="flex shrink-0 items-center gap-3 text-xs text-text-tertiary">
        {current}
        <span className="flex w-40 items-center gap-1.5">{its}</span>
        <span className="w-42 truncate text-right" title={words}>
          {words}
        </span>
      </span>
    )
  }

  const placeholder = phone ? 'Search epics and features' : 'Search epics, features, projects, or jump to…'
  const results = (
    <div
      role="listbox"
      aria-label="Results"
      className={cx('min-h-0 flex-1 overflow-y-auto overscroll-contain p-1.5 [scrollbar-width:thin]', phone && 'pb-[max(12px,env(safe-area-inset-bottom))]')}
      // Scrolling by touch puts the on-screen keyboard away, so it stops covering the rows.
      onTouchMove={() => inputRef.current?.blur()}
    >
      {/* A group with nothing in it says nothing — not an empty heading. */}
      {featureCommands && commands.length > 0 && group(featureCommands.title)}
      {commands.map((c, i) =>
        item(
          i,
          `command-${c.key}`,
          slot(c.icon),
          c.label,
          c.disabled ? aside(c.disabled) : keys(c.kbd),
          c.disabled ? `${c.label} — ${c.disabled}` : c.label,
          !!c.disabled,
        ),
      )}
      {epics.length > 0 && group('Epics')}
      {epics.map((t, i) =>
        item(commandsEnd + i, t.id, slot(<EpicGlyph small={!phone} color={t.color} icon={t.icon} />, false), t.title, aside(epicShelfWords(t))),
      )}
      {filteredFeatures.length > 0 && group('Features')}
      {filteredFeatures.map((f, i) =>
        item(epicsEnd + i, f.id, slot(<FeatureProgressIcon f={f} label="" />), f.title, featureAside(f)),
      )}
      {filteredProjects.length > 0 && group('Projects')}
      {filteredProjects.map((p, j) => item(featuresEnd + j, p.id, slot(<IconFolder />), p.name, phone ? null : aside('Switch')))}

      {actions.length > 0 && group('Actions')}
      {actions.map((action, j) => item(projectsEnd + j, action.kind, slot(action.glyph), action.label, keys(action.kbd)))}

      {rows.length === 0 && <EmptyState compact icon={<IconSearch />} title="No matches" />}
    </div>
  )
  const field = (
    <input
      ref={inputRef}
      // `font-sans` because there is no preflight: an `<input>` keeps the
      // UA's own face and size unless it is told otherwise. 16px on a phone,
      // or iOS zooms the page into it.
      className={cx(
        'h-full min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-text outline-none placeholder:text-text-tertiary',
        phone ? 'text-[16px]' : 'text-base',
      )}
      placeholder={placeholder}
      value={query}
      onChange={(e) => setQuery(e.target.value)}
      onKeyDown={onKeyDown}
      aria-label={placeholder.replace('…', '')}
      enterKeyHint="go"
      autoCapitalize="off"
      autoCorrect="off"
      spellCheck={false}
    />
  )

  if (phone) {
    return (
      <div
        role="dialog"
        aria-label="Search"
        className="fixed inset-0 z-[300] flex animate-backdrop-in flex-col bg-surface pt-[env(safe-area-inset-top)] text-text"
      >
        <div className="flex h-13 shrink-0 items-center gap-1 border-b border-border px-1.5">
          <IconButton label="Close search" size="touch" icon={<IconArrowLeft />} onClick={onClose} />
          {field}
          {query !== '' && (
            <IconButton
              label="Clear"
              size="touch"
              icon={<IconX />}
              onClick={() => {
                setQuery('')
                inputRef.current?.focus()
              }}
            />
          )}
        </div>
        {results}
      </div>
    )
  }

  return (
    <div
      className="fixed inset-0 z-[300] flex animate-backdrop-in items-start justify-center bg-scrim px-4 pt-[12vh] pb-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-label="Command palette"
        className="flex max-h-[min(520px,76vh)] w-full max-w-[720px] animate-dialog-in flex-col overflow-hidden rounded-lg bg-surface-raised text-text shadow-dialog"
      >
        <div className="flex h-13 shrink-0 items-center gap-3 border-b border-border px-4">
          <IconSearch size={16} className="shrink-0 text-icon" />
          {field}
        </div>
        {results}
        <div className="flex shrink-0 items-center gap-4 border-t border-border px-4 py-2 text-xs text-text-tertiary">
          <span className="flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> to move
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>Enter</Kbd> to open
          </span>
          <span className="flex items-center gap-1.5">
            <Kbd>Esc</Kbd> to close
          </span>
        </div>
      </div>
    </div>
  )
}
