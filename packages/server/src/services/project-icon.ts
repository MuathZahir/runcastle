import type { Project, ProjectIcon } from '@runcastle/core'
import { eq } from 'drizzle-orm'
import { projects } from '../db/schema'
import type { AppCtx } from '../db/types'
import { InvalidInputError } from '../errors'
import { emitProject } from './events'
import { checkIconSvg } from './icon-svg'
import { isEmptyRepo } from './prep'
import { requireProjectById } from './repo'

/**
 * A project's icon (projects-show-their-own-logo): one small shape in one
 * colour that the project's agent draws from the logo, kept in runcastle's own
 * database and never written into the repo. A project without one shows its
 * letters.
 */

/** Room for any repo path a human would read in settings. */
const DRAWN_FROM_MAX = 300

function saveIcon(ctx: AppCtx, project: Project, icon: ProjectIcon, message: string): Project {
  ctx.db.update(projects).set({ icon }).where(eq(projects.id, project.id)).run()
  emitProject(ctx, project.id, {
    type: 'project.icon_set',
    message,
    data: { icon: icon.svg !== null && !icon.letters, drawnFrom: icon.drawnFrom },
  })
  return { ...project, icon }
}

/**
 * Save the icon the agent drew, and show it. With no `svg` the agent looked
 * and found no logo: that is remembered, so nobody is sent to look again, and
 * an icon already there is left alone.
 */
export function setProjectIcon(
  ctx: AppCtx,
  projectId: string,
  input: { svg?: string; drawnFrom?: string },
): Project {
  const project = requireProjectById(ctx, projectId)
  if (input.svg === undefined) {
    if (project.icon?.svg) return project
    return saveIcon(ctx, project, { svg: null, drawnFrom: null, letters: true }, 'no logo found; the project keeps its letters')
  }
  const drawnFrom = input.drawnFrom?.trim() || null
  if (drawnFrom && drawnFrom.length > DRAWN_FROM_MAX) {
    throw new InvalidInputError(`drawnFrom is at most ${DRAWN_FROM_MAX} characters: the logo's path in the repo.`)
  }
  const svg = checkIconSvg(input.svg)
  return saveIcon(ctx, project, { svg, drawnFrom, letters: false }, drawnFrom ? `project icon drawn from ${drawnFrom}` : 'project icon drawn')
}

/** The human's switch in settings: the letters, or the icon already drawn. */
export function showProjectLetters(ctx: AppCtx, projectId: string, letters: boolean): Project {
  const project = requireProjectById(ctx, projectId)
  if (!project.icon?.svg) throw new InvalidInputError('this project has no icon yet')
  if (project.icon.letters === letters) return project
  return saveIcon(ctx, project, { ...project.icon, letters }, letters ? 'project shows its letters' : 'project shows its icon')
}

/** How long before a project whose agent did not draw the icon is asked again. */
const ASK_AGAIN_MS = 24 * 60 * 60 * 1000

/**
 * Whether to ask this project chat's agent for the icon now, and if so, note
 * that it was asked. Only while no agent has looked for a logo, once a day at
 * most, and never in a repo with nothing in it yet.
 */
export async function claimIconAsk(ctx: AppCtx, project: Project, now = Date.now()): Promise<boolean> {
  if (project.icon) return false
  const askedAt = ctx.db.select({ at: projects.iconAskedAt }).from(projects).where(eq(projects.id, project.id)).get()?.at
  if (askedAt != null && now - askedAt < ASK_AGAIN_MS) return false
  if (await isEmptyRepo(project.repoPath).catch(() => true)) return false
  ctx.db.update(projects).set({ iconAskedAt: now }).where(eq(projects.id, project.id)).run()
  return true
}
