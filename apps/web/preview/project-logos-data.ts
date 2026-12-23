import type { FeatureListItem, Project } from '../src/lib/api'
import { initialsOf, type RailTile } from '../src/lib/project-rail'
import { portfolioEntries, type PortfolioEntry } from '../src/lib/portfolio'
import { overviewOf } from '../src/lib/projects'
import type { ProjectFace } from '../src/components/ProjectCard'
import { lone } from './lone-features-data'

/**
 * Sample projects for the projects-show-their-own-logo design pages. The icons
 * drawn from the human's own logos are read from `project-icons.local/`, which
 * git ignores (this repo is public, those marks are not ours to publish).
 * Without that folder each project wears a plain stand-in.
 */

const ICONS = import.meta.glob<string>('./project-icons.local/*', { eager: true, query: '?url', import: 'default' })
const svg = (body: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">${body}</svg>`)}`

/** Stand-in icons: plain shapes, only their outline is used. */
const DRAWN_ICONS: Record<string, string> = {
  runcastle: svg('<path fill-rule="evenodd" d="M8 8h13v11h7V8h8v11h7V8h13v48H8zm17 19v20l17-10z"/>'),
  'life-os': svg('<rect x="9" y="9" width="46" height="46" rx="15"/>'),
  JanaLearn_Updated: svg('<path d="M28 60V42C10 44 8 18 24 18 26 2 50 4 46 18c16 4 10 26-10 24v18z"/>'),
  gutclue: svg('<circle cx="28" cy="36" r="18"/><circle cx="52" cy="12" r="6"/>'),
  secdrill: svg('<path d="M32 6 54 14v18c0 14-9 21-22 26C19 53 10 46 10 32V14z"/>'),
  sitecue: svg('<path d="M8 54 32 10l24 44z"/>'),
  peelpop: svg('<path d="M10 10h44v28L38 54H10z"/>'),
  'terminal-wait-game': svg('<path d="m12 16 18 16-18 16M34 50h20" fill="none" stroke="#000" stroke-width="7"/>'),
}
export const iconOf = (name: string): string | null => ICONS[`./project-icons.local/${name}.svg`] ?? DRAWN_ICONS[name] ?? null

type Doing = 'needs' | 'done' | 'working' | 'needs-working' | 'chat' | 'idle'

/** The human's fourteen, in their order, with something going on in a few. */
const PROJECTS: [name: string, doing: Doing][] = [
  ['runcastle', 'working'],
  ['life-os', 'needs'],
  ['JanaLearn_Updated', 'working'],
  ['gutclue', 'idle'],
  ['secdrill', 'needs-working'],
  ['sitecue', 'idle'],
  ['peelpop', 'done'],
  ['terminal-wait-game', 'chat'],
  ['pocket-secretary', 'working'],
  ['clawflow', 'idle'],
  ['jewellery-system', 'needs'],
  ['jev-browser-extension', 'idle'],
  ['reel-studio', 'idle'],
  ['runcastle-demo', 'idle'],
]

const MIN = 60_000
const asks = (id: string): FeatureListItem => {
  const f = lone(id, 'Import from a spreadsheet', 'needs', 90 * MIN)
  return { ...f, need: { ...f.need!, why: 'Which columns matter?' } }
}

function featuresOf(id: string, doing: Doing): FeatureListItem[] {
  if (doing === 'needs') return [asks(`${id}_a`)]
  if (doing === 'done') return [lone(`${id}_a`, 'Share a finished sheet', 'needs', 90 * MIN)]
  if (doing === 'working') return [lone(`${id}_a`, 'Faster first load', 'working', 40 * MIN)]
  if (doing === 'needs-working') return [asks(`${id}_a`), lone(`${id}_b`, 'Weekly summary email', 'working', 40 * MIN)]
  return []
}

export interface Sample {
  tiles: RailTile[]
  entries: PortfolioEntry[]
  faces: Record<string, ProjectFace>
}

export function sample(icons: boolean, currentId: string | null): Sample {
  const projects = PROJECTS.map(([name], i) => ({ id: `proj_${i + 1}`, name, repoPath: `/home/you/projects/${name}` }) as Project)
  const icon = (name: string) => (icons ? iconOf(name) : null)
  const works = (d: Doing) => d === 'working' || d === 'needs-working' || d === 'chat'
  return {
    tiles: PROJECTS.map(([name, doing], i) => ({
      id: projects[i]!.id,
      name,
      initials: initialsOf(name),
      icon: icon(name),
      working: works(doing),
      needsYou: projects[i]!.id !== currentId && (doing === 'needs' || doing === 'done' || doing === 'needs-working'),
      done: doing === 'done',
      shortcut: i < 9 ? i + 1 : null,
    })),
    entries: portfolioEntries(projects, PROJECTS.map(([, doing], i) => overviewOf(featuresOf(projects[i]!.id, doing)))),
    faces: Object.fromEntries(PROJECTS.map(([name, doing], i) => [projects[i]!.id, { icon: icon(name), working: works(doing) }])),
  }
}
