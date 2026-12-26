import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { DiffLine, FileChange, ToolCall, ToolKind, WorkStep } from '../../../lib/chat-thread'
import {
  IconAlert,
  IconArrowRight,
  IconChevronRight,
  IconCube,
  IconDoc,
  IconExternalLink,
  IconOrchestrator,
  IconPencil,
  IconSearch,
  IconSparkle,
  IconTerminal,
  IconTrash,
} from '../../../icons'
import { BARE_BUTTON, Spinner, cx } from '../../../ui'
import { INSET, WELL } from './surfaces'

const KIND_ICON: Record<ToolKind, (p: { size?: number; className?: string }) => ReactNode> = {
  read: IconDoc,
  edit: IconPencil,
  delete: IconTrash,
  move: IconArrowRight,
  search: IconSearch,
  execute: IconTerminal,
  think: IconSparkle,
  fetch: IconExternalLink,
  other: IconCube,
}

/** The verb a call reads with, past or in flight: "Read", "Reading". */
const KIND_VERB: Record<ToolKind, [done: string, doing: string]> = {
  read: ['Read', 'Reading'],
  edit: ['Edited', 'Editing'],
  delete: ['Deleted', 'Deleting'],
  move: ['Moved', 'Moving'],
  search: ['Searched', 'Searching'],
  execute: ['Ran', 'Running'],
  think: ['Thought', 'Thinking'],
  fetch: ['Fetched', 'Fetching'],
  other: ['Used', 'Using'],
}

/**
 * The verbs an ACP title can open with ("Read README.md", "Edit src/a.ts",
 * "Fetch https://…"), each said past or in flight. A title that opens with one
 * says its own verb, so the kind's is not put in front of it.
 */
const TITLE_VERB: Record<string, [done: string, doing: string]> = {
  Read: ['Read', 'Reading'],
  Write: ['Wrote', 'Writing'],
  Edit: ['Edited', 'Editing'],
  Delete: ['Deleted', 'Deleting'],
  Move: ['Moved', 'Moving'],
  Fetch: ['Fetched', 'Fetching'],
  Search: ['Searched', 'Searching'],
  Run: ['Ran', 'Running'],
  // codex-acp's own openings: "List files in 'src'", "View Image a.png", "Open page: …", "Find in page …", "Compact conversation".
  List: ['Listed', 'Listing'],
  View: ['Viewed', 'Viewing'],
  Open: ['Opened', 'Opening'],
  Find: ['Searched', 'Searching'],
  Compact: ['Compacted', 'Compacting'],
}

/** A title that opens in flight ("Editing files", codex-acp's edit row): the verb it says, with the call's own tense. */
const DOING_VERB = new Map(Object.values(TITLE_VERB).map((verb) => [verb[1], verb] as const))

/**
 * Titles that already read as a sentence, shown as they are: claude-agent-acp's
 * skill, task and plan rows, and codex-acp's review, image and subagent rows.
 */
const SENTENCE_TITLE =
  /^(Load skill|Create task|Update task|List tasks|Get task|Approve Plan|Exited Plan Mode|Asking for|Preparing file|Edit notebook|Terminal|Image generation|(Start|Interact with|Interrupt|Complete) subagent)\b/

/** An MCP tool's title: Claude's `mcp__server__tool`, codex-acp's `mcp.server.tool`. */
const MCP_TITLE = /^mcp__(.+)__([^_].*)$|^mcp\.(.+)\.([^.]+)$/

/** codex-acp's web search row, "Web search: <query>". */
const WEB_SEARCH = /^Web search(?::\s*(.*))?$/

/**
 * codex-acp's automatic review of an action the agent takes. One follows every
 * action, so an approved one folds away; one under way or one that stopped the
 * action is said in a person's words.
 */
const REVIEW_TITLE = 'Guardian Review'

/** A call the row list leaves out: a review that approved its action has nothing to say. */
const foldedAway = (call: ToolCall): boolean => call.title === REVIEW_TITLE && call.status === 'completed'

/** A command wrapped in its shell (`"…\pwsh.exe" -Command '…'`, `cmd /c …`, `bash -lc '…'`): the shell, then the script. */
const LAUNCHER = /^("[^"]+"|\S+)\s+(?:-(?:NoLogo|NoProfile|NonInteractive)\s+)*(?:-Command|-c|-lc|\/c)\s+([\s\S]+)$/i
const SHELLS = new Set(['pwsh', 'powershell', 'cmd', 'bash', 'zsh', 'sh'])

/** The command a shell launcher wraps, unquoted; any other command as it is. */
export function innerCommand(command: string): string {
  const m = LAUNCHER.exec(command.trim())
  const shell = m?.[1].replace(/"/g, '').split(/[\\/]/).pop()?.replace(/\.exe$/i, '').toLowerCase()
  if (!m || !shell || !SHELLS.has(shell)) return command
  const script = m[2].trim()
  return /^(['"])[\s\S]*\1$/.test(script) ? script.slice(1, -1) : script
}

/** "get_feature_context" → "get feature context". */
const inWords = (name: string): string => name.replace(/[_-]+/g, ' ').trim()

/**
 * What a call's row says: one verb, then what it acted on (in mono when that is
 * a path or a command). An MCP tool reads "runcastle: get feature context", an
 * internal tool by its name in words ("Used tool search"), never the raw name;
 * a command reads without the shell that launched it.
 */
export function callText(call: Pick<ToolCall, 'kind' | 'title' | 'status'>, running: boolean): { verb?: string; target: string; mono: boolean } {
  const tense = running ? 1 : 0
  if (call.title === REVIEW_TITLE) {
    const said = running ? "Checking with Codex's reviewer" : call.status === 'failed' ? "Stopped by Codex's reviewer" : "Checked by Codex's reviewer"
    return { target: said, mono: false }
  }
  if (call.kind === 'execute') call = { ...call, title: innerCommand(call.title) }
  const mcp = MCP_TITLE.exec(call.title)
  if (mcp) {
    const [server, tool] = mcp[1] !== undefined ? [mcp[1], mcp[2]] : [mcp[3], mcp[4]]
    return { target: `${inWords(server.replace(/^plugin_/, ''))}: ${inWords(tool)}`, mono: false }
  }
  if (SENTENCE_TITLE.test(call.title)) return { target: call.title, mono: false }
  const web = WEB_SEARCH.exec(call.title)
  if (web) return { verb: running ? 'Searching the web' : 'Searched the web', target: web[1] ?? '', mono: false }
  const [first, ...rest] = call.title.split(' ')
  const own = TITLE_VERB[first] ?? DOING_VERB.get(first)
  if (own) return { verb: own[tense], target: rest.join(' '), mono: true }
  // An internal tool's raw name (ToolSearch): its words.
  if (/^[A-Z][A-Za-z]+$/.test(call.title)) {
    return { verb: KIND_VERB[call.kind][tense], target: call.title.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(), mono: false }
  }
  return { verb: KIND_VERB[call.kind][tense], target: call.title, mono: true }
}

export function duration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const m = Math.floor(seconds / 60)
  return m < 60 ? `${m}m ${seconds % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`
}

/** A disclosure row: chevron, words, and what opens under it. Quiet until hovered. */
function Fold({
  head,
  open,
  onToggle,
  children,
}: {
  head: ReactNode
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className={cx(
          BARE_BUTTON,
          'group/fold -mx-2 flex h-7 min-w-0 cursor-pointer items-center gap-1.5 self-start rounded-md px-2 text-sm',
          'transition-colors duration-(--dur-1) ease-app hover:bg-fill',
          'text-text-tertiary hover:text-text-secondary',
        )}
      >
        {head}
        <IconChevronRight
          size={13}
          className={cx(
            'shrink-0 text-icon opacity-60 transition-transform duration-(--dur-2) ease-app group-hover/fold:opacity-100',
            open && 'rotate-90',
          )}
        />
      </button>
      {open && <div className="mt-1 flex min-w-0 flex-col gap-1.5 animate-fade-in">{children}</div>}
    </div>
  )
}

/**
 * One run of a turn's work: the tool calls, thinking and subagents between two
 * stretches of the agent's words. Live, each step shows as it lands — the call
 * in flight with its verb ("Running bun test"). Settled (as soon as words
 * follow it), it folds to one line saying what ran and how long it took,
 * "Ran 5 commands, read 2 files · 32s" ({@link workSummary}), so a thread reads as the conversation it was: every word in order, the work
 * folded between them. A run that is only thinking is one "Thought for …"
 * fold, not a fold inside a fold.
 *
 * While a subagent it started still runs (`running`), the fold stays closed
 * but its line says so, with a spinner: "Subagent running · <title>"
 * (the-status-tells-the-truth decision 4). A call still in flight when a
 * message went in below it is named the same way: "Running bun test".
 * Background commands never change it.
 */
export function WorkBlock({
  steps,
  seconds,
  live,
  running,
}: {
  steps: WorkStep[]
  seconds: number
  live?: boolean
  running?: { title: string; count: number }
}) {
  const [open, setOpen] = useState(false)
  if (live) return <Steps steps={steps} />
  const thoughts = steps.filter((s): s is Extract<WorkStep, { kind: 'thought' }> => s.kind === 'thought')
  if (thoughts.length === steps.length && thoughts.length > 0) {
    return <Thought seconds={Math.max(1, seconds)} text={thoughts.map((t) => t.text.trim()).join('\n\n')} />
  }
  const inFlight = steps.flatMap((s) => (s.kind === 'tools' ? s.calls : [])).findLast((c) => isRunning(c) && !foldedAway(c))
  return (
    <Fold
      open={open}
      onToggle={() => setOpen(!open)}
      head={
        inFlight ? (
          <CallInFlight call={inFlight} />
        ) : running && running.count > 0 ? (
          <>
            <Spinner size="sm" />
            <span className="min-w-0 truncate">{stillRunning(running)}</span>
          </>
        ) : (
          <WorkHead summary={workSummary(steps)} seconds={seconds} />
        )
      }
    >
      <div className="border-l border-border pl-4">
        <Steps steps={steps} />
      </div>
    </Fold>
  )
}

/**
 * A settled run's line: what ran, then its time, muted (decisions 1, 7) —
 * "Ran 5 commands, read 2 files · 32s". One line: the summary gives way first.
 * A run with nothing to count still says how long it took.
 */
function WorkHead({ summary, seconds }: { summary: string; seconds: number }) {
  if (!summary) return <span>Worked for {duration(seconds)}</span>
  return (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="min-w-0 truncate">{summary}</span>
      <span data-work-time className="shrink-0 tabular-nums opacity-70">
        · {duration(seconds)}
      </span>
    </span>
  )
}

/** A fold's line while a call from it runs, worded as the call's own row: "Running bun test". */
function CallInFlight({ call }: { call: ToolCall }) {
  const { verb, target, mono } = callText(call, true)
  return (
    <>
      <Spinner size="sm" />
      {verb && <span className="shrink-0">{verb}</span>}
      {target && <span className={cx('min-w-0 truncate', mono && 'font-mono text-xs')}>{target}</span>}
    </>
  )
}

/** A fold's line while subagents from it run: "Subagent running · Build mocks", "2 subagents running · Build mocks +1". */
function stillRunning({ title, count }: { title: string; count: number }): string {
  const what = count === 1 ? 'Subagent running' : `${count} subagents running`
  if (!title) return what
  return `${what} · ${title}${count > 1 ? ` +${count - 1}` : ''}`
}

function Steps({ steps }: { steps: WorkStep[] }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {steps.map((s) => {
        switch (s.kind) {
          case 'tools':
            return <Calls key={s.id} calls={s.calls} />
          case 'thought':
            return <Thought key={s.id} seconds={s.seconds} text={s.text} />
          case 'subagent':
            return <Subagent key={s.id} title={s.title} status={s.status} calls={s.calls} />
        }
      })}
    </div>
  )
}

function Thought({ seconds, text }: { seconds: number; text: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Fold
      open={open}
      onToggle={() => setOpen(!open)}
      head={
        <>
          <IconSparkle size={14} className="shrink-0 text-icon" />
          <span>Thought for {duration(seconds)}</span>
        </>
      }
    >
      <p className="m-0 border-l border-border pl-4 text-sm leading-[22px] text-text-tertiary italic">{text}</p>
    </Fold>
  )
}

/**
 * A subagent the turn delegated to, as a card (the-chat-looks-the-part
 * decision 13): it is its own piece of work, not one more line. Its head says
 * what it was asked and how many calls it made; while it runs, the call in
 * flight shows under the head; opened, every call, grouped as the turn's are.
 */
function Subagent({ title, status, calls }: { title: string; status: ToolCall['status']; calls: ToolCall[] }) {
  const [open, setOpen] = useState(false)
  const running = status === 'in_progress' || status === 'pending'
  const shown = calls.filter((c) => !foldedAway(c))
  const inFlight = running ? shown.findLast((c) => c.status === 'in_progress' || c.status === 'pending') : undefined
  return (
    <div className={cx(WELL, 'my-1.5 flex min-w-0 flex-col overflow-hidden')}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cx(
          BARE_BUTTON,
          'group/fold flex h-10 min-w-0 cursor-pointer items-center gap-2 px-3 text-left text-sm',
          'transition-colors duration-(--dur-1) ease-app hover:bg-fill',
        )}
      >
        {/* One spinner per moment: the call in flight under the head has it, so the head keeps its glyph. */}
        {running && !inFlight ? <Spinner size="sm" /> : <IconOrchestrator size={14} className="shrink-0 text-icon" />}
        <span className="shrink-0 text-text-tertiary">Subagent</span>
        <span className={cx('min-w-0 truncate', running ? 'text-shimmer' : 'text-text-secondary')}>{title}</span>
        <span className="ml-auto shrink-0 text-xs tabular-nums text-text-tertiary">
          {shown.length} {shown.length === 1 ? 'call' : 'calls'}
        </span>
        <IconChevronRight
          size={13}
          className={cx('shrink-0 text-icon transition-transform duration-(--dur-2) ease-app', open && 'rotate-90')}
        />
      </button>
      {open ? (
        <div className="border-t border-border px-3 py-1.5 animate-fade-in">
          <Calls calls={calls} />
        </div>
      ) : (
        inFlight && (
          <ol className="m-0 list-none border-t border-border px-3 py-0.5">
            <CallRow call={inFlight} />
          </ol>
        )
      )}
    </div>
  )
}

/** Which calls fold together when they come one after another: looking around, changing files, running commands. */
type Family = 'explore' | 'change' | 'run'
const FAMILY: Partial<Record<ToolKind, Family>> = {
  read: 'explore',
  search: 'explore',
  fetch: 'explore',
  edit: 'change',
  delete: 'change',
  move: 'change',
  execute: 'run',
}

/** A call's family, or none for a call that reads as its own sentence (an MCP tool, a skill, a review). */
function familyOf(call: ToolCall): Family | undefined {
  if (MCP_TITLE.test(call.title) || SENTENCE_TITLE.test(call.title) || WEB_SEARCH.test(call.title) || call.title === REVIEW_TITLE) return undefined
  return FAMILY[call.kind]
}

type CallRun = { kind: 'one'; call: ToolCall } | { kind: 'group'; family: Family; calls: ToolCall[] }

/** Calls in order, two or more of one family in a row folded into one run (decision 12). */
export function groupCalls(calls: ToolCall[]): CallRun[] {
  const runs: CallRun[] = []
  for (const call of calls.filter((c) => !foldedAway(c))) {
    const family = familyOf(call)
    const last = runs.at(-1)
    if (family && last?.kind === 'group' && last.family === family) last.calls.push(call)
    else if (family && last?.kind === 'one' && familyOf(last.call) === family)
      runs[runs.length - 1] = { kind: 'group', family, calls: [last.call, call] }
    else runs.push({ kind: 'one', call })
  }
  return runs
}

/** How a group reads, per kind inside it: [done, doing, noun, nouns]. */
const GROUP_WORDS: Partial<Record<ToolKind, [string, string, string, string]>> = {
  read: ['Read', 'Reading', 'file', 'files'],
  search: ['Searched for', 'Searching for', 'pattern', 'patterns'],
  fetch: ['Fetched', 'Fetching', 'page', 'pages'],
  edit: ['Edited', 'Editing', 'file', 'files'],
  delete: ['Deleted', 'Deleting', 'file', 'files'],
  move: ['Moved', 'Moving', 'file', 'files'],
  execute: ['Ran', 'Running', 'command', 'commands'],
}

const isRunning = (c: ToolCall): boolean => c.status === 'in_progress' || c.status === 'pending'

/**
 * A group's words: "Read 3 files, searched for 2 patterns", "Edited 5 files".
 * A file read or edited twice counts once. A kind with a call in flight reads
 * in the present: "Reading 4 files".
 */
export function groupText(calls: ToolCall[]): string {
  const kinds = [...new Set(calls.map((c) => c.kind))]
  return sentence(
    kinds.map((kind) => {
      const words = GROUP_WORDS[kind]
      return words ? countWords(words, calls.filter((c) => c.kind === kind)) : ''
    }),
  )
}

/** The file a call acted on. A file read in two ranges ("a.ts (1 - 5)", "a.ts (6 - 10)") is one file. */
const fileOf = (c: ToolCall): string => c.diff?.path ?? callText(c, false).target.replace(/\s+\(\d+\s*-\s*\d+\)$/, '')

/** Calls of one kind counted in its words, "Read 3 files": files once each, anything else per call; present while one is in flight. */
function countWords(words: [string, string, string, string], of: ToolCall[]): string {
  const n = words[2] === 'file' ? new Set(of.map(fileOf)).size : of.length
  return `${of.some(isRunning) ? words[1] : words[0]} ${n} ${n === 1 ? words[2] : words[3]}`
}

/** Phrases as one line: the first capitalised, the rest lower-case, joined by commas; empty ones left out. */
function sentence(phrases: string[]): string {
  return phrases
    .filter(Boolean)
    .map((said, i) => (i === 0 ? said.charAt(0).toUpperCase() + said.slice(1) : said.charAt(0).toLowerCase() + said.slice(1)))
    .join(', ')
}

/**
 * What a settled run of work did, counted (calmer-worker-chats decisions 1,
 * 8): "Ran 5 commands, read 2 files, edited 1 file". Always in one order —
 * commands, files read, files edited (edits, deletes and moves), searches,
 * pages fetched, subagents, other tools — so the eye lands in the same place
 * on every row. A file read or edited twice counts once; a subagent counts as
 * one, its own calls left to its card; an MCP tool, a skill or any other call
 * is "used N tools". Codex's automatic reviews are not counted. Empty when
 * nothing in the run is a call (thinking only).
 */
export function workSummary(steps: WorkStep[]): string {
  const calls = steps.flatMap((s) => (s.kind === 'tools' ? s.calls : [])).filter((c) => c.title !== REVIEW_TITLE)
  // A web search reads as a search; any call that reads as its own sentence (MCP, skills) is one more tool.
  const web = (c: ToolCall) => WEB_SEARCH.test(c.title)
  const own = (c: ToolCall) => !web(c) && (MCP_TITLE.test(c.title) || SENTENCE_TITLE.test(c.title))
  const of = (...kinds: ToolKind[]) => calls.filter((c) => !own(c) && !web(c) && kinds.includes(c.kind))
  const settled = (cs: ToolCall[]) => cs.map((c) => ({ ...c, status: 'completed' as const }))
  const count = (words: [string, string, string, string], cs: ToolCall[]) => (cs.length ? countWords(words, settled(cs)) : '')
  const searches = [...of('search'), ...calls.filter(web)]
  const subagents = steps.filter((s) => s.kind === 'subagent').length
  const others = calls.filter((c) => own(c) || ((c.kind === 'other' || c.kind === 'think') && !web(c)))
  return sentence([
    count(GROUP_WORDS.execute!, of('execute')),
    count(GROUP_WORDS.read!, of('read')),
    count(GROUP_WORDS.edit!, of('edit', 'delete', 'move')),
    count(GROUP_WORDS.search!, searches),
    count(GROUP_WORDS.fetch!, of('fetch')),
    subagents ? `ran ${subagents} ${subagents === 1 ? 'subagent' : 'subagents'}` : '',
    others.length ? `used ${others.length} ${others.length === 1 ? 'tool' : 'tools'}` : '',
  ])
}

const FAMILY_ICON: Record<Family, (p: { size?: number; className?: string }) => ReactNode> = {
  explore: IconSearch,
  change: IconPencil,
  run: IconTerminal,
}

/**
 * A run of calls of one family as one line, as Claude Code reads them:
 * "Edited 5 files +40 −12", opening to each call. While one is in flight the
 * line names it, so you see what is happening without opening it.
 */
function CallGroup({ family, calls }: { family: Family; calls: ToolCall[] }) {
  const [open, setOpen] = useState(false)
  const Icon = FAMILY_ICON[family]
  const inFlight = calls.findLast(isRunning)
  const failed = calls.filter((c) => c.status === 'failed').length
  const diffs = calls.flatMap((c) => c.diff?.lines ?? [])
  return (
    <li className="flex min-w-0 flex-col animate-fade-in">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cx(
          BARE_BUTTON,
          'group/call -mx-2 flex h-7 min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 text-left text-sm',
          'transition-colors duration-(--dur-1) ease-app hover:bg-fill',
        )}
      >
        {inFlight ? <Spinner size="sm" /> : <Icon size={14} className="shrink-0 text-icon" />}
        <span className={cx('shrink-0', inFlight ? 'text-shimmer' : 'text-text-tertiary')}>{groupText(calls)}</span>
        {inFlight && (
          <span className="min-w-0 truncate font-mono text-xs text-text-secondary">{callText(inFlight, true).target}</span>
        )}
        {family === 'change' && diffs.length > 0 && (
          <Delta added={diffs.filter((l) => l.op === '+').length} removed={diffs.filter((l) => l.op === '-').length} />
        )}
        {failed > 0 && <span className="shrink-0 text-danger-text">· {failed} failed</span>}
        <IconChevronRight
          size={13}
          className={cx('shrink-0 text-icon opacity-60 transition-all duration-(--dur-2) ease-app group-hover/call:opacity-100', open && 'rotate-90 opacity-100')}
        />
      </button>
      {open && (
        <ol className="m-0 mt-0.5 mb-1 flex list-none flex-col border-l border-border p-0 pl-4 animate-fade-in">
          {calls.map((c) => (
            <CallRow key={c.id} call={c} />
          ))}
        </ol>
      )}
    </li>
  )
}

/** A step's calls: single calls as rows, runs of one family as one line each. */
function Calls({ calls }: { calls: ToolCall[] }) {
  const runs = groupCalls(calls)
  if (runs.length === 0) return null
  return (
    <ol className="m-0 flex list-none flex-col p-0">
      {runs.map((r) =>
        r.kind === 'one' ? <CallRow key={r.call.id} call={r.call} /> : <CallGroup key={r.calls[0].id} family={r.family} calls={r.calls} />,
      )}
    </ol>
  )
}

/** One call: verb, then its target in mono; output and diffs open under it. */
function CallRow({ call }: { call: ToolCall }) {
  const [open, setOpen] = useState(false)
  const Icon = KIND_ICON[call.kind]
  const running = call.status === 'in_progress' || call.status === 'pending'
  const failed = call.status === 'failed'
  const hasDetail = !!call.output || call.outputAt !== undefined || !!call.diff
  const added = call.diff?.lines.filter((l) => l.op === '+').length ?? 0
  const removed = call.diff?.lines.filter((l) => l.op === '-').length ?? 0
  const text = callText(call, running)
  const row = (
    <>
      {running ? (
        <Spinner size="sm" />
      ) : failed ? (
        <IconAlert size={14} className="shrink-0 text-danger" />
      ) : (
        <Icon size={14} className="shrink-0 text-icon" />
      )}
      {text.verb && (
        <span className={cx('shrink-0 text-sm', running ? 'text-shimmer' : failed ? 'text-danger-text' : 'text-text-tertiary')}>{text.verb}</span>
      )}
      {text.target && (
        <span
          className={cx(
            'min-w-0 truncate',
            text.mono ? 'font-mono text-xs' : 'text-sm',
            failed ? 'text-danger-text' : text.verb ? 'text-text-secondary' : running ? 'text-shimmer' : 'text-text-tertiary',
          )}
        >
          {text.target}
        </span>
      )}
      {call.diff && <Delta added={added} removed={removed} />}
      {hasDetail && (
        <IconChevronRight
          size={13}
          className={cx('shrink-0 text-icon opacity-0 transition-all duration-(--dur-2) ease-app group-hover/call:opacity-100', open && 'rotate-90 opacity-100')}
        />
      )}
    </>
  )
  return (
    <li className="flex min-w-0 flex-col animate-fade-in">
      {hasDetail ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={cx(
            BARE_BUTTON,
            'group/call -mx-2 flex h-7 min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 text-left',
            'transition-colors duration-(--dur-1) ease-app hover:bg-fill',
          )}
        >
          {row}
        </button>
      ) : (
        <div className="flex h-7 min-w-0 items-center gap-2">{row}</div>
      )}
      {open && call.diff && <DiffView lines={call.diff.lines} />}
      {open &&
        (call.output ? (
          <Output text={call.output} />
        ) : (
          call.outputAt !== undefined && <ReadOutput callId={call.id} at={call.outputAt} />
        ))}
    </li>
  )
}

export function Delta({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="shrink-0 font-mono text-xs tabular-nums">
      <span className="text-success-text">+{added}</span> <span className="text-danger-text">−{removed}</span>
    </span>
  )
}

function Output({ text }: { text: string }) {
  return (
    <pre className={cx(INSET, 'm-0 mt-1 mb-2 max-h-64 overflow-auto px-3 py-2 font-mono text-xs leading-[18px] whitespace-pre-wrap text-text-secondary')}>
      {text}
    </pre>
  )
}

/**
 * How an open call's row reads what the call printed (chats-open-in-an-instant
 * decision 1): the call and the index of the event that last added to it in,
 * the text up to there out. None outside a thread, where a call carries its own.
 */
export type LoadCallOutput = (callId: string, at: number) => Promise<string | null>
export const CallOutputContext = createContext<LoadCallOutput | null>(null)

/**
 * What a call printed, read as its row is opened. While the call still prints,
 * `at` moves on: one read runs at a time, the next asks for the newest text,
 * and the text shown stays until it lands (decision 3).
 */
function ReadOutput({ callId, at }: { callId: string; at: number }) {
  const load = useContext(CallOutputContext)
  const [text, setText] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const newest = useRef(at)
  newest.current = at
  const reading = useRef(false)
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])
  useEffect(() => {
    if (!load) return setFailed(true)
    if (reading.current) return
    const read = async (): Promise<void> => {
      reading.current = true
      for (let asked = -1; shown.current && asked !== newest.current; ) {
        asked = newest.current
        const printed = await load(callId, asked).catch(() => null)
        if (!shown.current) break
        setFailed(printed === null)
        if (printed !== null) setText(printed)
      }
      reading.current = false
    }
    void read()
  }, [callId, at, load])
  if (text !== null) return <Output text={text} />
  return <ReadLine>{failed ? 'This output could not be loaded.' : null}</ReadLine>
}

/** The line where a row's detail will be: that it is coming, or why it is not. */
function ReadLine({ children }: { children: string | null }) {
  return (
    <p role="status" className="m-0 mt-1 mb-2 flex items-center gap-2 px-2.5 text-xs text-text-tertiary">
      {children ?? (
        <>
          <Spinner />
          Loading…
        </>
      )}
    </p>
  )
}

const DIFF_LINE = {
  ' ': 'text-text-tertiary',
  '+': 'bg-[color-mix(in_oklab,var(--color-success)_12%,transparent)] text-text',
  '-': 'bg-[color-mix(in_oklab,var(--color-danger)_12%,transparent)] text-text-secondary',
} as const

const DIFF_GUTTER = {
  ' ': 'border-transparent',
  '+': 'border-success',
  '-': 'border-danger',
} as const

export function DiffView({ lines }: { lines: DiffLine[] }) {
  return (
    <div className={cx(INSET, 'mt-1 mb-2 max-h-80 overflow-auto py-1.5 font-mono text-xs leading-[20px]')}>
      {lines.map((l, i) => (
        <div key={i} className={cx('flex min-w-max border-l-2 pr-3 pl-2.5', DIFF_LINE[l.op], DIFF_GUTTER[l.op])}>
          <span className="w-4 shrink-0 select-none text-text-tertiary">{l.op === ' ' ? '' : l.op === '-' ? '−' : '+'}</span>
          <span className="whitespace-pre">{l.text || ' '}</span>
        </div>
      ))}
    </div>
  )
}

/** A path that, short of room, gives up its folders from the left and keeps the file name whole. */
export function FilePath({ path }: { path: string }) {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1
  return (
    <span title={path} className="flex min-w-0 flex-1 font-mono text-xs">
      {cut > 0 && (
        <span className="min-w-0 truncate text-text-tertiary [direction:rtl]">
          <bdi>{path.slice(0, cut)}</bdi>
        </span>
      )}
      <span className="shrink-0 text-text-secondary">{path.slice(cut)}</span>
    </span>
  )
}

/**
 * How a changes card reads one file's diff lines (chats-open-fast decision 5):
 * the turn end's index and the file's path in, its lines out (null when they
 * were never kept). None outside a thread, where a card's files carry their lines.
 */
export type LoadFileDiff = (at: number, path: string) => Promise<DiffLine[] | null>
export const FileDiffContext = createContext<LoadFileDiff | null>(null)

/** A file's diff in a changes card: its own lines, or read when it is opened, with a line while they come. */
function FileDiff({ file, at }: { file: FileChange; at: number | undefined }) {
  const load = useContext(FileDiffContext)
  const [read, setRead] = useState<DiffLine[] | 'loading' | 'missing'>(file.lines ?? 'loading')
  useEffect(() => {
    if (file.lines) return
    if (at === undefined || !load) return setRead('missing')
    let left = false
    load(at, file.path).then(
      (lines) => !left && setRead(lines ?? 'missing'),
      () => !left && setRead('missing'),
    )
    return () => {
      left = true
    }
  }, [file, at, load])
  if (Array.isArray(read)) return <DiffView lines={read} />
  return <ReadLine>{read === 'missing' ? 'This diff could not be loaded.' : null}</ReadLine>
}

/**
 * What a turn changed, under its final words: "2 changed files +29 −12", each
 * file a row that opens to its diff. The one card in a settled turn, because
 * it is the turn's result rather than its narration. A file's lines are read
 * when it is opened (`at`: the turn end they are asked for by).
 */
export function ChangesCard({ files, at }: { files: FileChange[]; at?: number }) {
  const [open, setOpen] = useState(false)
  const [file, setFile] = useState<string | null>(null)
  const added = files.reduce((n, f) => n + f.added, 0)
  const removed = files.reduce((n, f) => n + f.removed, 0)
  return (
    <div className={cx(WELL, 'flex flex-col overflow-hidden')}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cx(
          BARE_BUTTON,
          'flex h-10 cursor-pointer items-center gap-2 px-3 text-left text-sm text-text-secondary',
          'transition-colors duration-(--dur-1) ease-app hover:bg-fill',
        )}
      >
        <IconChevronRight size={14} className={cx('shrink-0 text-icon transition-transform duration-(--dur-2) ease-app', open && 'rotate-90')} />
        <span>
          {files.length} changed {files.length === 1 ? 'file' : 'files'}
        </span>
        <Delta added={added} removed={removed} />
      </button>
      {open && (
        <ul className="m-0 flex list-none flex-col border-t border-border p-1 animate-fade-in">
          {files.map((f) => (
            <li key={f.path} className="flex min-w-0 flex-col">
              <button
                type="button"
                aria-expanded={file === f.path}
                onClick={() => setFile(file === f.path ? null : f.path)}
                className={cx(
                  BARE_BUTTON,
                  'flex h-8 min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 text-left',
                  'transition-colors duration-(--dur-1) ease-app hover:bg-fill',
                )}
              >
                <IconDoc size={14} className="shrink-0 text-icon" />
                <FilePath path={f.path} />
                <Delta added={f.added} removed={f.removed} />
              </button>
              {file === f.path && (
                <div className="px-1">
                  <FileDiff file={f} at={at} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
