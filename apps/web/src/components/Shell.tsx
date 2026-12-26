import type { ReactNode } from 'react'
import { projectWorking, unseenOffers } from '../lib/projects'
import { useProjectNav } from '../lib/use-project-nav'
import { NotificationsProvider, useNeedsYouTitle, useProjectOverviews } from '../lib/use-notifications'
import { ProjectShell } from './ProjectShell'
import { PortfolioHome } from './PortfolioHome'
import { OpenProject } from './OpenProject'
import { FirstRunWizard } from './first-run/FirstRunWizard'
import { UpdateBanner } from './UpdateBanner'
import { SetupCheckBanner } from './SetupCheckBanner'
import { Frame, FrameProvider } from './Frame'
import { ProjectRailProvider } from './ProjectRail'
import { Dialog, Page, Skeleton, SkeletonBar, cx } from '../ui'
import { KeptFrameWatch } from './review/KeptFrameWatch'

/**
 * The runcastle app root (multi-project #45). Two levels: a portfolio *home*
 * and the in-project IDE. `useProjectNav` decides where to land — an unfinished
 * setup meets the first-run wizard; a finished one with nothing open gets the
 * open-a-project screen; exactly one open project goes straight into it; more
 * than one lands on the home. Switching between them is view-only, so
 * background runs keep going.
 *
 * Every screen sits in the same {@link Frame} — canvas, sidebar, content panel —
 * whose sidebar width and collapsed state are app-wide ({@link FrameProvider}).
 * The app-wide notices (update, setup check; issue #51) ride in through the
 * provider and are drawn as the panel's first row, above whichever view.
 */
export function Shell() {
  const nav = useProjectNav()
  // Every project's features, read once: the tab counts what needs you in
  // every project, wherever you stand, and the project rail dots the same.
  const overviews = useProjectOverviews(nav.projects ?? [])
  useNeedsYouTitle(overviews)
  // The rail reads only what waits on you, which is all in the features in flight.
  const featureLists = overviews.map((o) => o?.active)
  const chatsNeedYou = overviews.map((o) => o?.chatsNeedYou)
  const offers = overviews.map(unseenOffers)
  const working = overviews.map(projectWorking)

  let content
  let overlay: ReactNode = null

  // First load in flight. The list alone is not enough to place the user: until
  // the doctor answers too, showing anything risks showing onboarding to someone
  // who is past it — unless the last doctor found the host set up, when nothing
  // waits on this one. A doctor that FAILS has answered as far as this gate is
  // concerned — a broken probe never holds the project list.
  if (nav.loading || nav.projects === undefined) {
    // The frame is up at once, the page's shape in placeholder bars where the
    // page will be.
    content = (
      <Frame>
        <Page>
          <ProjectsSkeleton />
        </Page>
      </Frame>
    )
  } else if (nav.view === 'setup') {
    // The host still owes us a git identity or a coding agent: the full
    // first-run wizard (git identity → agents → project).
    content = (
      <Frame>
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <FirstRunWizard onOpened={nav.enterProject} onCancel={nav.cancelOpen} />
        </div>
      </Frame>
    )
  } else if (nav.view === 'open' && nav.projects.length > 0) {
    // With somewhere to come back to, opening a project is a dialog over the
    // page it was asked for from — the portfolio, or the project the switcher
    // sits in — which stays mounted underneath, exactly as it was.
    // `content` stays in the same slot and type as it is without the dialog,
    // so opening it never remounts the page behind.
    content = nav.currentProjectId ? (
      <ProjectShell key={nav.currentProjectId} projectId={nav.currentProjectId} nav={nav} />
    ) : (
      <PortfolioHome nav={nav} />
    )
    overlay = (
      <Dialog open onClose={nav.cancelOpen} size="md" label="Open a project">
        <OpenProject variant="dialog" firstRun={false} onOpened={nav.enterProject} onCancel={nav.cancelOpen} />
      </Dialog>
    )
  } else if (nav.view === 'open') {
    // Setup is done, so this is the plain open screen — with nothing open there
    // is nowhere to cancel back to, which is all `firstRun` means here.
    content = (
      <Frame>
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <OpenProject
            firstRun={nav.projects.length === 0}
            onOpened={nav.enterProject}
            onCancel={nav.cancelOpen}
          />
        </div>
      </Frame>
    )
  } else if (nav.view === 'project' && nav.currentProjectId) {
    content = <ProjectShell key={nav.currentProjectId} projectId={nav.currentProjectId} nav={nav} />
  } else {
    content = <PortfolioHome nav={nav} />
  }

  return (
    <FrameProvider
      notices={
        <>
          <UpdateBanner />
          <SetupCheckBanner error={nav.doctorError} onRecheck={nav.recheckDoctor} />
        </>
      }
    >
      {/* Desktop pings watch every project, so they live above any one of them. */}
      <NotificationsProvider>
        {/* The project rail (and its Alt+1…9) over every screen with a sidebar. */}
        <ProjectRailProvider nav={nav} lists={featureLists} chatsNeedYou={chatsNeedYou} offers={offers} working={working}>
          <div className="h-full bg-canvas">
            {content}
            {overlay}
            {/* A drive's app, parked while the human is elsewhere, is dropped when its drive ends. */}
            <KeptFrameWatch />
          </div>
        </ProjectRailProvider>
      </NotificationsProvider>
    </FrameProvider>
  )
}

/** Name and repo-path widths for the placeholder project rows. */
const SKELETON_ROW_WIDTHS = [
  { name: 'w-40', path: 'w-56' },
  { name: 'w-28', path: 'w-44' },
  { name: 'w-48', path: 'w-64' },
] as const

/**
 * The first load, before anything can be placed: the portfolio's shape — the
 * page title, its meta line, a divided list of project rows — on
 * `PageHeader`'s and `ListRow`'s metrics. Each row is `ListRow`'s two-line
 * form: the name over the repo path `ProjectCard` passes as its description.
 */
export function ProjectsSkeleton() {
  return (
    <Skeleton label="Loading projects…">
      <div className="flex h-7 items-center" data-skeleton="title">
        <SkeletonBar className="h-5 w-32" />
      </div>
      <div className="mt-2 flex h-5 items-center">
        <SkeletonBar className="h-2.5 w-28" />
      </div>
      <div className="mt-8 flex flex-col">
        {SKELETON_ROW_WIDTHS.map((width, i) => (
          <div
            key={i}
            className="flex min-h-10 items-center gap-3 border-b border-border px-3 py-2 last:border-b-0"
            data-skeleton="project-row"
          >
            <SkeletonBar className="mt-0.5 size-4 self-start" />
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex h-5 items-center">
                <SkeletonBar className={cx('h-3', width.name)} />
              </div>
              <div className="flex h-4 items-center" data-skeleton="repo-path">
                <SkeletonBar className={cx('h-2.5', width.path)} />
              </div>
            </div>
            <SkeletonBar className="h-2.5 w-16" />
          </div>
        ))}
      </div>
    </Skeleton>
  )
}
