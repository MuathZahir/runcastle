import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { trpc } from '../trpc'
import { EMPTY_THREAD_VIEW, foldThread, keepItemIdentity } from './chat-thread'
import type { Ask, AskAnswer, Attachment, DiffLine, Effort, ModelChoice, QuestionAnswer, SlashCommand, ThreadEvent, ThreadItem, ThreadView } from './chat-thread'
import { flushDraft, readDraft, writeDraft } from './drafts'
import { aheadFor, cursorOf, heldIsCurrent, heldLogKey, heldLogOf, keepHeldLog, keepHeldLogs, rewindsPastHeld, type HeldLog } from './held-log'
import { liveMark, refetchOnFocus, useLivePoll } from './live'
import { attachmentsAt, loadAttachments, moveAttachments, pendingAttachment, subscribeAttachments, updateAttachments } from './pending-attachments'
import { useToast } from './toast'

/**
 * One thread, live (chat-as-web-components decision 7): its log, folded with
 * core's `foldThread` — the same fold the server makes. A thread opens at its
 * latest part (`thread.page`, chats-open-fast decision 4), folded onto the seed
 * the part before it leaves; the part before comes the same way when the human
 * scrolls up to it (`older`). A `{ kind: 'thread' }` live signal invalidates
 * this thread's `events` query, and the query only ever asks for what comes
 * after the last event already held, so a long thread is read a page at a time
 * and then a few events at a time.
 *
 * A log held from an earlier visit is drawn at once when nothing has happened
 * in its thread since (chats-open-in-an-instant decision 6, `heldIsCurrent`).
 * Otherwise, and whenever that cannot be told, the thread is drawn only once a
 * read made at this opening has answered: an old state is never shown first
 * (threads-open-fast decision 8). If that read fails, the held log shows with a
 * line saying it may be out of date.
 *
 * Sending never waits: the message shows at once, and the server's own prompt
 * event takes its place when it arrives. A thread with no id yet (a feature's
 * chat nobody has talked to) is started by `start` on the first Send, which
 * answers with the new thread's id.
 */

/** A message sent and not yet seen in the log. */
interface Pending {
  localId: string
  /** The thread it went to; null while that thread is being started. */
  threadId: string | null
  text: string
  images: Attachment[]
  /** What `send` answered with, once it has. */
  promptId?: string
  /** The log's cursor when it was sent: only a prompt after it can be this one. */
  after: number
}

/** The log held for one thread; `null` until the first read answers. */
interface Held {
  threadId: string | null
  held: HeldLog | null
}

/** What a thread says under a log the server could not bring up to date. */
const OUT_OF_DATE = 'Could not reach the server — this may be out of date'

/** How soon a thread with nothing held asks again after its opening read failed. */
export const OPEN_RETRY_MS = 2_000

const AT_FILE = /(?:^|\s)@(\S*)$/
const SLASH = /(?:^|\s)\/\S*$/

/** How long the `@` file lookup waits after the last key before it asks the server. */
export const FILE_LOOKUP_AFTER_MS = 150

/** Whether the human left words unsent in the thread's composer: such a thread is not an empty one to forget. */
export function hasDraft(threadId: string): boolean {
  return readDraft(threadId).trim() !== ''
}

/** A blob as base64 with no `data:` prefix, the shape `thread.send` takes images in. */
export async function blobBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

/** Where a chat nobody has started would start: a feature's main chat, or a project's new orchestrator chat. */
export type ThreadStart = { featureId: string } | { projectId: string; kind: 'project' }

/** What the human picked in an unstarted chat's model controls; an untouched control is absent (Settings resolve it). */
export interface ModelPick {
  model?: string
  effort?: Effort
  fast?: boolean
}

let localSeq = 0

/** The prompt id a message's actions act on: the message itself, or the human's message the answer replied to. */
export function promptIdFor(items: readonly ThreadItem[], itemId: string): string | undefined {
  const at = items.findIndex((x) => x.id === itemId)
  for (let i = at; i >= 0; i--) {
    const item = items[i]
    if (item.kind === 'user') return item.id
  }
  return undefined
}

export function useThread({
  threadId,
  draftKey,
  keepDraftKey = false,
  start,
  onStarted,
  startsAs,
  onPick,
}: {
  /** The thread; null for one that has never started. */
  threadId: string | null
  /** Where an unstarted thread keeps its draft ("feature:<id>:main"). */
  draftKey?: string
  /** Keep the draft at `draftKey` for the thread's whole life: the orchestrator, whose doors write to it from anywhere. */
  keepDraftKey?: boolean
  /** Start the thread on its first message; answers with its id. */
  start?: () => Promise<string>
  /** The unstarted thread now has an id. */
  onStarted?: (threadId: string) => void
  /** Where an unstarted thread would start, so its model controls show before its first message. */
  startsAs?: ThreadStart
  /** The unstarted thread's pick changed, so a launch made without a message (Start) can carry it. */
  onPick?: (pick: ModelPick) => void
}) {
  const toast = useToast()
  const utils = trpc.useUtils()
  const poll = useLivePoll()
  const id = threadId ?? ''
  const enabled = !!threadId

  // ---- reading ----
  // Each thread's whole log is also kept in the query cache, so a thread
  // switched away from and back to (or a column remounted) picks up where it
  // left off rather than from a stale first read.
  const queryClient = useQueryClient()
  keepHeldLogs(queryClient)
  const [shown, setHeld] = useState<Held>({ threadId, held: null })
  const cached = threadId ? heldLogOf(queryClient, threadId) : null
  const heldLog = shown.threadId === threadId && shown.held ? shown.held : cached
  const log = heldLog?.log ?? null
  const cursor = heldLog ? cursorOf(heldLog) : undefined

  // Reads only after what is held: until the opening page answers there is nothing to read after.
  const eventsQ = trpc.thread.events.useQuery(
    { threadId: id, after: cursor ?? -1 },
    {
      enabled: enabled && cursor !== undefined,
      // A read after a cursor never changes by itself: only a live signal (or
      // the stream being down) says there is more after it.
      staleTime: Infinity,
      // Coming back to the tab skips the read while the stream is live (it
      // pushes every new event); with the stream down it is the safety net.
      refetchOnWindowFocus: (query) => (refetchOnFocus(query) ? 'always' : false),
      refetchOnReconnect: 'always',
      refetchInterval: poll,
    },
  )
  const got = eventsQ.data?.events

  /** Hold `next` as the thread's log ({@link keepHeldLog}), and draw from it. */
  const hold = useCallback(
    (to: string, next: HeldLog): void => {
      keepHeldLog({ utils, queryClient }, to, next)
      setHeld({ threadId: to, held: next })
    },
    [utils, queryClient],
  )

  // Which thread a read from its opening has answered for. Every opening reads
  // what came after the log held so far, the latest page when none is: a
  // thread's live signals may have come while another was open. `reopen` reads
  // a thread afresh, after a rewind back past what is held.
  const [readFor, setReadFor] = useState<string | null>(null)
  const [opening, setOpening] = useState(0)
  const reopen = useCallback(
    (to: string): void => {
      queryClient.removeQueries({ queryKey: heldLogKey(to), exact: true })
      setHeld({ threadId: to, held: null })
      setReadFor(null)
      setOpening((n) => n + 1)
    },
    [queryClient],
  )

  /**
   * Add a read's answer to the thread's held log. `known` is the log that read
   * was made against: the cached copy is an entry nothing watches, which the
   * query cache drops an hour after its thread leaves the screen, so it can go
   * while the thread is on screen.
   */
  const take = useCallback(
    (to: string, events: ThreadEvent[], known: HeldLog | null | undefined): void => {
      const base = heldLogOf(queryClient, to) ?? known ?? undefined
      if (!base) return
      const last = cursorOf(base)
      const fresh = events.filter((e) => e.i > last)
      if (fresh.length === 0) return
      if (rewindsPastHeld(base, fresh)) return reopen(to)
      hold(to, { seed: base.seed, log: [...base.log, ...fresh] })
    },
    [queryClient, hold, reopen],
  )
  useEffect(() => {
    if (got && threadId) take(threadId, got, heldLog)
  }, [got, threadId, heldLog, take])

  useEffect(() => {
    if (!threadId) return
    let left = false
    let again: ReturnType<typeof setTimeout> | undefined
    /** Draw the thread from what the cache holds. */
    const draw = () => {
      const held = heldLogOf(queryClient, threadId)
      if (left || !held) return
      setHeld((h) => (h.threadId === threadId && h.held === held ? h : { threadId, held }))
      setReadFor(threadId)
    }
    /**
     * Draw it from a read that has just answered. A signal that came during that
     * read found no cursor to read after, so what it told of is asked for now.
     */
    const drawRead = () => {
      draw()
      if (!left && liveMark(threadId) !== null && !heldIsCurrent(queryClient, threadId)) void utils.thread.events.invalidate({ threadId })
    }
    const open = () => {
      const held = heldLogOf(queryClient, threadId)
      const read = held
        ? utils.thread.events.fetch({ threadId, after: cursorOf(held) }, { staleTime: 0 }).then((r) => take(threadId, r.events, held))
        : utils.thread.page.fetch({ threadId }, { staleTime: 0 }).then((page) => {
            // A page fetched while another reopening raced it never replaces what that one holds.
            if (!heldLogOf(queryClient, threadId)) hold(threadId, { seed: page.seed, log: page.events })
          })
      read.then(
        // A read that met a rewind past what is held dropped it to read afresh:
        // the fresh read, not this one, marks the thread drawn.
        drawRead,
        () => {
          if (left) return
          // A held log shows, marked. With nothing held the thread is unknown, not
          // empty: it stays loading, and is asked again, until a read answers.
          if (held) draw()
          else again = setTimeout(open, OPEN_RETRY_MS)
        },
      )
    }
    // A read made ahead of this opening (chats-open-in-an-instant decision 5)
    // and still on its way is waited for, never made twice. The click's own read
    // is this opening's, so it is drawn from whatever happened meanwhile.
    const ahead = aheadFor(queryClient, threadId)
    if (ahead) {
      void ahead.done.then((ok) => {
        if (left) return
        if (ok && heldLogOf(queryClient, threadId) && (ahead.byClick || heldIsCurrent(queryClient, threadId))) drawRead()
        else open()
      })
    } else if (heldIsCurrent(queryClient, threadId)) {
      draw()
      // The stream's word is a few seconds old at most, not certain: ask behind
      // the drawn thread, so a connection that has just died cannot leave it old.
      void utils.thread.events.invalidate({ threadId }, undefined, { cancelRefetch: false })
    } else open()
    return () => {
      left = true
      clearTimeout(again)
    }
  }, [threadId, utils, queryClient, take, hold, opening])

  // ---- the part before the one held (chats-open-fast decision 4) ----
  const [olderFor, setOlderFor] = useState<string | null>(null)
  const loadingOlder = olderFor === threadId && !!threadId
  // Said only once the thread is drawn: an empty column sits at its top, which
  // would ask for the part before a chat nobody has scrolled yet.
  const hasOlder = enabled && readFor === threadId && !!heldLog?.seed
  const loadOlder = useCallback((): void => {
    if (!threadId || olderFor === threadId) return
    const before = heldLogOf(queryClient, threadId)?.seed?.from
    if (before === undefined) return
    setOlderFor(threadId)
    utils.thread.page
      .fetch({ threadId, before }, { staleTime: 0 })
      .then(
        (page) => {
          // Only onto the part it was read against: a reopening meanwhile holds another.
          const now = heldLogOf(queryClient, threadId)
          if (now?.seed?.from === before) hold(threadId, { seed: page.seed, log: [...page.events, ...now.log] })
        },
        () => undefined,
      )
      .finally(() => setOlderFor((f) => (f === threadId ? null : f)))
  }, [threadId, olderFor, queryClient, utils, hold])

  const fileDiff = useCallback(
    async (at: number, path: string): Promise<DiffLine[] | null> => {
      if (!threadId) return null
      return (await utils.thread.fileDiff.fetch({ threadId, at, path }, { staleTime: Infinity })).lines
    },
    [threadId, utils],
  )
  // What a call had printed by the event `at` never changes, so it is read once (chats-open-in-an-instant decision 1).
  const callOutput = useCallback(
    async (callId: string, at: number): Promise<string | null> => {
      if (!threadId) return null
      return (await utils.thread.callOutput.fetch({ threadId, callId, at }, { staleTime: Infinity })).output
    },
    [threadId, utils],
  )

  // Items that did not change since the last fold keep their identity, so a
  // streamed chunk redraws the one item it changed. Only the part held is
  // folded, onto its seed, so a chunk costs a fold of that part alone.
  const lastItems = useRef<{ threadId: string | null; items: ThreadItem[] }>({ threadId: null, items: [] })
  const folded = useMemo((): ThreadView => {
    if (!threadId || !heldLog) return EMPTY_THREAD_VIEW
    const fresh = foldThread(heldLog.log, heldLog.seed)
    const before = lastItems.current.threadId === threadId ? lastItems.current.items : []
    const items = keepItemIdentity(before, fresh.items)
    lastItems.current = { threadId, items }
    return items === fresh.items ? fresh : { ...fresh, items }
  }, [threadId, heldLog])
  /** A read from this opening has answered: the thread may be drawn. */
  const current = enabled && readFor === threadId
  /** The thread's history is still on its way: show neither it nor the empty-thread welcome. */
  const loading = enabled && !current
  /** The last read failed, so what is held may be behind the server. */
  const outOfDate = current && eventsQ.isError && !!log?.length

  // ---- sending ----
  const [pending, setPending] = useState<Pending[]>([])
  const shownPending = useMemo(
    () =>
      pending.filter((p) => {
        if (p.threadId !== threadId) return false
        if (!log) return true
        return !log.some(
          (e) => e.type === 'prompt' && (p.promptId ? e.id === p.promptId : e.source === 'human' && e.i > p.after && e.text === p.text),
        )
      }),
    [pending, threadId, log],
  )
  const view = useMemo((): ThreadView => {
    const shown = current || !enabled ? folded : EMPTY_THREAD_VIEW
    const working = shown.state === 'working'
    const items: ThreadItem[] = shownPending.map((p) => ({
      kind: 'user',
      id: p.localId,
      text: p.text,
      ...(p.images.length ? { images: p.images } : {}),
      ...(working ? { steered: true } : shown.process !== 'running' ? { starting: true } : {}),
    }))
    if (outOfDate) items.push({ kind: 'notice', id: 'out-of-date', text: OUT_OF_DATE })
    return items.length ? { ...shown, items: [...shown.items, ...items] } : shown
  }, [folded, current, enabled, outOfDate, shownPending])

  // ---- the draft ----
  // The words themselves are the composer's (`useDraft`): a key redraws it
  // alone. This hook reads them only to send them.
  const draftAt = (keepDraftKey ? draftKey : undefined) ?? threadId ?? draftKey ?? 'new'
  // Pending images are the thread's as its draft is: kept under the same key.
  const waiting = () => attachmentsAt(draftAt)
  const attachments = useSyncExternalStore(subscribeAttachments, waiting, waiting)
  useEffect(() => void loadAttachments(draftAt), [draftAt])
  const attach = useCallback(
    (files: readonly File[]) => {
      updateAttachments(draftAt, (as) => [...as, ...files.map((f) => pendingAttachment(f, f.name || 'image.png'))])
    },
    [draftAt],
  )
  const removeAttachment = useCallback(
    (attachmentId: string) => {
      updateAttachments(draftAt, (as) => as.filter((a) => a.id !== attachmentId))
    },
    [draftAt],
  )
  // A chat that has its thread takes what the human left for it while it had
  // none, whether or not this column was there as it started (decision 12).
  const unstartedAt = startsAs ? draftKey : undefined
  useEffect(() => {
    if (!threadId || !unstartedAt) return
    const words = readDraft(unstartedAt)
    if (words) {
      const kept = readDraft(threadId)
      const joined = kept ? `${kept}\n\n${words}` : words
      writeDraft(unstartedAt, '', true)
      writeDraft(threadId, joined, true)
    }
    void moveAttachments(unstartedAt, threadId)
  }, [threadId, unstartedAt])

  // ---- the model the next message runs on ----
  // A chat nobody has started is asked about by where it would start, and its
  // choice is kept here until the first Send carries it.
  const [choice, setChoice] = useState<{ threadId: string | null; model?: string; effort?: Effort; fast?: boolean }>({ threadId })
  const chosen = choice.threadId === threadId ? choice : { threadId }
  // An unstarted chat says its pick to whoever launches it without a message.
  const tell = useRef(onPick)
  tell.current = onPick
  const unstarted = !threadId
  useEffect(() => {
    if (!unstarted) return
    tell.current?.({
      ...(chosen.model !== undefined ? { model: chosen.model } : {}),
      ...(chosen.effort !== undefined ? { effort: chosen.effort } : {}),
      ...(chosen.fast !== undefined ? { fast: chosen.fast } : {}),
    })
  }, [unstarted, chosen.model, chosen.effort, chosen.fast])
  const modelsQ = trpc.thread.models.useQuery(threadId ? { threadId } : (startsAs ?? { threadId: '' }), { enabled: enabled || !!startsAs })
  // While the runtime's list cannot be read, the picker still names the model the thread is on.
  const models: ModelChoice[] = modelsQ.data?.models.length
    ? modelsQ.data.models
    : folded.model
      ? [{ id: folded.model.id, label: folded.model.label }]
      : []
  // Only an id the list offers is shown: the server's `current` names the
  // model in the list's own ids when the one held is not among them. A thread
  // whose agent runs is on what its log last said; one that does not starts on
  // what the server says (the human's pick, else what Settings resolve now),
  // whatever its last run was on.
  const running = folded.process === 'running'
  const offered = (m: string | undefined) => (m !== undefined && models.some((x) => x.id === m) ? m : undefined)
  const model =
    offered(chosen.model) ?? (running ? offered(folded.model?.id) : undefined) ?? modelsQ.data?.current ?? chosen.model ?? folded.model?.id ?? undefined
  const effort = chosen.effort ?? (running ? folded.model?.effort : modelsQ.data?.effort)
  const fast = chosen.fast ?? (running ? folded.model?.fast : modelsQ.data?.fast) ?? false
  // A start or a stop moves what the thread is on, and the catalog learns the effort a model starts on as a session opens.
  useEffect(() => {
    if (threadId) void utils.thread.models.invalidate({ threadId })
  }, [threadId, folded.process, utils])
  // A refused change is quiet: the choice rides the next message instead. A
  // model the session moved to may offer fast mode where the last did not.
  // An accepted one is the server's to name from then on, in its list's ids.
  const setModelM = trpc.thread.setModel.useMutation({
    onSuccess: (_, input) => {
      setChoice((c) => (c.threadId === input.threadId && c.model === input.model ? { ...c, model: undefined } : c))
      void utils.thread.models.invalidate({ threadId: input.threadId })
    },
    onError: () => undefined,
  })
  const choose = (next: { model?: string; effort?: Effort; fast?: boolean }) => {
    const merged = { ...chosen, ...next, threadId }
    // An effort the newly chosen model does not take is not carried over to it.
    const takes = models.find((m) => m.id === merged.model)?.efforts
    if (next.model && merged.effort && takes && !takes.includes(merged.effort)) delete merged.effort
    setChoice(merged)
    const to = merged.model ?? model
    if (threadId && to) {
      setModelM.mutate({
        threadId,
        model: to,
        ...(merged.effort ? { effort: merged.effort } : {}),
        ...(merged.fast !== undefined ? { fast: merged.fast } : {}),
      })
    }
  }

  const sendM = trpc.thread.send.useMutation()
  /** Send the composer's message. */
  const send = async (): Promise<void> => {
    const words = readDraft(draftAt).trim()
    const sent = attachments
    if (!words && sent.length === 0) return
    const local: Pending = {
      localId: `local${++localSeq}`,
      threadId,
      text: words,
      images: sent.map(({ id: imageId, name, src }) => ({ id: imageId, name, src })),
      after: cursor ?? -1,
    }
    setPending((ps) => [...ps, local])
    writeDraft(draftAt, '', true)
    updateAttachments(draftAt, () => [])
    let to = threadId
    // Only what the human picked rides the message: an untouched control is
    // the server's to resolve (Settings), so a thread nobody picked in follows them.
    try {
      const images = await Promise.all(
        sent.map(async (a) => ({ name: a.name, mimeType: a.file.type || 'image/png', data: await blobBase64(a.file) })),
      )
      if (!to) {
        if (!start) throw new Error('this chat cannot be started from here')
        to = await start()
        const started = to
        setPending((ps) => ps.map((p) => (p.localId === local.localId ? { ...p, threadId: started } : p)))
        onStarted?.(started)
      }
      const { promptId } = await sendM.mutateAsync({
        threadId: to,
        text: words,
        ...(images.length ? { images } : {}),
        ...(chosen.model !== undefined ? { model: chosen.model } : {}),
        ...(chosen.effort !== undefined ? { effort: chosen.effort } : {}),
        ...(chosen.fast !== undefined ? { fast: chosen.fast } : {}),
      })
      setPending((ps) => ps.map((p) => (p.localId === local.localId ? { ...p, promptId } : p)))
    } catch (e) {
      setPending((ps) => ps.filter((p) => p.localId !== local.localId))
      // Give the words and images back to the thread they came from, so nothing is lost.
      const back = to ?? draftAt
      flushDraft(back)
      if (!readDraft(back)) writeDraft(back, words, true)
      updateAttachments(back, (as) => [...sent, ...as])
      toast.push(e instanceof Error ? e.message : 'the message could not be sent')
    }
  }

  /** ↑ in an empty composer: the last thing the human said here, whether or not the thread has caught up. */
  const recall = (): string | undefined =>
    [...(current ? view : folded).items].reverse().find((x): x is Extract<ThreadItem, { kind: 'user' }> => x.kind === 'user' && !x.from)?.text

  const onError = (e: { message: string }) => toast.push(e.message)
  const stopM = trpc.thread.stop.useMutation({ onError })
  const answerM = trpc.thread.answer.useMutation({ onError })
  const answerQuestionM = trpc.thread.answerQuestion.useMutation({ onError })
  // Refused while the agent works: the human is told so.
  const compactM = trpc.thread.compact.useMutation({ onError })
  // The controls: a runtime that cannot rewind or branch leaves the thread as
  // it was, without a word.
  const quiet = { onError: () => undefined }
  const editM = trpc.thread.edit.useMutation(quiet)
  const branchM = trpc.thread.branch.useMutation(quiet)

  // ---- controls whose reads may be refused: each degrades to nothing ----
  // A first read may come back empty; the account is asked again as a turn ends
  // and as the meter opens, the last answer shown meanwhile.
  const usageQ = trpc.thread.usage.useQuery({ threadId: id }, { enabled })
  const refetchUsage = usageQ.refetch
  const wasWorking = useRef(false)
  useEffect(() => {
    const working = folded.state === 'working'
    if (wasWorking.current && !working && enabled) void refetchUsage()
    wasWorking.current = working
  }, [folded.state, enabled, refetchUsage])

  return {
    view,
    /** The thread's history is still on its way: show neither it nor the empty-thread welcome. */
    loading,
    /** The part of the thread before what is shown: whether there is one, whether it is on its way, and asking for it. */
    older: { has: hasOlder, loading: loadingOlder, load: loadOlder },
    /** One changed file's diff lines in the changes card of the turn end at `at`; null when they were never kept. */
    fileDiff,
    callOutput,
    /** Where the composer keeps this thread's draft (`useDraft`). */
    draftAt,
    attachments: attachments as Attachment[],
    attach,
    removeAttachment,
    send,
    recall,
    stop: () => {
      if (threadId) stopM.mutate({ threadId })
    },
    answer: (ask: Ask, answer: AskAnswer) => {
      if (threadId) answerM.mutate({ threadId, askId: ask.id, answer })
    },
    /** Answer, skip or change the answer to a question the agent pushed: the agent is told at once. */
    answerQuestion: (questionId: string, answer: QuestionAnswer) => {
      if (threadId) answerQuestionM.mutate({ threadId, questionId, answer })
    },
    /** The runtime the thread is on, or would start on; unknown until the models are read. */
    runtime: modelsQ.data?.runtime,
    models,
    model,
    /** The effort held for the next message: chosen, else the one the thread runs or starts on; absent while unknown (`effortShown`). */
    effort,
    chooseModel: (next: string) => choose({ model: next }),
    chooseEffort: (next: Effort) => choose({ effort: next }),
    /** Fast mode for the next message. */
    fast,
    chooseFast: (next: boolean) => choose({ fast: next }),
    /** Compact the conversation (Compact now): no message of the human's, a divider when it is done. */
    compact: () => {
      if (threadId) compactM.mutate({ threadId })
    },
    /** The account's limits and plan; none while that read is refused. */
    usage: usageQ.data,
    /** Ask the account again (the meter opening). */
    refreshUsage: () => {
      if (enabled) void refetchUsage()
    },
    edit: (promptId: string, next: string, undoFiles: boolean) => {
      if (threadId) editM.mutate({ threadId, promptId, text: next, undoFiles })
    },
    /** A new thread carrying the conversation up to `promptId`; answers with its id. */
    branch: async (promptId: string): Promise<string | undefined> => {
      if (!threadId) return undefined
      try {
        return (await branchM.mutateAsync({ threadId, promptId })).threadId
      } catch {
        return undefined
      }
    },
  }
}

export type ThreadApi = ReturnType<typeof useThread>

/**
 * The worktree's files matching the `@` being typed in `text`; none while that
 * read is refused, or for a thread not started. The server is asked once the
 * typing pauses ({@link FILE_LOOKUP_AFTER_MS}), not on every key; the last
 * answer stays meanwhile.
 */
export function useFileLookup(threadId: string | null, text: string): string[] {
  const typed = AT_FILE.exec(text)?.[1]
  const [query, setQuery] = useState(typed)
  useEffect(() => {
    if (typed === undefined) {
      setQuery(undefined)
      return
    }
    const wait = setTimeout(() => setQuery(typed), FILE_LOOKUP_AFTER_MS)
    return () => clearTimeout(wait)
  }, [typed])
  const filesQ = trpc.thread.files.useQuery(
    { threadId: threadId ?? '', query: query ?? '', limit: 8 },
    { enabled: !!threadId && query !== undefined && typed !== undefined, placeholderData: (held) => held },
  )
  return typed === undefined ? NO_FILES : (filesQ.data ?? NO_FILES)
}

const NO_FILES: string[] = []

/**
 * The commands and skills behind the `/` being typed in `text`
 * (chats-open-in-an-instant decision 4): asked for by `at`, the log event that
 * holds the newest list, the first time a `/` is typed, then kept. A newer list
 * replaces the one shown once it is read.
 */
export function useCommands(threadId: string | null, at: number | undefined, text: string): SlashCommand[] {
  const commandsQ = trpc.thread.commands.useQuery(
    { threadId: threadId ?? '', at: at ?? 0 },
    {
      enabled: !!threadId && at !== undefined && SLASH.test(text),
      staleTime: Infinity,
      placeholderData: (held, before) => ((before?.queryKey[1] as { input?: { threadId?: string } } | undefined)?.input?.threadId === threadId ? held : undefined),
    },
  )
  return commandsQ.data ?? NO_COMMANDS
}

const NO_COMMANDS: SlashCommand[] = []

/** A Markdown file's name from a thread's title, without what file systems refuse. */
export function markdownFileName(title: string): string {
  const name = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
  return `${name || 'Chat'}.md`
}

/**
 * A thread row's menu in the sidebar (threads-in-the-sidebar decision 5), for
 * any thread: rename it (`thread.rename`), and export it (`thread.export`) as a
 * downloaded `<title>.md`.
 */
export function useThreadActions(): {
  rename: (threadId: string, title: string) => void
  exportMarkdown: (threadId: string, title: string) => void
} {
  const toast = useToast()
  const utils = trpc.useUtils()
  const renameM = trpc.thread.rename.useMutation({
    onSuccess: () => void utils.thread.list.invalidate(),
    onError: (e) => toast.push(e.message),
  })
  const exportMarkdown = async (threadId: string, title: string): Promise<void> => {
    try {
      const { markdown } = await utils.thread.export.fetch({ threadId }, { staleTime: 0 })
      const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown' }))
      const link = document.createElement('a')
      link.href = url
      link.download = markdownFileName(title)
      link.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      toast.push(e instanceof Error ? e.message : 'the chat could not be exported')
    }
  }
  return {
    rename: (threadId, title) => renameM.mutate({ threadId, title }),
    exportMarkdown: (threadId, title) => void exportMarkdown(threadId, title),
  }
}
