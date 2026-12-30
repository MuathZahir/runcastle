import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import type { RouteHome, RouteResult, ThreadView } from '@runcastle/core'
import type { ThreadEntry } from '../../lib/chat-thread'
import { trpc } from '../../trpc'
import { useToast } from '../../lib/toast'
import { subscribeInbox, takeFromInbox } from '../../lib/composer-inbox'
import { useIsPhone } from '../../lib/use-phone'
import { useMarkSeen } from '../../lib/use-mark-seen'
import { useReadyAgent } from '../../lib/use-ready-agent'
import { useDraft, writeDraft } from '../../lib/drafts'
import { promptIdFor, useCommands, useFileLookup, useThread, type ModelPick, type ThreadStart } from '../../lib/use-thread'
import { Spinner, cx } from '../../ui'
import { FormDock, LinkDock, QuestionDock } from './thread/AskDock'
import { QuestionPill, QuestionSheet, QuestionsBar, QuestionsFooter, isOpenShortcut, questionKey, useQuestionSheet } from './thread/QuestionsDock'
import { ChatThread } from './thread/ChatThread'
import { Composer } from './thread/Composer'
import { ContextMeter, ModelControls, PlanStrip, SubagentLine } from './thread/ComposerParts'
import { RoutingCard, type RouteEpic } from './thread/RoutingCard'
import { OVER_THREAD } from './thread/surfaces'

/** What a New chat needs to dock its routing card (new-work-finds-its-own-home decisions 11, 13). */
export interface RoutingDockProps {
  /** The project, whose branch for new work the card shows. */
  projectId: string
  /** Every open epic, for the rows' pickers. */
  epics: readonly RouteEpic[]
  /**
   * The card was accepted: where the human lands, and where each piece went.
   * Accept stays busy until the promise settles, so landing counts as the wait.
   */
  onRouted: (result: RouteResult) => void | Promise<void>
}

type RoutingCardView = NonNullable<ThreadView['routing']>

/**
 * The column while the thread a link names waits on the page's thread list to
 * vouch for it: neither another thread nor a composer, so nothing is sent
 * before the column knows which thread it shows.
 */
export function ThreadOpening({ label = 'Chat' }: { label?: string }) {
  return (
    <section
      aria-label={label}
      aria-busy="true"
      data-thread-column=""
      className="flex min-h-0 min-w-0 flex-1 items-center justify-center gap-2 bg-surface text-sm text-text-tertiary"
    >
      <Spinner /> Opening the chat…
    </section>
  )
}

/**
 * One thread in the chat column (chat-as-web-components decisions 7, 8): the
 * approved thread components, composed exactly as `preview/chat.tsx`'s
 * ChatColumn composes them, driven by the thread API through `useThread`.
 * Opening it is instant — it renders the thread's log, no agent involved — and
 * what the agent waits on the human for docks where the composer is.
 *
 * Every agent conversation renders through this: the feature chat, side
 * threads, scenario and Fix-it chats, the project chat and the preparation
 * chat. `threadId` null is a chat nobody has started: an empty thread whose
 * first Send calls `start` (the surface's own launch) and then sends to the
 * thread it answers with.
 */
export function ThreadColumn({
  threadId,
  runtime,
  start,
  startsAs,
  onStarted,
  onPick,
  locked,
  onOpenThread,
  draftKey,
  keepDraftKey = false,
  inbox,
  emptyHint,
  empty,
  home,
  meta,
  notices,
  tail,
  head,
  closed,
  placeholder,
  label = 'Chat',
  children,
  composerStrip,
  routing,
  door = false,
}: {
  threadId: string | null
  /** The thread's runtime, until its models (which know it, unstarted or not) say. */
  runtime?: ThreadEntry['runtime']
  start?: () => Promise<string>
  /** Where `start` starts it, so the model controls show before the first message. */
  startsAs?: ThreadStart
  onStarted?: (threadId: string) => void
  /** The unstarted chat's model pick, as it changes: for a launch that carries it without a message (Start). */
  onPick?: (pick: ModelPick) => void
  /** The composer takes no message yet (a chat waiting for Start); its model controls still work. */
  locked?: boolean
  /** Bring another thread to the front (a branch made from a message here). */
  onOpenThread?: (threadId: string) => void
  /** Where an unstarted thread keeps its draft. */
  draftKey?: string
  /** The draft stays at `draftKey` once the thread exists. */
  keepDraftKey?: boolean
  /** The composer inbox whose images land in this composer (a design crop). */
  inbox?: string
  emptyHint?: ReactNode
  /** Instead of the plain "New thread" while nothing has been said. */
  empty?: ReactNode
  /** The project's home around the empty thread: see ChatThread's `home`. */
  home?: { backdrop: ReactNode; below?: ReactNode; centred: boolean }
  /** The quiet line under the composer: where the agent works ("Feature worktree · feature/x"). */
  meta?: ReactNode
  /** Lines above the thread (a failed resume, a drive's prerequisites). */
  notices?: ReactNode
  /** A line under the thread's last item (the main chat's waiting line). */
  tail?: ReactNode
  /** What stays atop the thread while it scrolls (a worker's assignment card). */
  head?: ReactNode
  /** In place of the composer, for a thread that takes no messages (an old side chat, a settled worker). */
  closed?: ReactNode
  /** The empty composer's words. */
  placeholder?: string
  /** The region's accessible name. */
  label?: string
  /** What sits on the foot's top edge, above the composer or an ask: the notice strip. */
  children?: ReactNode
  /** A line right above the composer, only while it shows: the owner strip (every-feature-has-one-owner decision 23). */
  composerStrip?: ReactNode
  /** A New chat: its agent's routing card docks where the composer is. */
  routing?: RoutingDockProps
  /**
   * The New screen, opened through the sidebar's Ask box (new-work-finds-its-own-home
   * decision 9): the composer takes the focus with the caret after what it holds.
   * No slide (the-new-slide-plays-only-on-a-click): New simply appears. A number
   * counts the times the door was used, so the box takes the focus again each time.
   */
  door?: boolean | number
}) {
  const t = useThread({ threadId, draftKey, keepDraftKey, start, onStarted, ...(startsAs ? { startsAs } : {}), ...(onPick ? { onPick } : {}) })
  const root = useRef<HTMLElement>(null)
  const { view } = t
  const onRuntime = t.runtime ?? runtime ?? 'claude-code'
  // On screen, what this chat waits on the human for is seen: its dots go (dots-go-when-you-ve-seen-them).
  useMarkSeen(threadId, root, `${view.state}:${view.ask?.id ?? ''}:${view.routing?.routingId ?? ''}`)

  // A crop from the design pane: its images join the next message, and the
  // composer takes focus so the human writes it there.
  const attach = t.attach
  useEffect(() => {
    if (!inbox) return
    const take = () => {
      const files = takeFromInbox(inbox)
      if (files.length === 0) return
      attach(files)
      requestAnimationFrame(() => root.current?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')?.focus())
    }
    take()
    return subscribeInbox(inbox, take)
  }, [inbox, attach])

  // Opened through the door, which may have carried words: typing carries
  // straight on after them. As the column opens, and each time the door is used.
  useEffect(() => {
    if (!door) return
    const el = root.current?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [door])

  // A phone's composer is the preview's (runcastle-on-your-phone): no quiet line
  // under it, and no model controls while the agent works, so
  // "Working 1m 14s" fits beside Stop and Send.
  const phone = useIsPhone()
  const ask = view.ask
  const line = phone ? null : meta
  const decline = () => ask && t.answer(ask, { kind: 'decline' })
  // The card being accepted stays docked, its Accept busy, until the landing is
  // done: the server's "routing done" drops it from the view while the server
  // is still finishing, which left a blank wait before the pop-up.
  const [held, setHeld] = useState<{ threadId: string; card: RoutingCardView } | null>(null)
  const card = routing && threadId ? (view.routing ?? (held?.threadId === threadId ? held.card : undefined)) : undefined
  // A card that starts by itself (a-one-piece-routing-starts-without-a-click decision 3): held docked
  // while the turn ends, and once the server has routed it the human lands as Accept would.
  // Only a card this column saw open lands: reopening an old New chat moves nobody.
  const sawAuto = useRef(new Set<string>())
  const autoCard = view.routing?.auto && threadId ? view.routing : undefined
  if (autoCard && !sawAuto.current.has(autoCard.routingId)) {
    sawAuto.current.add(autoCard.routingId)
    setHeld({ threadId: threadId!, card: autoCard })
  }
  const autoRouted = view.autoRouted
  const onRouted = routing?.onRouted
  useEffect(() => {
    if (!autoRouted || !onRouted || !sawAuto.current.delete(autoRouted.routingId)) return
    void Promise.resolve(onRouted(autoRouted.result)).finally(() => setHeld(null))
  }, [autoRouted, onRouted])
  const docked = !!ask || !!card
  // Questions the agent pushed while it works (questions-arrive-while-the-agent-works):
  // a sheet in the message box's place, or a pill over it. An ask, a routing card
  // or a closed chat comes first.
  const messageBox = () => root.current?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Message"]')
  const ready = useReadyAgent()
  const asked = useQuestionSheet({
    threadId,
    ready: !t.loading,
    questions: view.questions,
    onAnswer: t.answerQuestion,
    messageBox,
    phone,
  })
  const questionsHere = !docked && !closed && asked.entries.length > 0
  const sheetShown = questionsHere && asked.shown
  const reopen = useRef<(() => void) | null>(null)
  reopen.current = questionsHere && !asked.shown ? asked.open : null
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!reopen.current || !isOpenShortcut(e)) return
      // The column the focus is in, or the first column when the focus is nowhere.
      const el = root.current
      const focus = document.activeElement
      const here = el && (el.contains(focus) || ((!focus || focus === document.body) && document.querySelector('[data-thread-column]') === el))
      if (!here) return
      e.preventDefault()
      reopen.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const footer = closed && !docked ? (
    closed
  ) : card && !ask ? (
    <RoutingDock
      key={card.routingId}
      threadId={threadId!}
      card={card}
      projectId={routing!.projectId}
      epics={routing!.epics}
      onRouted={routing!.onRouted}
      starting={!!card.auto}
      {...(view.routing?.auto && view.state === 'working' ? { onStop: t.stop } : {})}
      onHold={(c) => setHeld(c ? { threadId: threadId!, card: c } : null)}
      onSay={(words) => {
        writeDraft(t.draftAt, words, true)
        void t.send()
      }}
    />
  ) : ask ? (
    ask.kind === 'question' ? (
      <QuestionDock key={ask.id} questions={ask.questions} onAnswer={(answers) => t.answer(ask, { kind: 'question', answers })} />
    ) : ask.kind === 'form' ? (
      <FormDock
        key={ask.id}
        {...(ask.server ? { server: ask.server } : {})}
        message={ask.message}
        fields={ask.fields}
        onSubmit={(values) => t.answer(ask, { kind: 'form', values })}
        onDecline={decline}
      />
    ) : (
      <LinkDock
        key={ask.id}
        {...(ask.server ? { server: ask.server } : {})}
        message={ask.message}
        url={ask.url}
        onDone={() => t.answer(ask, { kind: 'link', done: true })}
        onDecline={decline}
      />
    )
  ) : (
    withQuestions(
    <DraftComposer
      draftAt={t.draftAt}
      threadId={threadId}
      attachments={t.attachments}
      onAttach={t.attach}
      onRemoveAttachment={t.removeAttachment}
      commands={view.commands}
      {...(view.commandsAt !== undefined ? { commandsAt: view.commandsAt } : {})}
      state={view.state}
      {...(locked ? { locked } : {})}
      {...(placeholder ? { placeholder } : {})}
      onSend={() => void t.send()}
      onStop={t.stop}
      onRecall={t.recall}
      {...(view.suggestion ? { suggestion: view.suggestion } : {})}
      // No onStopTask: both adapters keep stopping a background command for JetBrains AIR clients.
      top={
        <>
          <SubagentLine agents={view.agents} edge />
          <PlanStrip plan={view.plan} tasks={view.tasks} />
        </>
      }
      {...(view.turnStartedAt ? { workingSince: view.turnStartedAt } : {})}
      meter={
        view.context && (
          <ContextMeter
            context={view.context}
            limits={t.usage?.limits ?? []}
            {...(t.usage?.plan ? { plan: t.usage.plan } : {})}
            onCompact={t.compact}
            onOpen={t.refreshUsage}
          />
        )
      }
      footer={
        t.model && (
          <ModelControls
            runtime={onRuntime}
            models={t.models}
            model={t.model}
            onModel={t.chooseModel}
            effort={t.effort}
            onEffort={t.chooseEffort}
            fast={t.fast}
            onFast={t.chooseFast}
            compact={phone && view.state === 'working'}
          />
        )
      }
    />,
    )
  )

  function withQuestions(box: ReactNode) {
    if (!questionsHere) return box
    return (
      <QuestionsFooter
        open={sheetShown}
        wide={!phone}
        pill={phone ? <QuestionPill entries={asked.entries} phone onOpen={asked.open} /> : <QuestionsBar entries={asked.entries} onOpen={asked.open} />}
        sheet={
          <QuestionSheet
            entries={asked.entries}
            at={asked.at}
            onAt={asked.setAt}
            onAnswer={asked.answer}
            onClose={asked.close}
            phone={phone}
            keyOf={(e) => questionKey(threadId, e.q.id)}
            onType={(_, text) => ready(threadId, text)}
          />
        }
        box={box}
      />
    )
  }

  // The message actions stay the same functions from render to render, so the
  // memoised transcript is not redrawn for them.
  const latest = useRef({ t, onOpenThread })
  latest.current = { t, onOpenThread }
  const onEdit = useCallback((id: string, text: string, undoFiles: boolean) => latest.current.t.edit(id, text, undoFiles), [])
  const onBranch = useCallback((itemId: string) => {
    const now = latest.current.t
    const promptId = promptIdFor(now.view.items, itemId)
    if (!promptId) return
    void now.branch(promptId).then((to) => {
      if (to) latest.current.onOpenThread?.(to)
    })
  }, [])
  const isClosed = !!closed
  const canBranch = !!onOpenThread
  const canUndoFiles = onRuntime === 'claude-code'
  // A thread that takes no messages takes no edits either; a branch opens only where a page can bring it to the front.
  const actions = useMemo(
    () => (isClosed ? undefined : { onEdit, ...(canBranch ? { onBranch } : {}), canUndoFiles }),
    [isClosed, onEdit, onBranch, canBranch, canUndoFiles],
  )

  return (
    <section ref={root} aria-label={label} data-thread-column="" className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
      {notices && <div className="flex flex-none flex-col gap-2 px-4 pt-2 empty:hidden">{notices}</div>}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ChatThread
          items={view.items}
          state={view.state}
          {...(actions ? { actions } : {})}
          {...(locked ? {} : { onDropImages: t.attach })}
          emptyHint={emptyHint}
          {...(empty ? { empty } : {})}
          {...(home ? { home } : {})}
          loading={t.loading}
          older={t.older}
          loadDiff={t.fileDiff}
          loadOutput={t.callOutput}
          tail={tail}
          {...(head ? { head } : {})}
          footer={
            <div className="flex flex-col gap-1.5">
              {/* Each slot's ground reaches down over the gap to the next, so no line of the thread shows between them. */}
              {children && <div className={cx(OVER_THREAD, '-mb-1.5 pb-2 empty:hidden')}>{children}</div>}
              {!docked && !closed && !sheetShown && composerStrip && <div className={cx(OVER_THREAD, '-mb-1.5 pb-1.5')}>{composerStrip}</div>}
              {footer}
              {card && !ask && (
                <span className="px-4 text-xs text-text-tertiary">
                  {card.auto ? 'Starts by itself when the agent finishes' : 'Nothing moves until you accept'}
                </span>
              )}
              {!docked && !sheetShown && line && <span className="px-4 text-xs text-text-tertiary">{line}</span>}
            </div>
          }
        />
      </div>
    </section>
  )
}

/**
 * The routing card, docked: accepting it calls `thread.route` with the homes the
 * human changed and the branch its new work starts from. One accept at a time: a second click or Ctrl+Enter before the
 * busy state draws is ignored, and the column holds the card until it settles.
 */
function RoutingDock({
  threadId,
  card,
  projectId,
  epics,
  onRouted,
  starting,
  onStop,
  onHold,
  onSay,
}: {
  threadId: string
  card: RoutingCardView
  projectId: string
  epics: readonly RouteEpic[]
  onRouted: (result: RouteResult) => void | Promise<void>
  /** It starts by itself: no Accept to click. */
  starting: boolean
  /** Stop the agent's turn, so the card waits for a click instead. */
  onStop?: () => void
  /** Keep this card docked while its accept is in flight (`null`: let go). */
  onHold: (card: RoutingCardView | null) => void
  onSay: (words: string) => void
}) {
  const toast = useToast()
  const inFlight = useRef(false)
  const utils = trpc.useUtils()
  // The branch the card's new work starts from; until it is read the card shows no menu and the server decides.
  const branchQ = trpc.project.newWorkBranch.useQuery({ projectId })
  const { refetch } = branchQ
  const rereadBranches = useCallback(() => void refetch({ cancelRefetch: false }), [refetch])
  // A `git switch` in a terminal beside the browser hides no tab, so the query's own refetch on return misses it.
  useEffect(() => {
    window.addEventListener('focus', rereadBranches)
    return () => window.removeEventListener('focus', rereadBranches)
  }, [rereadBranches])
  // Opening the menu shows what is known at once, then what the remote has gained since the last fetch.
  const fetchBranches = trpc.project.fetchBranches.useMutation({
    onSuccess: () => utils.project.newWorkBranch.invalidate({ projectId }),
    // The known list stands.
    onError: () => undefined,
  })
  const onMenuOpen = () => {
    rereadBranches()
    if (!fetchBranches.isPending) fetchBranches.mutate({ projectId })
  }
  const route = trpc.thread.route.useMutation({
    // Returned, so the mutation stays pending through the landing.
    onSuccess: (result) => {
      // Accepting stores the branch as the project's, which settings shows too.
      void utils.project.newWorkBranch.invalidate()
      void utils.settings.get.invalidate()
      return onRouted(result)
    },
    onError: (e) => toast.push(e.message),
    onSettled: () => {
      inFlight.current = false
      onHold(null)
    },
  })
  return (
    <RoutingCard
      pieces={card.pieces}
      notes={card.notes}
      epics={epics}
      routing={route.isPending}
      starting={starting}
      {...(onStop ? { onStop } : {})}
      {...(branchQ.data ? { branch: { ...branchQ.data, onOpen: onMenuOpen, checking: fetchBranches.isPending } } : {})}
      onRoute={(homes: Record<string, RouteHome>, branch?: string) => {
        if (inFlight.current) return
        inFlight.current = true
        onHold(card)
        route.mutate({ threadId, routingId: card.routingId, homes, ...(branch ? { branch } : {}) })
      }}
      onSay={onSay}
    />
  )
}

/**
 * The composer over the draft it keeps under `draftAt`: the words live here, so
 * a key redraws this alone, not the column and its transcript. The `@` file
 * lookup and the `/` list follow the words, so they live here too. Typing also
 * gets the chat's stopped agent started, ahead of the message.
 */
function DraftComposer({
  draftAt,
  threadId,
  commands = [],
  commandsAt,
  ...rest
}: { draftAt: string; threadId: string | null; commandsAt?: number } & Omit<ComponentProps<typeof Composer>, 'value' | 'onChange' | 'files'>) {
  const [text, setText] = useDraft(draftAt)
  const files = useFileLookup(threadId, text)
  // A list that came with the chat needs no read.
  const read = useCommands(threadId, commands.length ? undefined : commandsAt, text)
  const ready = useReadyAgent()
  const onChange = (words: string) => {
    setText(words)
    ready(threadId, words)
  }
  return <Composer value={text} onChange={onChange} files={files} commands={commands.length ? commands : read} {...rest} />
}
