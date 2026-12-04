import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import type { ClipboardEvent, KeyboardEvent, ReactNode } from 'react'
import { rankNames, rankPaths } from '@runcastle/core'
import type { Attachment, SlashCommand, ThreadState } from '../../../lib/chat-thread'
import { IconDoc, IconPaperclip, IconSend, IconStop, IconX } from '../../../icons'
import { BARE_BUTTON, IconButton, Kbd, cx } from '../../../ui'
import { useIsPhone } from '../../../lib/use-phone'
// The global push, not `useToast()`: the composer also renders outside the
// toast provider (bare in its own tests), where a skipped-file toast simply drops.
import { pushToast } from '../../../lib/toast'
import { DOCK_FRAME } from './AskDock'
import { INSET } from './surfaces'

/**
 * The message box is quiet glass (a-better-message-box): the raised surface
 * every menu wears, lightly see-through, so the thread blurs softly behind it
 * as it passes under. Its shape, hairline and shadow stay the raised surface's.
 */
const GLASS = 'bg-surface-raised/70 backdrop-blur-xl'

/** The textarea grows to this many pixels, then scrolls. */
const MAX_HEIGHT = 280

/** "Only pictures can be attached: notes.pdf was left out" — every skipped file named. */
function skippedFilesMessage(names: readonly string[]): string {
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
  return `Only pictures can be attached: ${list} ${names.length === 1 ? 'was' : 'were'} left out`
}

type Suggest = { kind: 'command'; items: SlashCommand[]; query: string } | { kind: 'file'; items: string[]; query: string }

/**
 * The one place the human writes to the agent (decision 5). Enter sends,
 * Shift+Enter breaks the line, Esc stops a working turn, ↑ in an empty box
 * brings back your last message. `/` lists the session's commands and skills;
 * `@` finds a file in the worktree to point the agent at; images ride the
 * message as chips. A message sent while the agent works goes into the
 * running turn (steering), as typing does in Claude Code.
 *
 * On a phone (runcastle-on-your-phone decision 8) the on-screen keyboard's
 * Enter starts a new line and only Send sends; the keyboard hints and the
 * agent's guess go, and the controls are a thumb's size.
 *
 * Sending never waits on the agent: with no agent running, the message shows
 * at once and the agent starts behind it (decision 7). While the agent works,
 * a light travels the box's edge — the sidebar's working light.
 *
 * `top` holds what runs over the box: the line of running subagents, then the
 * plan strip.
 */
export function Composer({
  value,
  onChange,
  attachments = [],
  onAttach,
  onRemoveAttachment,
  commands = [],
  files = [],
  state,
  onSend,
  onStop,
  onRecall,
  suggestion: guess,
  placeholder,
  autoFocus,
  top,
  footer,
  meter,
  workingSince,
  label = 'Message',
  sendLabel = 'Send',
  sendIcon = <IconSend />,
  multiple = true,
  inputRef,
  locked = false,
  answering,
}: {
  value: string
  onChange: (v: string) => void
  attachments?: Attachment[]
  onAttach?: (files: File[]) => void
  onRemoveAttachment?: (id: string) => void
  commands?: SlashCommand[]
  /** The worktree's files, for `@`. */
  files?: string[]
  state: ThreadState
  onSend: () => void
  onStop?: () => void
  /** ↑ in an empty box: the last message you sent. */
  onRecall?: () => string | undefined
  /** The agent's guess at your next message, shown in an empty box; Tab takes it. */
  suggestion?: string
  placeholder?: string
  autoFocus?: boolean
  /** The box's top section: the plan strip (decision 4 of the-chat-looks-the-part). */
  top?: ReactNode
  /** The footer's left side: the model picker. Right of it sit the meter, attach and send. */
  footer?: ReactNode
  /** The context meter, first of the footer's right side. */
  meter?: ReactNode
  /** When the running turn began: "Working 1m 18s" sits beside Stop while it runs. */
  workingSince?: number
  /** The field's name, for a box that is not a message (a drive's note). */
  label?: string
  /** What the send button is called and wears, likewise. */
  sendLabel?: string
  sendIcon?: ReactNode
  /** Whether Attach takes several images at once. */
  multiple?: boolean
  /** The field, for a caller that focuses it (a selected area landing in the box). */
  inputRef?: RefObject<HTMLTextAreaElement | null>
  /**
   * Nothing can be written yet (a-new-feature-waits-for-start decision 7): the
   * box takes no input and says why, Send and Attach are off. What the caller
   * puts in `footer` and `meter` (the model and effort pickers) still works.
   */
  locked?: boolean
  /**
   * The box answers a question the agent pushed
   * (questions-arrive-while-the-agent-works): its own prompt, and, when the
   * agent has a pick, an empty Enter or Send takes it.
   */
  answering?: { prompt: string; phonePrompt?: string; onTakePick?: () => void; ghost?: ReactNode }
}) {
  const phone = useIsPhone()
  // The guess is taken with Tab, which a phone has not got.
  const suggestion = phone || locked ? undefined : guess
  const own = useRef<HTMLTextAreaElement>(null)
  const area = inputRef ?? own
  const picker = useRef<HTMLInputElement>(null)
  const [active, setActive] = useState(0)

  const slash = /(?:^|\s)\/(\S*)$/.exec(value)
  const at = /(?:^|\s)@(\S*)$/.exec(value)
  const suggest: Suggest | null = slash
    ? { kind: 'command', query: slash[1], items: rankNames(commands, (c) => c.name, slash[1]) }
    : at
      ? { kind: 'file', query: at[1], items: rankPaths(files, at[1], 8) }
      : null
  const listing = !locked && !!suggest && suggest.items.length > 0
  const count = suggest?.items.length ?? 0
  useEffect(() => setActive(0), [suggest?.kind, suggest?.query])

  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, MAX_HEIGHT)}px`
  }, [value])

  const typed = value.trim() !== '' || attachments.length > 0
  const takesPick = !locked && !typed && !!answering?.onTakePick
  const canSend = !locked && typed
  const working = state === 'working'
  const prompt = locked
    ? (placeholder ?? 'Start the agent first — it opens the chat')
    : answering
    ? phone
      ? (answering.phonePrompt ?? answering.prompt)
      : answering.prompt
    : working
    ? phone
      ? 'Steer the agent'
      : 'Steer the agent — this joins the running turn'
    : (placeholder ?? (phone ? 'Message the agent' : 'Message the agent — / for commands, @ for files'))
  const control = phone ? 'touch' : 'md'

  const take = (i: number) => {
    if (!suggest) return
    const before = value.slice(0, value.length - suggest.query.length)
    onChange(suggest.kind === 'command' ? `${before}${suggest.items[i].name} ` : `${before}${suggest.items[i]} `)
    area.current?.focus()
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (listing) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + count) % count)
        return
      }
      if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault()
        take(active)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        onChange(value.replace(/[/@]\S*$/, ''))
        return
      }
    }
    if (e.key === 'Tab' && !value && suggestion) {
      e.preventDefault()
      onChange(suggestion)
      return
    }
    if (e.key === 'ArrowUp' && !value) {
      const last = onRecall?.()
      if (last) {
        e.preventDefault()
        onChange(last)
      }
      return
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !phone) {
      e.preventDefault()
      if (canSend) onSend()
      else if (takesPick) answering?.onTakePick?.()
      return
    }
    if (e.key === 'Escape' && working) {
      e.preventDefault()
      onStop?.()
    }
  }

  /**
   * Attach the pictures among `list`, and name any other file left out rather
   * than dropping it silently (small-fixes-before-publish decision 11). Says
   * whether anything was attached: a paste with no picture stays a text paste.
   */
  const takeImages = (list: FileList | null | undefined): boolean => {
    const files = [...(list ?? [])]
    const images = files.filter((f) => f.type.startsWith('image/'))
    const skipped = files.filter((f) => !f.type.startsWith('image/')).map((f) => f.name)
    if (skipped.length > 0) pushToast(skippedFilesMessage(skipped))
    if (images.length === 0) return false
    onAttach?.(images)
    return true
  }
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    if (locked) return
    if (takeImages(e.clipboardData.files)) e.preventDefault()
  }

  return (
    <div className="flex flex-col">
      <div data-composer className={cx(DOCK_FRAME, GLASS, working && 'orbit-light')}>
        {top}
        {listing && suggest && (
          <ul
            role="listbox"
            aria-label={suggest.kind === 'command' ? 'Commands' : 'Files'}
            className="m-0 flex max-h-64 list-none flex-col overflow-y-auto border-b border-border p-1 [scrollbar-width:thin] [scrollbar-color:var(--color-border-strong)_transparent] animate-fade-in"
          >
            {suggest.items.map((item, i) => {
              const name = typeof item === 'string' ? item : `/${item.name}`
              return (
                <li key={name} role="option" aria-selected={i === active}>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => take(i)}
                    onMouseEnter={() => setActive(i)}
                    className={cx(
                      BARE_BUTTON,
                      'flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-md px-2 text-left text-sm',
                      phone ? 'h-11' : 'h-8',
                      i === active ? 'bg-fill' : '',
                    )}
                  >
                    {typeof item === 'string' ? (
                      <>
                        <IconDoc size={14} className="shrink-0 text-icon" />
                        <span className="min-w-0 truncate font-mono text-xs text-text">{item}</span>
                      </>
                    ) : (
                      <>
                        <span className="shrink-0 font-mono text-xs text-text">{name}</span>
                        <span className="min-w-0 truncate text-text-tertiary">{item.description}</span>
                      </>
                    )}
                    {i === active && !phone && <Kbd className="ml-auto">Tab</Kbd>}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pt-3">
            {attachments.map((a) => (
              <div
                key={a.id}
                className={cx(INSET, 'group relative size-16 overflow-hidden animate-pop-in')}
              >
                <img src={a.src} alt={a.name} className="size-full object-cover" />
                <IconButton
                  label="Remove image"
                  icon={<IconX size={12} />}
                  size="sm"
                  variant="secondary"
                  onClick={() => onRemoveAttachment?.(a.id)}
                  // Nothing hovers on a phone: there the button is always in view.
                  className={cx('absolute top-1 right-1', !phone && 'opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100')}
                />
              </div>
            ))}
          </div>
        )}
        <div className="relative">
          <textarea
            ref={area}
            rows={2}
            value={value}
            autoFocus={autoFocus && !locked}
            disabled={locked}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            placeholder={suggestion || (answering?.ghost && takesPick) ? '' : prompt}
            aria-label={label}
            // 16px on a phone, or iOS zooms the page in when the box takes the focus.
            className={cx(
              'block w-full resize-none border-0 bg-transparent px-4 pt-3.5 pb-1 font-sans text-text outline-none placeholder:text-text-tertiary disabled:cursor-not-allowed',
              phone ? 'text-lg' : 'text-base',
            )}
          />
          {answering?.ghost && takesPick && (
            <div aria-hidden className="pointer-events-none absolute inset-x-4 top-3.5 flex flex-col gap-0.5 animate-fade-in">
              {answering.ghost}
            </div>
          )}
          {suggestion && !value && (
            <span aria-hidden className="pointer-events-none absolute top-3.5 right-4 left-4 flex items-center gap-2 truncate text-base text-text-tertiary">
              <span className="truncate">{suggestion}</span>
              <Kbd>Tab</Kbd>
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 px-2 pt-1 pb-2">
          {footer}
          {/* Never squeezed: where the row is tight, the model name shortens first. */}
          <span className={cx('ml-auto flex shrink-0 items-center', phone ? 'gap-0.5' : 'gap-1')}>
            {working && <WorkingClock since={workingSince} bare={phone} />}
            {meter}
            <IconButton label="Attach images" icon={<IconPaperclip />} size={control} disabled={locked} onClick={() => picker.current?.click()} />
            <input
              ref={picker}
              type="file"
              accept="image/*"
              multiple={multiple}
              hidden
              onChange={(e) => {
                takeImages(e.target.files)
                e.target.value = ''
              }}
            />
            {working && (
              <IconButton label="Stop" {...(phone ? {} : { kbd: 'Esc' })} icon={<IconStop />} size={control} variant="secondary" onClick={onStop} />
            )}
            {takesPick ? (
              <IconButton
                label="Send my pick"
                {...(phone ? {} : { kbd: 'Enter' })}
                icon={sendIcon}
                size={control}
                variant="primary"
                onClick={answering?.onTakePick}
              />
            ) : (
              <IconButton
                label={answering ? 'Send your answer' : working ? 'Send into the running turn' : sendLabel}
                {...(phone ? {} : { kbd: 'Enter' })}
                icon={sendIcon}
                size={control}
                variant={canSend ? 'primary' : 'ghost'}
                disabled={!canSend}
                onClick={onSend}
              />
            )}
          </span>
        </div>
      </div>
    </div>
  )
}

/**
 * While a turn runs, what the thread's "Working" line used to say, said once
 * beside Stop (the-chat-looks-the-part decision 14): no spinner of its own —
 * the call in flight already spins in the thread, and the box's edge carries
 * the travelling light. The context meter stays beside it (a-better-message-box):
 * a long turn is when the context fills. On a phone the time alone shows.
 */
function WorkingClock({ since, bare = false }: { since?: number | undefined; /** The time alone, where the row is a phone's. */ bare?: boolean }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const secs = since ? Math.max(0, Math.round((now - since) / 1000)) : null
  return (
    <span role="status" className="flex items-center gap-1.5 px-1.5 text-xs text-text-tertiary">
      <span className={cx('text-shimmer', bare && secs !== null && 'sr-only')}>Working</span>
      {secs !== null && (
        <span className="tabular-nums">{secs >= 60 ? `${Math.floor(secs / 60)}m ${secs % 60}s` : `${secs}s`}</span>
      )}
    </span>
  )
}
