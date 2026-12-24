/**
 * Scenario: a feature in runcastle-demo with one design, "Module page", served
 * by a real dev server, Vite (designs-open-ready). The other design scenarios
 * use plain file servers; this one serves ES modules prepared on first request,
 * keeps a live connection to the page, and changes the page in place when a
 * file is edited, as most projects' design servers do.
 *
 * Open the feature, wait a moment, then open the Design tab: the page is there
 * at once. Edit `preview/parts/words.js` in the feature's worktree while the
 * design is closed, and the next open shows the new words.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle, like slow-design-server.ts, whose setup this follows: the page,
 * its modules and `.runcastle/design.json` sit uncommitted in the feature's
 * talk worktree. Vite is this checkout's own; needs `node` on the PATH.
 *
 * `SCENARIO_PROJECT` names a different project to seed.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { featureWorktreeDir } from '../../../packages/core/src/paths.ts'
import { recordDesign } from '../../../packages/server/src/services/designs.ts'
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { registeredProject, runScenario, scenarioRun } from '../_fixtures/drive-seed.ts'

const PROJECT = process.env.SCENARIO_PROJECT || 'runcastle-demo'

const BRIEF = `# A page made of modules

## Problem
Design pages are usually served by the project's own dev server.

## Goal
One page, prepared by Vite when it is first asked for.
`

const VITE = resolve(import.meta.dirname, '../../../apps/web/node_modules/vite/bin/vite.js')
const DESIGN_COMMAND = `node "${VITE}" --host 127.0.0.1 --port $RUNCASTLE_DESIGN_PORT --strictPort`

/** How many modules the page imports. */
const PARTS = 30

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Module page</title></head>
<body><main id="app"></main><script type="module" src="./main.js"></script></body></html>
`

const MAIN = `import './style.css'
import { words } from './parts/words.js'
${Array.from({ length: PARTS }, (_, i) => `import { part as p${i} } from './parts/part${i}.js'`).join('\n')}

const parts = [${Array.from({ length: PARTS }, (_, i) => `p${i}`).join(', ')}]
document.getElementById('app').innerHTML =
  '<h1>Module page</h1><p>' + words + '</p><ul>' + parts.map((p) => '<li>' + p + '</li>').join('') + '</ul>'
window.parent.postMessage({ type: 'runcastle-design-report', state: null, tweaks: {} }, '*')
`

const STYLE = `body { margin: 0; font: 15px/1.4 system-ui, sans-serif; color: #1f2937; background: #f8fafc; }
main { max-width: 560px; margin: 0 auto; padding: 24px; }
ul { padding: 0; list-style: none; display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
li { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px; }
`

await runScenario('design-from-a-dev-server', async (ctx) => {
  const project = registeredProject(ctx, PROJECT)

  const run = scenarioRun()
  const feature = await createFeature(ctx, {
    projectId: project.id,
    title: `Module design ${run}`,
    oneLiner: 'Seeded by the Design from a dev server scenario.',
    brief: BRIEF,
  })

  const worktree = featureWorktreeDir(project.id, feature)
  const write = (rel: string, text: string): void => {
    const file = join(worktree, rel)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  write('preview/module-page.html', PAGE)
  write('preview/main.js', MAIN)
  write('preview/style.css', STYLE)
  write('preview/parts/words.js', `export const words = 'Made of ${PARTS} modules'\n`)
  for (let i = 0; i < PARTS; i++) write(`preview/parts/part${i}.js`, `export const part = 'Part ${i + 1}'\n`)
  write('.runcastle/design.json', `${JSON.stringify({ command: DESIGN_COMMAND }, null, 2)}\n`)

  recordDesign(ctx, feature.id, { path: '/preview/module-page.html', title: 'Module page' })

  return `/p/${encodeURIComponent(project.id)}/f/${encodeURIComponent(feature.slug)}`
})
