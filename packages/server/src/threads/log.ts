import { appendFileSync, closeSync, copyFileSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs'
import { open as openAsync } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { DiffLine, ThreadEvent, type ThreadEventBody } from '@runcastle/core'
import { sessionDir } from '@runcastle/core/paths'
import { publishLive } from '../services/bus'

/**
 * The thread log (chat-as-web-components; ADR-0015): one JSONL file per thread
 * in its session dir, one {@link ThreadEvent} per line, append-only. It is the
 * thread's record — opening a thread folds it with no agent process involved —
 * so it must stay readable whatever happened to the process that wrote it.
 */

/** Where a thread's log lives. */
export function threadLogPath(threadId: string): string {
  return join(sessionDir(threadId), 'thread.jsonl')
}

/** Whether the thread has a log at all; a terminal-era conversation has none. */
export function hasThreadLog(threadId: string): boolean {
  return existsSync(threadLogPath(threadId))
}

type TurnEnded = Extract<ThreadEventBody, { type: 'turn_ended' }>

/**
 * Where a turn end's diff text lives (chats-open-fast decision 3): one small
 * file per turn end beside the log, so the log itself stays small enough to
 * page. `id` is the event's `diffs`.
 */
function turnDiffsPath(threadId: string, id: string): string {
  return join(sessionDir(threadId), 'turn-diffs', `${id}.json`)
}

/**
 * A turn end as the log keeps it: its files' diff lines written to their own
 * file first, the event keeping each file's name and counts and naming that
 * file. A turn end with no lines is kept as it is.
 */
function withDiffsSaved(threadId: string, body: TurnEnded, index: number): TurnEnded {
  if (!body.files?.some((f) => f.lines?.length)) return body
  const id = `${index}-${Date.now().toString(36)}`
  const path = turnDiffsPath(threadId, id)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify({ files: body.files.map((f) => f.lines ?? []) }))
  return { ...body, files: body.files.map(({ lines: _lines, ...f }) => f), diffs: id }
}

/**
 * The diff lines of the `file`th file of a logged turn end: from the event
 * itself (a log written before the lines moved out), or from the file its
 * `diffs` names. Null when neither has them.
 */
export function turnDiffLines(threadId: string, e: Extract<ThreadEvent, { type: 'turn_ended' }>, file: number): DiffLine[] | null {
  const inline = e.files?.[file]?.lines
  if (inline) return inline
  if (!e.diffs) return null
  try {
    const saved = JSON.parse(readFileSync(turnDiffsPath(threadId, e.diffs), 'utf8')) as { files?: unknown[] }
    const parsed = DiffLine.array().safeParse(saved.files?.[file])
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/**
 * How long consecutive chunks of one message may keep joining the event they
 * started. A model streams a token at a time; one event per token would flood
 * both the log and the live bus for no reader's benefit.
 */
export const CHUNK_COALESCE_MS = 100

type Chunk = Extract<ThreadEvent, { type: 'agent_text' | 'thought' | 'tool' }>

interface LogState {
  /** The index the next event gets. */
  next: number
  /** A chunk still taking joiners, written once its window closes or anything else arrives. */
  pending?: { event: Chunk; timer: ReturnType<typeof setTimeout> }
}

const STATE_KEY = Symbol.for('runcastle.threads.log')
type GlobalWithLog = typeof globalThis & { [STATE_KEY]?: Map<string, LogState> }

/** Per-thread state, pinned on `globalThis` so a `bun --hot` reload keeps the indices. */
function states(): Map<string, LogState> {
  const g = globalThis as GlobalWithLog
  if (!g[STATE_KEY]) g[STATE_KEY] = new Map()
  return g[STATE_KEY]
}

/**
 * The thread's state, recovering the next index from the file's last event on
 * first use: a write never needs the rest of the log.
 */
function stateFor(threadId: string): LogState {
  let state = states().get(threadId)
  if (!state) {
    const last = findLastThreadEvent(threadId, () => true)
    state = { next: last ? last.i + 1 : 0 }
    states().set(threadId, state)
  }
  return state
}

function chunkKey(body: ThreadEventBody): string | null {
  if (body.type === 'agent_text') return `text:${body.messageId}`
  if (body.type === 'thought') return `thought:${body.thoughtId}`
  // A command's streamed output, and nothing else about its call.
  if (body.type === 'tool' && body.outputAppend !== undefined && Object.keys(body.call).length === 1) {
    return `output:${body.call.id}`
  }
  return null
}

/** Join a chunk to the held one of the same key. */
function joinChunk(held: Chunk, body: ThreadEventBody): void {
  if (held.type === 'tool' && body.type === 'tool') held.outputAppend = (held.outputAppend ?? '') + (body.outputAppend ?? '')
  else if (held.type !== 'tool' && (body.type === 'agent_text' || body.type === 'thought')) held.text += body.text
}

function write(threadId: string, event: ThreadEvent): void {
  const path = threadLogPath(threadId)
  mkdirSync(dirname(path), { recursive: true })
  appendFileSync(path, `${JSON.stringify(event)}\n`)
  publishLive({ kind: 'thread', threadId })
}

/** Write the thread's pending chunk, if one is waiting. */
export function flushThreadLog(threadId: string): void {
  const state = states().get(threadId)
  const pending = state?.pending
  if (!state || !pending) return
  clearTimeout(pending.timer)
  state.pending = undefined
  write(threadId, pending.event)
}

/**
 * Append one event to a thread's log and publish `{ kind: 'thread', threadId }`.
 * Assigns the next index and the timestamp.
 *
 * An `agent_text` or `thought` chunk, or a command's streamed output, is held
 * for {@link CHUNK_COALESCE_MS}: further chunks of the same message (or the same
 * command) within that window join it, and it is
 * written when the window closes or when any other event arrives (which is
 * always written after it, so the log keeps arrival order). The event returned
 * for a held chunk is the joined one, and grows while the window is open.
 */
export function appendThreadEvent(threadId: string, body: ThreadEventBody): ThreadEvent {
  const state = stateFor(threadId)
  const key = chunkKey(body)
  const pending = state.pending
  if (key && pending && chunkKey(pending.event) === key && Date.now() - pending.event.at < CHUNK_COALESCE_MS) {
    joinChunk(pending.event, body)
    return pending.event
  }
  flushThreadLog(threadId)
  const kept = body.type === 'turn_ended' ? withDiffsSaved(threadId, body, state.next) : body
  const event = { ...kept, i: state.next++, at: Date.now() } as ThreadEvent
  if (key) {
    const timer = setTimeout(() => flushThreadLog(threadId), CHUNK_COALESCE_MS)
    timer.unref?.()
    state.pending = { event: event as Chunk, timer }
  } else write(threadId, event)
  return event
}

/**
 * Start a new thread's log with `events` (a branch's copy of the conversation
 * it came from), re-indexed from 0 and keeping their times, so the copied turns
 * read back as long as they took. The diff files the copied turn ends name are
 * copied from `from`, the thread they came from.
 */
export function seedThreadLog(threadId: string, events: readonly ThreadEvent[], from?: string): void {
  const path = threadLogPath(threadId)
  mkdirSync(dirname(path), { recursive: true })
  for (const e of events) {
    if (e.type !== 'turn_ended' || !e.diffs || !from) continue
    const source = turnDiffsPath(from, e.diffs)
    if (!existsSync(source)) continue
    mkdirSync(dirname(turnDiffsPath(threadId, e.diffs)), { recursive: true })
    copyFileSync(source, turnDiffsPath(threadId, e.diffs))
  }
  writeFileSync(path, events.map((e, i) => `${JSON.stringify({ ...e, i })}\n`).join(''))
  states().set(threadId, { next: events.length })
  tails().delete(path)
  // A load under way read the file this one replaced.
  loads().delete(path)
  publishLive({ kind: 'thread', threadId })
}

/** A log as read so far: its events, and how many bytes of the file they came from. */
interface Tail {
  events: ThreadEvent[]
  offset: number
  /** When it was last read, so a log in use is never dropped. */
  readAt: number
}

const TAILS_KEY = Symbol.for('runcastle.threads.log.tails')
type GlobalWithTails = typeof globalThis & { [TAILS_KEY]?: Map<string, Tail> }

/**
 * Keyed by path: a thread's log is reached by a data dir as well as an id.
 * Least recently read first: {@link loggedEvents} moves a log to the end on
 * every read and evicts from the front once the logs held pass
 * {@link THREAD_LOG_CACHE_BYTES}, sparing the logs in use.
 */
function tails(): Map<string, Tail> {
  const g = globalThis as GlobalWithTails
  if (!g[TAILS_KEY]) g[TAILS_KEY] = new Map()
  return g[TAILS_KEY]
}

/**
 * How many bytes of log files the parsed-events cache holds before it drops the
 * least recently read (the-server-never-freezes decision 3). The chats the lists
 * and watchers read every minute (the orchestrator's and the active features')
 * fit well inside it; a chat outside it is read again from disk when asked for.
 */
export const THREAD_LOG_CACHE_BYTES = 256 * 1024 * 1024

/**
 * A log read this recently is in use and stays past the size: the lists and
 * watchers read their chats every minute, and dropping one of those would make
 * every pass parse it again from disk. Only the logs nothing reads go.
 */
export const THREAD_LOG_IN_USE_MS = 10 * 60_000

let cacheBytes = THREAD_LOG_CACHE_BYTES
let inUseMs = THREAD_LOG_IN_USE_MS

/** Change the cache's size and what counts as in use, for a test; `undefined` puts each back. */
export function setThreadLogCache(size: { bytes?: number; inUseMs?: number } = {}): void {
  cacheBytes = size.bytes ?? THREAD_LOG_CACHE_BYTES
  inUseMs = size.inUseMs ?? THREAD_LOG_IN_USE_MS
}

/** The logs the cache holds now, least recently read first: for a test. */
export function cachedThreadLogs(): string[] {
  return [...tails().keys()]
}

/** Drop the least recently read logs until the cache fits, never `keep` (the one just read) nor a log in use. */
function evictTails(keep: string): void {
  const map = tails()
  let total = 0
  for (const t of map.values()) total += t.offset
  const usedSince = Date.now() - inUseMs
  for (const [path, t] of map) {
    if (total <= cacheBytes) break
    // Least recently read first: from here on every log is in use.
    if (t.readAt > usedSince) break
    if (path === keep) continue
    map.delete(path)
    total -= t.offset
  }
}

/** The event on a line, or null for one that does not parse: a write torn by a crash, a hand edit. */
function parseLine(line: string): ThreadEvent | null {
  if (!line.trim()) return null
  try {
    const parsed = ThreadEvent.safeParse(JSON.parse(line))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/**
 * The events a thread's log holds now, reading only what was added since the
 * last read: every open thread, the thread lists and the waiting flag read the
 * log on every signal, and it only ever grows. It starts over if the file shrank.
 * The bytes after the last newline may be a line still being written, so they are
 * read every time and kept only once a newline ends them.
 */
function loggedEvents(threadId: string): readonly ThreadEvent[] {
  const path = threadLogPath(threadId)
  let size: number
  try {
    size = statSync(path).size
  } catch {
    tails().delete(path)
    return []
  }
  let tail = tails().get(path)
  if (!tail || size < tail.offset) tail = { events: [], offset: 0, readAt: 0 }
  tail.readAt = Date.now()
  // Most recently read last: eviction takes from the front.
  tails().delete(path)
  tails().set(path, tail)
  if (size === tail.offset) return tail.events
  const added = Buffer.alloc(size - tail.offset)
  const file = openSync(path, 'r')
  try {
    readSync(file, added, 0, added.length, tail.offset)
  } finally {
    closeSync(file)
  }
  const end = added.lastIndexOf(0x0a) + 1
  for (const line of added.toString('utf8', 0, end).split('\n')) {
    const event = parseLine(line)
    if (event) tail.events.push(event)
  }
  tail.offset += end
  if (end > 0) evictTails(path)
  const last = end < added.length ? parseLine(added.toString('utf8', end)) : null
  return last ? [...tail.events, last] : tail.events
}

/** How much of a log is read from disk at a time while it loads. */
const LOAD_CHUNK = 1024 * 1024

/** Less than this left to read is read in place: it takes a few milliseconds. */
const LOAD_ABOVE = 64 * 1024

/** How long a load parses before it lets the server do something else. */
const LOAD_SLICE_MS = 8

const LOADS_KEY = Symbol.for('runcastle.threads.log.loads')
type GlobalWithLoads = typeof globalThis & { [LOADS_KEY]?: Map<string, Promise<void>> }

/** The loads under way, by path. */
function loads(): Map<string, Promise<void>> {
  const g = globalThis as GlobalWithLoads
  if (!g[LOADS_KEY]) g[LOADS_KEY] = new Map()
  return g[LOADS_KEY]
}

/** Lets the server answer whatever waits. */
export const breathe = (): Promise<void> => new Promise((r) => setImmediate(r))

/**
 * Bring a thread's log into the cache without holding the server up
 * (chats-never-get-stuck): read off the main thread and parsed in short
 * slices, so a reader of it afterwards finds it there and reads only what was
 * added since. A log of tens of megabytes read in place stops everything for
 * as long as it takes, seconds on a busy disk. Never fails: a log that will
 * not load is left to its reader.
 */
export function loadThreadLog(threadId: string): Promise<void> {
  const path = threadLogPath(threadId)
  const under = loads().get(path)
  if (under) return under
  const tail = tails().get(path)
  let size: number
  try {
    size = statSync(path).size
  } catch {
    return Promise.resolve()
  }
  // The file shrank: it starts over, as a read does.
  if (tail && size < tail.offset) tails().delete(path)
  const from = tail && size >= tail.offset ? tail : { events: [], offset: 0, readAt: 0 }
  if (size - from.offset < LOAD_ABOVE) return Promise.resolve()
  const load: Promise<void> = loadFrom(path, from, () => loads().get(path) === load)
    .catch((err) => console.error(`thread ${threadId}: its log could not be loaded ahead`, err))
    .finally(() => {
      if (loads().get(path) === load) loads().delete(path)
    })
  loads().set(path, load)
  return load
}

/** A line this long is parsed in steps of its own: old turn ends hold their files' whole diffs, tens of megabytes. */
const LONG_LINE = 1024 * 1024

/** {@link parseLine}, letting the server answer between its steps. */
async function parseLongLine(line: Buffer): Promise<ThreadEvent | null> {
  await breathe()
  const text = line.toString('utf8')
  await breathe()
  try {
    const value: unknown = JSON.parse(text)
    await breathe()
    const parsed = ThreadEvent.safeParse(value)
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}

/** Read the whole lines after `tail`, then add them to it; not when a reader got further meanwhile, nor once it no longer `stands`. */
async function loadFrom(path: string, tail: Tail, stands: () => boolean): Promise<void> {
  const start = tail.offset
  const events: ThreadEvent[] = []
  let offset = start
  /** The pieces of a line whose end is not read yet. */
  let carry: Buffer[] = []
  let slice = performance.now()
  const rest = async () => {
    if (performance.now() - slice < LOAD_SLICE_MS) return
    await breathe()
    slice = performance.now()
  }
  const file = await openAsync(path, 'r')
  try {
    for (let pos = start; ; ) {
      const chunk = Buffer.allocUnsafe(LOAD_CHUNK)
      const { bytesRead } = await file.read(chunk, 0, LOAD_CHUNK, pos)
      if (bytesRead === 0) break
      slice = performance.now()
      let at = 0
      for (let end: number; (end = chunk.subarray(0, bytesRead).indexOf(0x0a, at)) >= 0; at = end + 1) {
        const piece = chunk.subarray(at, end)
        const line = carry.length ? Buffer.concat([...carry, piece]) : piece
        carry = []
        const event = line.length > LONG_LINE ? await parseLongLine(line) : parseLine(line.toString('utf8'))
        if (event) events.push(event)
        await rest()
      }
      // After the last newline is a line still being written, or one the next chunk ends.
      if (at > 0) offset = pos + at
      if (at < bytesRead) carry.push(chunk.subarray(at, bytesRead))
      pos += bytesRead
    }
  } finally {
    await file.close()
  }
  if (!stands()) return
  const held = tails().get(path)
  if (held && held.offset !== start) return
  const now = held ?? { events: tail.events, offset: start, readAt: 0 }
  for (const e of events) now.events.push(e)
  now.offset = offset
  now.readAt = Date.now()
  tails().delete(path)
  tails().set(path, now)
  evictTails(path)
}

/**
 * A thread's log, every event with an index greater than `after` (all when
 * omitted). A line that does not parse is skipped: one bad line must never make
 * a thread unopenable. Chunks still held for coalescing are not in it yet; they
 * arrive with their own signal.
 */
export function readThreadEvents(threadId: string, after?: number): ThreadEvent[] {
  const events = loggedEvents(threadId)
  return after === undefined ? [...events] : events.filter((e) => e.i > after)
}

/**
 * A thread's log as {@link readThreadEvents} reads it, without the copy: for a
 * reader that only looks. Never change or keep the array: it is the cache's own.
 */
export function threadLogEvents(threadId: string): readonly ThreadEvent[] {
  return loggedEvents(threadId)
}

/** How much of a log {@link findLastThreadEvent} reads at a time, from the end. */
const BACKWARD_CHUNK = 64 * 1024

/**
 * A log's lines from the last to the first, read from the end a chunk at a
 * time, so a reader after the last few never reads the rest. The bytes after
 * the last newline (a line still being written) come first, as
 * {@link loggedEvents} reads them too.
 */
function* linesFromEnd(path: string): Generator<string> {
  let file: number
  try {
    file = openSync(path, 'r')
  } catch {
    return
  }
  try {
    let pos = fstatSync(file).size
    /** The pieces, in file order, of a line whose beginning lies before `pos`: joined once, when its start is found. */
    let carry: Buffer[] = []
    while (pos > 0) {
      const size = Math.min(BACKWARD_CHUNK, pos)
      pos -= size
      const chunk = Buffer.alloc(size)
      readSync(file, chunk, 0, size, pos)
      // Before the first newline is the end of a line that starts in an earlier chunk. The carry holds no newline.
      const first = pos === 0 ? -1 : chunk.indexOf(0x0a)
      if (first < 0 && pos > 0) {
        carry.unshift(chunk)
        continue
      }
      const joined = carry.length ? Buffer.concat([chunk, ...carry]) : chunk
      const lines = joined.toString('utf8', first + 1).split('\n')
      for (let k = lines.length - 1; k >= 0; k--) yield lines[k]
      carry = pos === 0 ? [] : [chunk.subarray(0, first)]
    }
  } finally {
    closeSync(file)
  }
}

/**
 * The last event of a thread's log that `match` takes, read from the end of the
 * file without the rest (the-server-never-freezes decision 2): what
 * `readThreadEvents(id).findLast(match)` answers, for the price of the lines after it.
 */
export function findLastThreadEvent(threadId: string, match: (e: ThreadEvent) => boolean): ThreadEvent | undefined {
  for (const line of linesFromEnd(threadLogPath(threadId))) {
    const event = parseLine(line)
    if (event && match(event)) return event
  }
  return undefined
}

/**
 * Whether a thread's log ever logged a routing card's event, read as raw text:
 * `JSON.stringify` writes every event's type as `"type":"routing_…"` without
 * spaces, and an agent's words quoting it are escaped, so they never match.
 */
export function logHasRouting(threadId: string): boolean {
  try {
    return readFileSync(threadLogPath(threadId)).indexOf('"type":"routing_') >= 0
  } catch {
    return false
  }
}
