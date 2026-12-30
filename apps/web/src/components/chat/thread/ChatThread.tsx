import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { DragEvent, ReactNode } from 'react'
import type { ThreadItem, ThreadState } from '../../../lib/chat-thread'
import {
  IconAlert,
  IconBranchFrom,
  IconCheck,
  IconChevronDown,
  IconCopy,
  IconImage,
  IconMessage,
  IconOrchestrator,
  IconPencil,
  IconStop,
  IconX,
} from '../../../icons'
import { Button, Checkbox, EmptyState, IconButton, Spinner, cx } from '../../../ui'
import { useIsPhone } from '../../../lib/use-phone'
import { Markdown } from '../../Markdown'
import { ShownFiles } from './ShownFiles'
import { ThreadReviewPackage } from '../../review/ThreadReviewPackage'
import { DesignCardsItem, PlanCardItem } from '../../design/ThreadCards'
import { FeaturesCardItem, RuncastleDisplay, WorkersCardItem } from './FeatureCardItems'
import { SteeredNote } from './FeatureCards'
import { RAISED, WELL } from './surfaces'
import { k } from './ComposerParts'
import { CallOutputContext, ChangesCard, FileDiffContext, type LoadCallOutput, type LoadFileDiff, WorkBlock, duration } from './Work'
import { SettingsLink } from '../../settings/MessageWithSettingsLink'
import type { SettingsPage } from '../../../lib/settings'
import { FeatureSummaryCard } from '../../summary/FeatureSummary'

type ChangesItem = Extract<ThreadItem, { kind: 'changes' }>

/** How near the top a reader comes before the part of the thread before it is read. */
const OLDER_WITHIN_PX = 800

/** What a message's hover actions ask of the thread. */
export interface MessageActions {
  /** Rewind the conversation to just before this message and send `text` in its place. */
  onEdit?: (id: string, text: string, undoFiles: boolean) => void
  /** Start a new thread that carries the conversation up to here. */
  onBranch?: (id: string) => void
  /** Whether rewinding can also undo the agent's file changes (Claude's checkpoints). */
  canUndoFiles?: boolean
}

/**
 * One thread, read like a conversation (decision 7). Your messages sit on the
 * right; the agent's answer reads as prose at full width; a settled turn's work
 * folds to "Worked for 3m 43s" above its answer, and what the turn changed
 * follows it as one card. Hover a message for its actions: copy, edit (which
 * rewinds the thread to there), branch into a new thread.
 *
 * The composer floats over the thread's foot, which fades out beneath it.
 * Images dropped anywhere on the thread attach to the next message.
 */
export function ChatThread({
  items,
  state,
  emptyHint,
  empty,
  loading,
  actions,
  onDropImages,
  footer,
  tail,
  head,
  home,
  older,
  loadDiff,
  loadOutput,
}: {
  items: ThreadItem[]
  state: ThreadState
  emptyHint?: ReactNode
  /** What a thread with nothing in it shows instead of the plain "New thread". */
  empty?: ReactNode
  /** The thread's history is still being read: an empty thread is not yet a new one. */
  loading?: boolean
  actions?: MessageActions
  onDropImages?: (files: File[]) => void
  /** The composer, or what the agent waits on you for, docked at the foot. */
  footer: ReactNode
  /** A line under the last item, scrolling with the thread (the feature chat's waiting line). */
  tail?: ReactNode
  /** What stays atop the conversation, above its first item (a worker's assignment card). */
  head?: ReactNode
  /**
   * The project's home (a-home-screen-worth-opening decisions 7, 15): while
   * nothing is said, `backdrop` (the dot field) fills the panel behind it and
   * `below` (quick access) follows the heading; `centred` lifts the composer
   * under the heading, a computer's layout. The first message drops all three.
   */
  home?: { backdrop: ReactNode; below?: ReactNode; centred: boolean }
  /**
   * The part of the thread before its first item (chats-open-fast decision 4):
   * read as the reader scrolls near the top, with a quiet line while it comes,
   * and the reader's place kept as it lands.
   */
  older?: { has: boolean; loading: boolean; load: () => void }
  /** How a changes card reads a file's lines when it is opened. */
  loadDiff?: LoadFileDiff
  /** How a call's row reads what the call printed when it is opened. */
  loadOutput?: LoadCallOutput
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const foot = useRef<HTMLDivElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const [atBottom, setAtBottom] = useState(true)
  const [footH, setFootH] = useState(160)
  // The scrollbar's width, so the floating foot lines up with the column above it.
  const [gutter, setGutter] = useState(0)
  const [dragging, setDragging] = useState(false)

  useLayoutEffect(() => {
    const el = foot.current
    const sc = scroller.current
    if (!el || !sc) return
    const ro = new ResizeObserver(() => {
      setFootH(el.offsetHeight)
      setGutter(sc.offsetWidth - sc.clientWidth)
    })
    ro.observe(el)
    ro.observe(sc)
    return () => ro.disconnect()
  }, [])

  const atHome = home !== undefined && items.length === 0 && !loading
  const centred = atHome && home.centred

  // Where the thread was last scrolled to, by the reader or by the thread itself.
  const lastTop = useRef(0)
  const toFoot = (el: HTMLElement): void => {
    el.scrollTop = el.scrollHeight
    lastTop.current = el.scrollTop
  }

  useEffect(() => {
    const el = scroller.current
    if (el && atBottom && !atHome) toFoot(el)
  }, [items, state, atBottom, footH, atHome])

  // The home reads from its top (the heading, then quick access), never from
  // its foot; the first message hands the thread back to its foot.
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && atHome) {
      el.scrollTop = 0
      lastTop.current = 0
    }
  }, [atHome])

  // The thread grows after the scroll above — an image loads, a turn folds, a
  // message lays out — and a thread read at its foot stays at its foot through
  // all of it: the content's resize follows it down, and so does an image's
  // `load` (which does not bubble, so it is caught on the way down).
  const stick = useRef(atBottom)
  stick.current = atBottom && !atHome
  useLayoutEffect(() => {
    const el = scroller.current
    const inner = content.current
    if (!el || !inner) return
    const follow = () => {
      if (stick.current) toFoot(el)
    }
    const ro = new ResizeObserver(follow)
    ro.observe(inner)
    el.addEventListener('load', follow, true)
    return () => {
      ro.disconnect()
      el.removeEventListener('load', follow, true)
    }
  }, [])

  // The part before lands above the reader: the place they read at stays put,
  // whatever the browser's own scroll anchoring did. Measured as it was before
  // the items above it came, during the render they come in.
  const firstId = items[0]?.id
  const shownFirst = useRef(firstId)
  const before = useRef<{ height: number; top: number } | null>(null)
  if (firstId !== shownFirst.current) {
    const el = scroller.current
    before.current = el && shownFirst.current !== undefined ? { height: el.scrollHeight, top: el.scrollTop } : null
    shownFirst.current = firstId
  }
  useLayoutEffect(() => {
    const el = scroller.current
    const was = before.current
    before.current = null
    if (!el || !was || stick.current) return
    el.scrollTop = was.top + (el.scrollHeight - was.height)
    lastTop.current = el.scrollTop
  }, [firstId])

  // Near the top, the part before is read; and again if what landed still
  // leaves the reader near it.
  const olderRef = useRef(older)
  olderRef.current = older
  const nearTop = useCallback(() => {
    const el = scroller.current
    const o = olderRef.current
    if (el && o?.has && !o.loading && el.scrollTop < OLDER_WITHIN_PX) o.load()
  }, [])
  useEffect(() => {
    if (!atHome) nearTop()
  }, [older?.has, older?.loading, firstId, atHome, nearTop])

  // Only the reader leaves the foot, by scrolling up: the thread growing
  // beneath them moves no scroll position, so it never unsticks the thread.
  const onScroll = () => {
    const el = scroller.current
    if (!el) return
    const up = el.scrollTop < lastTop.current
    lastTop.current = el.scrollTop
    if (atHome) return
    nearTop()
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 32) setAtBottom(true)
    else if (up) setAtBottom(false)
  }

  const hasImages = (e: DragEvent) => [...e.dataTransfer.items].some((i) => i.type.startsWith('image/'))

  return (
    <div
      className="relative flex min-h-0 flex-1 flex-col"
      onDragOver={(e) => {
        if (!onDropImages || !hasImages(e)) return
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={(e) => {
        setDragging(false)
        const images = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'))
        if (images.length && onDropImages) {
          e.preventDefault()
          onDropImages(images)
        }
      }}
    >
      {home && <HomeBackdrop shown={atHome}>{home.backdrop}</HomeBackdrop>}
      <div
        ref={scroller}
        onScroll={onScroll}
        className="relative min-h-0 flex-1 overflow-y-auto px-6 [scrollbar-gutter:stable] [scrollbar-width:thin] [scrollbar-color:var(--color-border-strong)_transparent]"
      >
        <div
          ref={content}
          className={cx('mx-auto flex w-full max-w-(--content-max) flex-col pt-8', centred && 'min-h-full')}
          style={{ paddingBottom: centred ? 32 : footH + 56 }}
        >
          {head && <div className="sticky top-3 z-1 mb-10 flex min-w-0 flex-col">{head}</div>}
          {items.length === 0 && loading ? (
            // Held back a moment: a read that answers at once shows no flash of it.
            <p role="status" className="m-0 flex animate-fade-in items-center justify-center gap-2 pt-[12vh] text-sm text-text-tertiary [animation-delay:var(--dur-3)]">
              <Spinner />
              Loading the chat…
            </p>
          ) : atHome ? (
            // A computer's home stands in the middle of the panel, and starts at
            // its top when quick access is too tall for that.
            <div className={centred ? 'my-auto' : 'pt-[6vh]'}>
              {empty}
              {centred && <div className="mt-8">{footer}</div>}
              {home.below && <div className={centred ? 'mt-10' : 'mt-8'}>{home.below}</div>}
            </div>
          ) : items.length === 0 ? (
            <div className="pt-[12vh]">
              {empty ?? <EmptyState icon={<IconMessage />} title="New chat" hint={emptyHint} />}
            </div>
          ) : (
            <FileDiffContext.Provider value={loadDiff ?? null}>
              {older?.has && (
                // Its room is kept while there is more before, so the line coming and going moves nothing.
                <p
                  role={older.loading ? 'status' : undefined}
                  aria-hidden={!older.loading}
                  className={cx('m-0 flex h-5 items-center justify-center gap-2 mb-6 text-sm text-text-tertiary', !older.loading && 'invisible')}
                >
                  <Spinner />
                  Loading earlier messages…
                </p>
              )}
              <CallOutputContext.Provider value={loadOutput ?? null}>
                <ThreadItems items={items} actions={actions} locked={state !== 'idle'} />
              </CallOutputContext.Provider>
            </FileDiffContext.Provider>
          )}
          {tail && items.length > 0 && <div className="mt-3 flex min-w-0 flex-col">{tail}</div>}
        </div>
      </div>

      {/* The thread passes under the header softly, as it passes under the composer. */}
      {!atHome && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-6 bg-[linear-gradient(to_bottom,var(--color-surface),transparent)]"
          style={{ right: gutter }}
        />
      )}

      <div
        ref={foot}
        hidden={centred}
        className="pointer-events-none absolute inset-x-0 bottom-0 pb-4 pl-6"
        style={{ paddingRight: 24 + gutter }}
      >
        {/* The message box is glass: the thread reaches it and is gone by its lower edge. */}
        <div data-foot-fade className="absolute inset-x-0 top-0 bottom-0 bg-[linear-gradient(to_bottom,transparent_calc(100%-96px),var(--color-surface)_calc(100%-52px))]" />
        <div className="pointer-events-auto relative mx-auto w-full max-w-(--content-max)">
          {!atBottom && (
            // The wrapper is the solid ground; the button's own background is see-through.
            <span className="absolute -top-11 left-1/2 inline-flex -translate-x-1/2 animate-pop-in rounded-md bg-surface-raised shadow-popover">
              <IconButton
                label="Jump to the newest"
                icon={<IconChevronDown />}
                variant="secondary"
                onClick={() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' })}
              />
            </span>
          )}
          {!centred && footer}
        </div>
      </div>

      {dragging && (
        <div className="pointer-events-none absolute inset-3 z-10 grid place-items-center rounded-lg border-2 border-dashed border-accent bg-[color-mix(in_oklab,var(--color-accent)_8%,transparent)] animate-fade-in">
          <span className="flex items-center gap-2 rounded-md bg-surface-raised px-3 py-2 text-sm text-text shadow-popover">
            <IconImage size={16} className="text-accent" />
            Drop to attach to your message
          </span>
        </div>
      )}
    </div>
  )
}

/**
 * The thread's items, drawn once per change to them: memoised on the list, its
 * actions and whether a turn runs, so a key in the composer redraws none of
 * them, and each item is memoised on its own identity, so a streamed chunk
 * redraws only the item it changed.
 */
const ThreadItems = memo(function ThreadItems({
  items,
  actions,
  locked,
}: {
  items: ThreadItem[]
  actions: MessageActions | undefined
  locked: boolean
}) {
  return items.map((item, i) => {
    // A changes card belongs to the answer before it: the answer draws it,
    // so its hover actions hang under the card, not over it.
    if (item.kind === 'changes' && items[i - 1]?.kind === 'agent') return null
    const next = items[i + 1]
    return (
      <ItemRow
        key={item.id}
        item={item}
        gap={i === 0 ? undefined : opensTurn(item) ? 'mt-10' : 'mt-3'}
        actions={actions}
        locked={locked}
        {...(item.kind === 'agent' && lastWordsOfTurn(items, i) ? { turnWords: turnWords(items, i) } : {})}
        {...(item.kind === 'agent' && next?.kind === 'changes' ? { changes: next } : {})}
      />
    )
  })
})

/** One item in its row, redrawn only when something it shows changed. */
const ItemRow = memo(function ItemRow({
  gap,
  ...props
}: {
  item: ThreadItem
  gap: 'mt-10' | 'mt-3' | undefined
  actions: MessageActions | undefined
  locked: boolean
  changes?: ChangesItem
  turnWords?: string
}) {
  // Named for a jump to it: the status's click lands on the lead's newest
  // message or the newest full review package (lib/chat-jump.ts).
  const { item } = props
  return (
    <div
      className={cx('flex min-w-0 flex-col', gap)}
      data-thread-item={item.id}
      data-item-kind={item.kind}
      {...('older' in item && item.older ? { 'data-older': '' } : {})}
    >
      <Item {...props} />
    </div>
  )
})

function Item({
  item,
  actions,
  locked,
  changes,
  turnWords,
}: {
  item: ThreadItem
  actions?: MessageActions
  locked: boolean
  /** The changes card that follows an answer, drawn inside it. */
  changes?: ChangesItem
  /** On a turn's last words: all of the turn's words, for its Copy; they also carry the turn's Branch, model and time. */
  turnWords?: string
}) {
  switch (item.kind) {
    case 'user':
      return item.from === 'runcastle' ? (
        item.display ? (
          <RuncastleDisplay
            display={item.display}
            agentText={untagRuncastle(item.text)}
            {...(item.at !== undefined ? { at: item.at } : {})}
            {...(item.steered ? { steered: true } : {})}
            {...(item.older ? { older: true } : {})}
          />
        ) : item.steered ? (
          <div className="flex flex-col gap-1.5">
            <RuncastleLine text={item.text} />
            <SteeredNote />
          </div>
        ) : (
          <RuncastleLine text={item.text} />
        )
      ) : (
        <UserMessage item={item} actions={actions} locked={locked} />
      )
    case 'work':
      return <WorkBlock steps={item.steps} seconds={item.seconds} live={item.live} running={item.running} />
    case 'agent':
      return <AgentMessage item={item} actions={actions} {...(turnWords !== undefined ? { turnWords } : {})} {...(changes ? { changes } : {})} />
    case 'changes':
      return <ChangesCard files={item.files} {...(item.at !== undefined ? { at: item.at } : {})} />
    case 'shown':
      return <ShownFiles files={item.files} />
    case 'review_package':
      return <ThreadReviewPackage ticketId={item.ticketId} {...(item.featureId ? { featureId: item.featureId } : {})} {...(item.older ? { older: true } : {})} />
    case 'feature_summary':
      // A summary that closes a review is one card with the package as its lower half.
      return item.ticketId ? (
        <ThreadReviewPackage ticketId={item.ticketId} summary={item.summary} {...(item.featureId ? { featureId: item.featureId } : {})} />
      ) : (
        <FeatureSummaryCard summary={item.summary} />
      )
    case 'plan_card':
      return <PlanCardItem {...(item.older ? { older: true } : {})} {...(item.featureId ? { featureId: item.featureId } : {})} />
    case 'design_cards':
      return <DesignCardsItem designIds={item.designIds} older={item.older} {...(item.featureId ? { featureId: item.featureId } : {})} />
    case 'features_card':
      return <FeaturesCardItem rows={item.rows} />
    case 'workers_card':
      return <WorkersCardItem rows={item.rows} />
    case 'answered':
      return (
        <p className="m-0 flex min-w-0 items-center gap-1.5 text-sm text-text-tertiary">
          {item.denied ? <IconX size={14} className="shrink-0 text-icon" /> : <IconCheck size={14} className="shrink-0 text-icon" />}
          <span className="shrink-0">{item.what}</span>
          <span className="min-w-0 truncate text-text-secondary">{item.answer}</span>
        </p>
      )
    case 'stopped':
      return (
        <p className="m-0 flex items-center gap-1.5 text-sm text-text-tertiary">
          <IconStop size={13} className="shrink-0 text-icon" />
          Stopped by you
        </p>
      )
    case 'compacted':
      return <Divider>{compactedLine(item)}</Divider>
    case 'model':
      return (
        <Divider>
          Now on {item.model}
          {item.effort && ` · ${item.effort.charAt(0).toUpperCase()}${item.effort.slice(1)} effort`}
        </Divider>
      )
    case 'error':
      return <ThreadError>{item.message}</ThreadError>
    // Pushed questions' lines (questions-arrive-while-the-agent-works): the answer
    // the agent got, and a question it dropped, with its reason.
    case 'question_answered':
      return (
        <p className="m-0 flex min-w-0 items-center gap-1.5 text-sm text-text-tertiary">
          {item.skipped ? <IconX size={14} className="shrink-0 text-icon" /> : <IconCheck size={14} className="shrink-0 text-icon" />}
          <span className="min-w-0 max-w-[50%] shrink-0 truncate">
            {item.title}
            {item.changed ? ', changed:' : ':'}
          </span>
          <span className="min-w-0 truncate text-text-secondary">{item.answer}</span>
        </p>
      )
    case 'question_removed':
      return (
        <p className="m-0 flex min-w-0 items-center gap-1.5 text-sm text-text-tertiary">
          <IconX size={14} className="shrink-0 text-icon" />
          <span className="min-w-0 max-w-[50%] shrink-0 truncate">Dropped “{item.title}”</span>
          <span className="min-w-0 truncate text-text-secondary">{item.reason}</span>
        </p>
      )
    case 'notice':
      return <Divider>{item.setting ? <NoticeWithSetting text={item.text} setting={item.setting} /> : item.text}</Divider>
  }
}

/**
 * A notice whose phrase opens a setting (agents-are-woken-only-when-it-matters
 * decision 25: the usage limit's "carry on by itself"); plain text when the
 * phrase is not in it.
 */
function NoticeWithSetting({ text, setting }: { text: string; setting: { page: string; field: string; phrase: string } }) {
  const at = text.indexOf(setting.phrase)
  if (at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <SettingsLink location={{ page: setting.page as SettingsPage, field: setting.field }}>{setting.phrase}</SettingsLink>
      {text.slice(at + setting.phrase.length)}
    </>
  )
}

/** Why runcastle once compacted a chat by itself, as an older log's divider says it (lead-chats-stay-small decision 11). */
const COMPACTED_WHY = {
  planned: 'after planning',
  idle: 'while idle',
  resume: 'before resuming',
} as const


/**
 * The compaction divider: why runcastle did it, and the context size before
 * and after when known. The human's Compact now (and an older log's) reads as
 * it always has; one with no reason is the runtime's own, inside a long turn.
 */
function compactedLine(item: Extract<ThreadItem, { kind: 'compacted' }>): string {
  const base =
    item.trigger === 'manual'
      ? 'Chat compacted — earlier turns are summarised for the agent'
      : item.trigger === 'agent'
        ? 'Chat compacted by the agent between pieces of work'
        : `Chat compacted automatically ${item.trigger ? COMPACTED_WHY[item.trigger] : 'during a long turn'}`
  if (item.before === undefined) return base
  return `${base} · ${k(item.before)}${item.after !== undefined ? ` → ${k(item.after)}` : ''}`
}

/**
 * Whether an item opens a turn (decision 2): your message, runcastle's, or a
 * divider takes a turn's air above it; the rest of a turn — the work, the
 * answer, its changes, an answered ask — sits close under what it follows.
 */
/**
 * Whether the agent message at `at` is its turn's last words: no other agent
 * message follows it before the next message of yours.
 */
function lastWordsOfTurn(items: ThreadItem[], at: number): boolean {
  for (let n = at + 1; n < items.length; n++) {
    if (items[n].kind === 'user') return true
    if (items[n].kind === 'agent') return false
  }
  return true
}

/** Every stretch of words in the turn up to the agent message at `at`, in order, a blank line between. */
function turnWords(items: ThreadItem[], at: number): string {
  const said: string[] = []
  for (let n = at; n >= 0 && items[n].kind !== 'user'; n--) {
    const item = items[n]
    if (item.kind === 'agent') said.unshift(item.text.trim())
  }
  return said.join('\n\n')
}

function opensTurn(item: ThreadItem): boolean {
  return item.kind === 'user' || item.kind === 'compacted' || item.kind === 'model' || item.kind === 'notice'
}

function Divider({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-3 text-xs text-text-tertiary">
      <span className="h-px flex-1 bg-border" />
      {children}
      <span className="h-px flex-1 bg-border" />
    </div>
  )
}

/**
 * A message's actions, shown on hover or focus within it. They take no room
 * themselves: the turn's last words hang under it (`start`) in the 20px
 * that message reserves below (`AgentMessage`), so they never cover what follows; yours sit beside your bubble (`beside`),
 * because what follows it in the turn is only 12px away. A phone has no
 * hover, so there they are not shown at all: nothing in a chat needs them.
 */
function Actions({ align, children }: { align: 'start' | 'beside'; children: ReactNode }) {
  const phone = useIsPhone()
  if (phone) return null
  return (
    <div
      className={cx(
        'absolute z-1 flex gap-0.5 opacity-0 transition-opacity duration-(--dur-1) ease-app',
        'group-hover/msg:opacity-100 group-focus-within/msg:opacity-100',
        align === 'beside' ? 'right-full bottom-1.5 pr-1.5' : 'top-full -left-1.5 pt-2',
      )}
    >
      {children}
    </div>
  )
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <IconButton
      label={done ? 'Copied' : 'Copy'}
      icon={done ? <IconCheck /> : <IconCopy />}
      size="sm"
      onClick={() => {
        void navigator.clipboard?.writeText(text)
        setDone(true)
        window.setTimeout(() => setDone(false), 1200)
      }}
    />
  )
}

function UserMessage({
  item,
  actions,
  locked,
}: {
  item: Extract<ThreadItem, { kind: 'user' }>
  actions?: MessageActions
  locked: boolean
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(item.text)
  const [undoFiles, setUndoFiles] = useState(true)
  if (editing) {
    return (
      <div className={cx(RAISED, 'ml-auto flex w-full max-w-[85%] flex-col gap-2 p-3 animate-pop-in')}>
        <textarea
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={Math.min(8, draft.split('\n').length + 1)}
          className="w-full resize-none border-0 bg-transparent font-sans text-base text-text outline-none"
        />
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
          <span className="text-xs text-text-tertiary">Rewinds the chat to here and sends this instead.</span>
          {actions?.canUndoFiles && (
            <Checkbox checked={undoFiles} onChange={setUndoFiles} label="Also undo the agent’s file edits since — changes made by shell commands stay" />
          )}
          <span className="ml-auto flex gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={!draft.trim()}
              onClick={() => {
                setEditing(false)
                actions?.onEdit?.(item.id, draft, undoFiles)
              }}
            >
              Rewind and send
            </Button>
          </span>
        </div>
      </div>
    )
  }
  const buttons = !item.starting && !item.steered && (
    <Actions align="beside">
      <CopyButton text={item.text} />
      {actions?.onBranch && (
        <IconButton label="Branch into a new chat from here" icon={<IconBranchFrom />} size="sm" onClick={() => actions.onBranch?.(item.id)} />
      )}
      {actions?.onEdit && (
        <IconButton
          label={locked ? 'Edit — stop the turn first' : 'Edit and rewind to here'}
          icon={<IconPencil />}
          size="sm"
          disabled={locked}
          onClick={() => setEditing(true)}
        />
      )}
    </Actions>
  )
  return (
    <div className="group/msg flex flex-col items-end gap-1.5 animate-rise-in">
      {item.images && item.images.length > 0 && (
        <div className="relative flex flex-wrap justify-end gap-2">
          {item.images.map((img) => (
            <img
              key={img.id}
              src={img.src}
              alt={img.name}
              className="max-h-44 max-w-64 rounded-lg object-cover ring-1 ring-border"
            />
          ))}
          {!item.text && buttons}
        </div>
      )}
      {item.text && (
        <div className="relative max-w-[85%]">
          <div className={cx(WELL, 'px-3.5 py-2.5 text-base break-words whitespace-pre-wrap text-text')}>{item.text}</div>
          {buttons}
        </div>
      )}
      {item.starting ? (
        <span className="flex items-center gap-1.5 text-xs text-text-tertiary">
          <Spinner size="sm" />
          <span className="text-shimmer">Starting the agent…</span>
        </span>
      ) : (
        item.steered && <SteeredNote />
      )}
    </div>
  )
}

/**
 * A stretch of the agent's words, and the changes card its turn made when it
 * is the turn's last (the-chat-looks-the-part decision 11): one block, so the
 * hover actions hang under the card rather than over it. Only the turn's
 * last words carry actions: they copy the whole turn's words, branch, and
 * name the model and the turn's time, because a branch always carries the
 * whole turn. An earlier stretch has none and reserves no room.
 */
function AgentMessage({
  item,
  actions,
  changes,
  turnWords,
}: {
  item: Extract<ThreadItem, { kind: 'agent' }>
  actions?: MessageActions
  changes?: ChangesItem
  /** Set on the turn's last words: every word the turn said. */
  turnWords?: string
}) {
  const phone = useIsPhone()
  const lastWords = turnWords !== undefined
  const about = [lastWords ? item.model : undefined, lastWords && item.turnSeconds !== undefined ? duration(item.turnSeconds) : undefined].filter(Boolean)
  return (
    <div className={cx('group/msg relative flex flex-col gap-3 animate-fade-in', !phone && lastWords && 'mb-5')}>
      <Markdown source={item.text} size="base" tone="primary" breaks />
      {changes && <ChangesCard files={changes.files} {...(changes.at !== undefined ? { at: changes.at } : {})} />}
      {lastWords && (
        <Actions align="start">
          <CopyButton text={turnWords} />
          {actions?.onBranch && (
            <IconButton label="Branch into a new chat from here" icon={<IconBranchFrom />} size="sm" onClick={() => actions.onBranch?.(item.id)} />
          )}
          {about.length > 0 && <span className="self-center pl-1 text-xs text-text-tertiary">{about.join(' · ')}</span>}
        </Actions>
      )}
    </div>
  )
}

/**
 * The tag runcastle's prompts carry for the agent (`tagRuncastlePrompt`), on each
 * line of a gathered batch; the line already says who spoke.
 */
const RUNCASTLE_TAG = /^\s*\[runcastle\]\s*/gm

/** A runcastle line as the agent read it, without the tags that say who spoke. */
function untagRuncastle(text: string): string {
  return text.replace(RUNCASTLE_TAG, '')
}

/** How long a runcastle line's head may run before it is cut at a word: about one line of the column. */
const RUNCASTLE_HEAD_MAX = 140

/**
 * A runcastle line split into what shows and what folds: its first sentence of
 * its first line, cut at a word past {@link RUNCASTLE_HEAD_MAX}. A briefing's
 * state header, its quote of the main chat and its paths are all `rest`.
 */
function foldRuncastleText(text: string): { head: string; rest: boolean } {
  const firstLine = text.split('\n', 1)[0].trim()
  const sentence = /^.+?[.!?](?=\s|$)/.exec(firstLine)?.[0] ?? firstLine
  const space = sentence.lastIndexOf(' ', RUNCASTLE_HEAD_MAX)
  const head =
    sentence.length <= RUNCASTLE_HEAD_MAX
      ? sentence
      : `${sentence.slice(0, space > 0 ? space : RUNCASTLE_HEAD_MAX).replace(/[\s,;:]+$/, '')}…`
  return { head, rest: head !== text.trim() }
}

/**
 * Runcastle's own message to the agent (Go, a worker's handback, a thread's
 * briefing): one quiet line, not your bubble. A long one shows its first
 * sentence, the rest behind Show more.
 */
function RuncastleLine({ text: tagged }: { text: string }) {
  const text = untagRuncastle(tagged)
  const { head, rest } = foldRuncastleText(text)
  const [open, setOpen] = useState(false)
  return (
    <p className={cx('m-0 flex min-w-0 gap-2 text-sm text-text-tertiary', open ? 'items-start' : 'items-center')}>
      <span className="grid size-5 shrink-0 place-items-center rounded-sm bg-accent-subtle text-accent-text">
        <IconOrchestrator size={12} />
      </span>
      <span className={cx('min-w-0', open && 'whitespace-pre-wrap break-words')}>
        <span className="font-medium text-text-secondary">Runcastle</span> · {open ? text : head}
        {rest && (
          <>
            {' '}
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
              className="cursor-pointer whitespace-nowrap text-text-tertiary underline-offset-2 hover:text-text-secondary hover:underline"
            >
              {open ? 'Show less' : 'Show more'}
            </button>
          </>
        )}
      </span>
    </p>
  )
}

/** A failure the thread itself hit (the agent would not start, the runtime is signed out). */
export function ThreadError({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-start gap-2 text-sm text-danger-text">
      <IconAlert size={15} className="mt-0.5 shrink-0 text-danger" />
      <span className="min-w-0 flex-1 wrap-anywhere">{children}</span>
      {action}
    </div>
  )
}

/** One thread item as the thread draws it, for the docs pictures (apps/web/preview/docs-pages.tsx). */
export { Item as ThreadItemView, opensTurn }

/**
 * The home's backdrop, which fades out as the first message turns the home
 * into a chat, then leaves (a-home-screen-worth-opening decision 7).
 */
function HomeBackdrop({ shown, children }: { shown: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(shown)
  useEffect(() => {
    if (shown) return setMounted(true)
    const t = setTimeout(() => setMounted(false), 500)
    return () => clearTimeout(t)
  }, [shown])
  if (!shown && !mounted) return null
  return (
    <div
      aria-hidden
      data-home-backdrop=""
      className={cx('pointer-events-none absolute inset-0 transition-opacity duration-500', shown ? 'opacity-100' : 'opacity-0')}
    >
      {children}
    </div>
  )
}
