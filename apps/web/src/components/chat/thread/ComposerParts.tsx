import { useEffect, useState } from 'react'
import { modelFamily, type BackgroundTask, type ContextUsage, type Effort, type ModelChoice, type PlanEntry, type UsageLimit } from '../../../lib/chat-thread'
import { effortShown, groupModels } from '../../../lib/model-groups'
import {
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconChevronUp,
  IconClaude,
  IconCodex,
  IconDot,
  IconFlame,
  IconOrchestrator,
  IconStop,
  IconTerminal,
} from '../../../icons'
import { BARE_BUTTON, Button, IconButton, Spinner, cx } from '../../../ui'
import {
  Combobox,
  ComboboxAction,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '../../../ui/combobox'
import { Popover, PopoverContent, PopoverTrigger } from '../../../ui/popover'
import { SegmentedControl, Switch } from '../../../ui/choice'
import { useIsPhone } from '../../../lib/use-phone'
import { duration } from './Work'

/** An effort level in words, as the composer's picker and a feature card name it. */
export const EFFORT_LABEL: Record<Effort, string> = { minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' }

/** The composer footer's chips: quiet until hovered or open. */
const CHIP = cx(
  BARE_BUTTON,
  'flex h-7 min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-sm text-text-secondary',
  'transition-colors duration-(--dur-1) ease-app hover:bg-surface-hover hover:text-text data-[state=open]:bg-surface-hover data-[state=open]:text-text',
)

/** The levels as the picker's segments name them: short, so six sit on one row. */
const EFFORT_SHORT: Record<Effort, string> = { minimal: 'Min', low: 'Low', medium: 'Med', high: 'High', xhigh: 'X-high', max: 'Max' }

/**
 * The composer footer's one model control (a-better-message-box): what the
 * NEXT message runs on, said on one chip — the model, its effort, a flame
 * when fast mode is on — so the footer holds one thing on a phone and a
 * computer alike, and the model's name is all that ever shortens.
 *
 * It opens to the model list (searchable: type to filter, arrows and Enter to
 * pick, Esc to close; grouped by family with the newest of each in view and
 * older versions folded away, each with its one-line description), and under
 * the list, nearest the chip, the effort levels the model takes and fast mode
 * where the runtime offers it. Picking a model closes it; effort and fast
 * apply at once and leave it open. It works the same on a thread that has not
 * started: the choice rides its first message.
 */
export function ModelControls({
  runtime,
  models,
  model,
  onModel,
  effort,
  onEffort,
  fast,
  onFast,
  compact = false,
}: {
  runtime: 'claude-code' | 'codex'
  models: ModelChoice[]
  model: string
  onModel: (id: string) => void
  /** The level held for the thread; absent until one is chosen or reported. */
  effort: Effort | undefined
  onEffort: (e: Effort) => void
  fast: boolean
  onFast: (on: boolean) => void
  /**
   * The chip as its mark alone, for a phone's footer while a turn runs: the
   * clock, the meter, Attach, Stop and Send leave no room for a name, and the
   * choice is the next message's anyway. It opens to the same panel.
   */
  compact?: boolean
}) {
  const Glyph = runtime === 'codex' ? IconCodex : IconClaude
  const [query, setQuery] = useState('')
  const [showOlder, setShowOlder] = useState(false)
  const on = models.find((m) => m.id === model)
  // A model that does not take the level held shows the one it starts on.
  const shown = effortShown(on, effort)
  const isFast = !!on?.fast && fast
  const groups = groupModels(models)
  const older = groups.flatMap((g) => g.older)
  // A thread on an older model opens with it in view.
  const olderOpen = showOlder || query !== '' || older.some((m) => m.id === model)
  const name = on?.label ?? model
  const level = shown ? (shown === 'default' ? 'Default' : EFFORT_LABEL[shown]) : undefined
  const row = (m: ModelChoice) => (
    <ComboboxItem
      key={m.id}
      value={m.id}
      keywords={[m.label, modelFamily(m.label).family]}
      current={m.id === model}
      onSelect={() => onModel(m.id)}
    >
      <span className="flex min-w-0 flex-col py-0.5">
        <span className="truncate">{m.label}</span>
        {m.note && <span className="truncate text-xs text-text-tertiary">{m.note}</span>}
      </span>
    </ComboboxItem>
  )
  return (
    <Combobox
      onOpenChange={(open) => {
        if (open) return
        setQuery('')
        setShowOlder(false)
      }}
    >
      <ComboboxTrigger
        aria-label={['Model', name, level && `${level} effort`, isFast && 'fast mode'].filter(Boolean).join(', ')}
        className={CHIP}
      >
        <Glyph size={14} className="shrink-0 text-icon" />
        {!compact && <span className="truncate">{name}</span>}
        {!compact && level && <span className="shrink-0 text-text-tertiary">{level}</span>}
        {isFast && <IconFlame size={13} className="shrink-0 text-text" />}
        <IconChevronDown size={13} className="shrink-0 text-icon" />
      </ComboboxTrigger>
      <ComboboxContent side="top" align="start" className="w-[22rem]">
        <ComboboxInput placeholder="Search models" aria-label="Search models" value={query} onValueChange={setQuery} />
        <ComboboxList label="Models" className="max-h-72">
          <ComboboxEmpty>No model matches.</ComboboxEmpty>
          {groups.map((g) => (
            <ComboboxGroup key={g.family} heading={g.family}>
              {g.latest.map(row)}
            </ComboboxGroup>
          ))}
          {older.length > 0 &&
            (olderOpen ? (
              <ComboboxGroup heading="Older models">{older.map(row)}</ComboboxGroup>
            ) : (
              <ComboboxAction value="Older models" onSelect={() => setShowOlder(true)}>
                <IconChevronRight size={13} />
                Older models
                <span className="tabular-nums">{older.length}</span>
              </ComboboxAction>
            ))}
        </ComboboxList>
        {(shown || on?.fast) && (
          <div className="flex shrink-0 flex-col gap-2.5 border-t border-border-subtle p-3">
            {shown && (
              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-text-tertiary">Effort</span>
                <SegmentedControl
                  label="Effort"
                  size="sm"
                  // Up to seven levels on one row: tighter segments, so no label is cut.
                  className="w-full [&_[role=radio]]:px-0"
                  value={shown}
                  onChange={(next) => next !== 'default' && onEffort(next)}
                  items={[
                    ...(shown === 'default' ? [{ value: 'default' as const, label: 'Default' }] : []),
                    ...(on?.efforts ?? []).map((e) => ({ value: e, label: EFFORT_SHORT[e] })),
                  ]}
                />
              </div>
            )}
            {on?.fast && (
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1.5 text-sm text-text">
                  <IconFlame size={13} className="text-icon" />
                  Fast mode
                </span>
                <Switch aria-label="Fast mode" checked={fast} onChange={onFast} />
              </div>
            )}
          </div>
        )}
      </ComboboxContent>
    </Combobox>
  )
}

type Tone = 'danger' | 'warning' | 'quiet'

/** How full is too full, for the account's usage limits: amber from 65%, red from 85%. */
function fullness(percent: number): Tone {
  return percent >= 85 ? 'danger' : percent >= 65 ? 'warning' : 'quiet'
}

/**
 * Where a context starts to cost (`honest-token-counts` decision 8): every
 * message re-reads the whole context, so cost grows with its size, not with how
 * full the window is. Amber from 200k, red from 400k — or from 85% of a small
 * window, so a model that runs out first still warns before it does.
 */
const CONTEXT_WARN = 200_000
const CONTEXT_DANGER = 400_000

function contextTone(used: number, size: number): Tone {
  if (used >= CONTEXT_DANGER || (size > 0 && used / size >= 0.85)) return 'danger'
  return used >= CONTEXT_WARN ? 'warning' : 'quiet'
}

function Bar({ percent, tone = fullness(percent) }: { percent: number; tone?: Tone }) {
  const fill = { danger: 'bg-danger', warning: 'bg-warning', quiet: 'bg-text-secondary' }[tone]
  return (
    <span className="block h-1 w-full overflow-hidden rounded-full bg-border">
      <span className={cx('block h-full rounded-full', fill)} style={{ width: `${Math.min(100, percent)}%` }} />
    </span>
  )
}

/** A token count as the composer and the chat say it: 231k, 1.2M. */
export const k = (n: number) =>
  n >= 1_000_000 ? `${Number((n / 1_000_000).toFixed(1))}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n)

/**
 * How full the context is, as a small ring by Send; it opens to the numbers,
 * the thread's cost, the account's usage limits (Claude's /usage, Codex's
 * /status) and Compact now.
 */
export function ContextMeter({
  context,
  limits,
  plan,
  onCompact,
  onOpen,
}: {
  context: ContextUsage
  limits: UsageLimit[]
  /** Which account the runtime runs on: "Claude Max", "ChatGPT Pro". */
  plan?: string
  onCompact: () => void
  /** The popover opened: the limits are read again. */
  onOpen?: () => void
}) {
  const percent = Math.round((context.used / context.size) * 100)
  // A phone's footer row has no room for the bar beside the model, effort,
  // Attach and Send, so the number alone shows, coloured as the bar would be
  // (phone-fixes decision 4). The popover keeps its bar. The number is the
  // context's size, which is what the colour is about (honest-token-counts).
  const phone = useIsPhone()
  const tone = contextTone(context.used, context.size)
  return (
    <Popover onOpenChange={(open) => open && onOpen?.()}>
      <PopoverTrigger
        aria-label={`Context ${percent}% used`}
        className={cx(
          BARE_BUTTON,
          'flex h-7 cursor-pointer items-center gap-1.5 rounded-md text-xs tabular-nums text-text-tertiary',
          phone ? 'px-1' : 'px-1.5',
          'transition-colors duration-(--dur-1) ease-app hover:bg-surface-hover hover:text-text-secondary data-[state=open]:bg-surface-hover',
        )}
      >
        {!phone && (
          <span className="block w-5">
            <Bar percent={percent} tone={tone} />
          </span>
        )}
        <span className={cx(tone === 'warning' && 'text-warning', tone === 'danger' && 'text-danger')}>{k(context.used)}</span>
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-72 p-3">
        <div className="flex flex-col gap-3">
          <section className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between text-sm">
              <span className="font-medium text-text">Context</span>
              <span className="text-xs tabular-nums text-text-tertiary">
                {k(context.used)} of {k(context.size)} · {percent}%
              </span>
            </div>
            <Bar percent={percent} tone={tone} />
            {tone !== 'quiet' && (
              <span className="text-xs text-text-tertiary">
                Every message now re-reads the whole context. Compact now cuts the cost.
              </span>
            )}
            {context.costUsd !== undefined && (
              <span className="text-xs tabular-nums text-text-tertiary">This chat so far: ${context.costUsd.toFixed(2)}</span>
            )}
          </section>
          {limits.length > 0 && (
            <section className="flex flex-col gap-2 border-t border-border-subtle pt-3">
              <div className="flex items-baseline justify-between text-sm">
                <span className="font-medium text-text">Usage limits</span>
                {plan && <span className="text-xs text-text-tertiary">{plan}</span>}
              </div>
              {limits.map((l) => (
                <div key={l.label} className="flex flex-col gap-1">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="text-text-secondary">{l.label}</span>
                    <span className="tabular-nums text-text-tertiary">
                      {l.percent}% · resets {l.resets}
                    </span>
                  </div>
                  <Bar percent={l.percent} />
                </div>
              ))}
            </section>
          )}
          <Button size="sm" onClick={onCompact} className="self-start">
            Compact now
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/**
 * The agent's task list for the turn, pinned over the composer while it works
 * (ACP plan updates — Claude's todo list, Codex's plan). Closed it is one line:
 * the step in progress and how far along; open, every step. Background
 * commands the agent left running sit on the same strip, each with its Stop.
 */
export function PlanStrip({
  plan,
  tasks,
  onStopTask,
}: {
  plan: PlanEntry[]
  tasks: BackgroundTask[]
  /** Stop one background command; absent, a command shows without its Stop. */
  onStopTask?: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  // A command's running time ticks each second while any runs.
  const [now, setNow] = useState(() => Date.now())
  const ticking = tasks.length > 0
  useEffect(() => {
    if (!ticking) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [ticking])
  const done = plan.filter((p) => p.status === 'completed').length
  const current = plan.find((p) => p.status === 'in_progress')
  if (plan.length === 0 && tasks.length === 0) return null
  return (
    <div className="flex flex-col overflow-hidden rounded-t-lg border-b border-border-subtle text-sm animate-fade-in">
      {plan.length > 0 && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={cx(BARE_BUTTON, 'flex h-9 min-w-0 cursor-pointer items-center gap-2 px-4 text-left transition-colors duration-(--dur-1) ease-app hover:bg-surface-hover')}
        >
          <span className="shrink-0 text-xs tabular-nums text-text-tertiary">
            {done} of {plan.length}
          </span>
          <span className="min-w-0 flex-1 truncate text-text-secondary">{current?.content ?? 'All steps done'}</span>
          {open ? <IconChevronDown size={14} className="text-icon" /> : <IconChevronUp size={14} className="text-icon" />}
        </button>
      )}
      {open && (
        <ol className="m-0 flex list-none flex-col gap-0.5 px-4 pb-2 animate-fade-in">
          {plan.map((p) => (
            <li key={p.content} className="flex min-w-0 items-center gap-2 py-0.5">
              {p.status === 'completed' ? (
                <IconCheck size={13} className="shrink-0 text-success" />
              ) : p.status === 'in_progress' ? (
                <Spinner size="sm" />
              ) : (
                <IconDot size={13} className="shrink-0 text-text-disabled" />
              )}
              <span className={cx('min-w-0 truncate', p.status === 'completed' ? 'text-text-tertiary line-through' : p.status === 'in_progress' ? 'text-text' : 'text-text-secondary')}>
                {p.content}
              </span>
            </li>
          ))}
        </ol>
      )}
      {tasks.map((t) => (
        <div key={t.id} className="flex h-9 min-w-0 items-center gap-2 border-t border-border-subtle pr-2 pl-4 first:border-t-0">
          <IconTerminal size={13} className="shrink-0 text-icon" />
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-text-secondary">{t.title}</span>
          <span className="shrink-0 text-xs tabular-nums text-text-tertiary">running {duration(Math.max(0, Math.round((now - t.startedAt) / 1000)))}</span>
          {onStopTask && <IconButton label="Stop this command" icon={<IconStop size={12} />} size="sm" onClick={() => onStopTask(t.id)} />}
        </div>
      ))}
    </div>
  )
}

/**
 * The subagents running in this chat, on one thin line by the composer
 * (a-better-message-box): no scrolling up to see whether one still works.
 * One line names how many, the newest's task and how long it has run; with
 * several, a click lists each with its own time. Nothing shows while none runs.
 */
export function SubagentLine({ agents, edge = false }: { agents: BackgroundTask[]; /** On the box's top edge: a hairline under it. */ edge?: boolean }) {
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const ticking = agents.length > 0
  useEffect(() => {
    if (!ticking) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [ticking])
  if (agents.length === 0) return null
  const newest = agents.reduce((a, b) => (b.startedAt > a.startedAt ? b : a))
  const since = (t: BackgroundTask) => duration(Math.max(0, Math.round((now - t.startedAt) / 1000)))
  const many = agents.length > 1
  const what = many ? `${agents.length} subagents` : 'Subagent'
  return (
    <div data-subagent-line className={cx('flex flex-col text-xs animate-fade-in', edge && 'border-b border-border-subtle')}>
      <button
        type="button"
        aria-expanded={many ? open : undefined}
        disabled={!many}
        onClick={() => setOpen(!open)}
        className={cx(
          BARE_BUTTON,
          'flex h-8 min-w-0 items-center gap-2 px-4 text-left',
          many && 'cursor-pointer rounded-t-lg transition-colors duration-(--dur-1) ease-app hover:bg-surface-hover',
        )}
      >
        <Spinner size="sm" />
        <span className="shrink-0 text-text-secondary">{what}</span>
        <span className="min-w-0 flex-1 truncate text-text-tertiary">{newest.title || 'working'}</span>
        <span className="shrink-0 tabular-nums text-text-tertiary">{since(newest)}</span>
        {many && (open ? <IconChevronDown size={13} className="shrink-0 text-icon" /> : <IconChevronUp size={13} className="shrink-0 text-icon" />)}
      </button>
      {open && many && (
        <ol className="m-0 flex list-none flex-col px-4 pb-1.5 animate-fade-in">
          {agents.map((a) => (
            <li key={a.id} className="flex h-7 min-w-0 items-center gap-2">
              <IconOrchestrator size={13} className="shrink-0 text-icon" />
              <span className="min-w-0 flex-1 truncate text-text-secondary">{a.title || 'Untitled subagent'}</span>
              <span className="shrink-0 tabular-nums text-text-tertiary">{since(a)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}
