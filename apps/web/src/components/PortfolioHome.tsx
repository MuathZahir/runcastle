import { useEffect, useState, type ReactNode } from 'react'
import { trpc } from '../trpc'
import { useLivePoll } from '../lib/live'
import { setPendingThread } from '../lib/pending-worker'
import { parsePath, pathFor } from '../lib/routes'
import { backInApp, currentPath, onAppPopState, pushPath, replacePath } from '../lib/use-history-sync'
import { portfolioEntries, portfolioTotals, type PortfolioEntry } from '../lib/portfolio'
import { iconSrc } from '../lib/project-rail'
import { projectWorking } from '../lib/projects'
import { useProjectOverviews } from '../lib/use-notifications'
import { useIsPhone } from '../lib/use-phone'
import type { ProjectNavApi } from '../lib/use-project-nav'
import { Button, cx, Page, PageHeader, PageTopbar } from '../ui'
import { IconHome, IconPlus } from '../icons'
import { ProjectCard, QuietProject, type ProjectFace } from './ProjectCard'
import { Frame } from './Frame'
import { SidebarBackdrop } from './SidebarParts'
import { PhoneRail } from './ProjectRail'
import { CatchUp } from './project/CatchUp'
import { QuestionsCard, QuestionsPage, useQueueShortcut, type WaitingQuestion } from './QuestionQueue'

/**
 * All projects, the portfolio home (route `/`), as approved in
 * `preview/all-projects.html` (a-better-way-to-move-between-projects,
 * decision 4): a card for each project with something waiting on the human or
 * running, listing what waits and what runs; then one line for each quiet
 * project. Everything stays in the rail's order — the order `project.list`
 * returns — so a project sits in the same spot here as on the rail.
 *
 * It sits in the same frame as every project (DESIGN.md §Frame), right beside
 * the rail with no sidebar, as designed (the human dropped the slim sidebar it
 * once had; the theme toggle and status foot live in every project's sidebar).
 *
 * "Open a project" is the page's one primary (decision 7). Home is never reached
 * with no projects open (decision 3), so it has no empty state: the shell lands
 * on the first-project screen instead.
 */
export function PortfolioHome({ nav }: { nav: ProjectNavApi }) {
  const phone = useIsPhone()
  const projects = nav.projects ?? []

  // One overview per project — the same queries the tab title and the rail
  // read, so nothing here polls twice.
  const overviews = useProjectOverviews(projects)
  const entries = portfolioEntries(projects, overviews)
  const faces = Object.fromEntries(
    projects.map((p, i) => [p.id, { icon: iconSrc(p), working: projectWorking(overviews[i]) }]),
  )

  // The page of every open project's waiting questions (one-queue-for-every-waiting-question),
  // at `/questions` in place of the cards: from its line over them, or G.
  const [questions, setQuestions] = useState(questionsInPath)
  useEffect(() => onAppPopState(() => setQuestions(questionsInPath())), [])
  const openQuestions = () => {
    setQuestions(true)
    pushPath(pathFor({ kind: 'home', questions: true }))
  }
  // Back where it was opened from; opened by a link, the cards in its place.
  const leaveQuestions = () =>
    backInApp(() => {
      setQuestions(false)
      replacePath(pathFor({ kind: 'home' }))
    })
  const waiting = trpc.thread.waitingQuestions.useQuery({}, { refetchInterval: useLivePoll() }).data ?? []
  // What merged without the human in any open project (a-catch-up-after-time-away).
  const utils = trpc.useUtils()
  const merged = trpc.project.catchUp.useQuery({}, { refetchInterval: useLivePoll() }).data ?? []
  const markCaughtUp = trpc.project.markCaughtUp.useMutation({ onSuccess: () => utils.project.catchUp.invalidate() })
  useQueueShortcut(openQuestions)
  const openEpic = (projectId: string, threadId: string) => {
    setPendingThread({ projectId, threadId })
    nav.enterProject(projectId)
  }
  const openQuestionChat = (q: WaitingQuestion) => {
    if (q.home.kind === 'feature') return nav.enterProject(q.projectId, q.home.slug)
    openEpic(q.projectId, q.home.threadId)
  }

  const content = questions ? (
    <QuestionsPage onClose={leaveQuestions} onOpenChat={openQuestionChat} />
  ) : (
    <PortfolioContent
      entries={entries}
      faces={faces}
      nav={nav}
      onOpenEpic={openEpic}
      phone={phone}
      queueLine={waiting.length > 0 && <QuestionsCard questions={waiting} onOpen={openQuestions} phone={phone} everyProject />}
      catchUp={
        <CatchUp
          merged={merged}
          everyProject
          onMarkCaughtUp={() => markCaughtUp.mutate({})}
          onOpenFeature={(m) => nav.enterProject(m.projectId, m.slug)}
        />
      }
    />
  )

  // A phone has room for the list alone: no sidebar, no topbar, and no Open a
  // project, which needs the computer's folders. The rail's phone row sits
  // above the list, as on the project list screen.
  if (phone) {
    return (
      <div className="relative isolate flex h-dvh min-h-0 flex-col bg-canvas p-2">
        <SidebarBackdrop />
        {questions ? (
          <main className="-mx-2 -mb-2 flex min-h-0 flex-1 flex-col">{content}</main>
        ) : (
          <>
            <PhoneRail />
            <main className="-mx-2 min-h-0 flex-1 overflow-y-auto px-3 pt-4 pb-6">{content}</main>
          </>
        )}
      </div>
    )
  }

  return (
    <Frame rail>
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        <PageTopbar
          crumbs={
            questions
              ? [{ label: 'Projects', icon: <IconHome />, onClick: leaveQuestions }, { label: 'Questions waiting' }]
              : [{ label: 'Projects', icon: <IconHome /> }]
          }
        />
        {questions ? (
          content
        ) : (
          <Page routeKey="portfolio" width="wide" className="relative isolate">
            <SidebarBackdrop />
            {content}
          </Page>
        )}
      </section>
    </Frame>
  )
}

/** The page's own content, under its frame. Exported for its design page. */
export function PortfolioContent({
  entries,
  faces = {},
  nav,
  onOpenEpic,
  phone,
  queueLine,
  catchUp,
}: {
  entries: PortfolioEntry[]
  /** Each project's icon and whether something works there, by project id. */
  faces?: Record<string, ProjectFace>
  nav: Pick<ProjectNavApi, 'enterProject' | 'showOpen'>
  onOpenEpic: (projectId: string, threadId: string) => void
  phone: boolean
  queueLine: ReactNode
  catchUp: ReactNode
}) {
  const totals = portfolioTotals(entries)
  const cards = entries.filter((e) => e.kind === 'card')
  const quiet = entries.filter((e) => e.kind === 'line')
  const grid = phone ? 'grid-cols-1' : 'grid-cols-3'
  return (
    <>
      <PageHeader
        title="Projects"
        meta={[
          { strong: totals.projects, text: totals.projects === 1 ? 'project open' : 'projects open' },
          totals.running > 0 && { tone: 'live', strong: totals.running, text: 'running' },
          totals.waiting > 0 && { tone: 'warning', strong: totals.waiting, text: totals.waiting === 1 ? 'needs you' : 'need you' },
        ]}
        actions={
          !phone && (
            <Button variant="primary" icon={<IconPlus />} onClick={nav.showOpen}>
              Open a project
            </Button>
          )
        }
      />
      {queueLine && <div className={cx('mt-6', !phone && 'max-w-[320px]')}>{queueLine}</div>}
      {catchUp && <div className={cx('mt-6 empty:hidden', !phone && 'max-w-[640px]')}>{catchUp}</div>}
      {cards.length > 0 ? (
        <section aria-label="Busy projects" className={cx('mt-8 grid gap-3', grid)}>
          {cards.map((e) => (
            <ProjectCard
              key={e.project.id}
              entry={e}
              face={faces[e.project.id]}
              onOpen={() => nav.enterProject(e.project.id)}
              onOpenFeature={(slug) => nav.enterProject(e.project.id, slug)}
              onOpenEpic={(threadId) => onOpenEpic(e.project.id, threadId)}
            />
          ))}
        </section>
      ) : (
        <p className="m-0 mt-8 px-3 text-sm text-text-tertiary">Nothing needs you and nothing is running.</p>
      )}
      {quiet.length > 0 && (
        <section aria-labelledby="portfolio-quiet">
          <h2 id="portfolio-quiet" className="m-0 mt-8 px-3 text-xs font-medium text-text-tertiary">
            Quiet
          </h2>
          <div className={cx('mt-1 grid gap-x-3', grid)}>
            {quiet.map((e) => (
              <QuietProject key={e.project.id} entry={e} face={faces[e.project.id]} onOpen={() => nav.enterProject(e.project.id)} />
            ))}
          </div>
        </section>
      )}
    </>
  )
}

/** Whether the address is the questions page, `/questions`. */
function questionsInPath(): boolean {
  const here = parsePath(currentPath())
  return here?.kind === 'home' && !!here.questions
}
