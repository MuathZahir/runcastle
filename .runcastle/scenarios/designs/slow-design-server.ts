/**
 * Scenario: a feature in runcastle-demo with one design, "Slow page", served by
 * a design server made slow on purpose (the-design-tab-shows-it-is-loading), so
 * every waiting look of the Design tab stays on screen long enough to read:
 *
 *   1. The server takes 10 s to print its address: "Starting the design
 *      server…" with the seconds counted, and after 8 s the first-start note.
 *   2. The page answers after 2 s and pulls in 40 stylesheets that answer after
 *      1 s each: "Loading the design…" over the frame, the files counted, and
 *      after 8 s the first-open note with "Open it in a new tab".
 *   3. The page's own "full" and "empty" buttons switch state by setting the
 *      address (`location.search = …`), a full reload, as some design pages do:
 *      "Reloading the design…" covers the frame until the page is back.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle, like feature-with-designs-waiting.ts, whose setup this follows: the
 * page, the server script and `.runcastle/design.json` sit uncommitted in the
 * feature's talk worktree, and the Design tab starts the server when the human
 * opens it. Needs `python3` on the PATH.
 *
 * `SCENARIO_PROJECT` names a different project to seed.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { featureWorktreeDir } from '../../../packages/core/src/paths.ts'
import { recordDesign } from '../../../packages/server/src/services/designs.ts'
import { createFeature } from '../../../packages/server/src/services/features.ts'
import { registeredProject, runScenario, scenarioRun } from '../_fixtures/drive-seed.ts'


const PROJECT = process.env.SCENARIO_PROJECT || 'runcastle-demo'

const BRIEF = `# A slow page

## Problem
The page takes its time.

## Goal
Show it anyway.
`

/** How many stylesheets the page pulls in, each answered a second late. */
const ASSETS = 40

/** A static file server that starts late and answers late, on the port runcastle picks. */
const SERVER = `import http.server, os, time
port = int(os.environ['RUNCASTLE_DESIGN_PORT'])
time.sleep(10)
class Slow(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        time.sleep(1 if '/assets/' in self.path else 2)
        super().do_GET()
    def log_message(self, *args):
        pass
server = http.server.ThreadingHTTPServer(('127.0.0.1', port), Slow)
print(f'Serving on http://127.0.0.1:{port}/', flush=True)
server.serve_forever()
`

const DESIGN_COMMAND = 'python3 .runcastle/slow-design-server.py'

const links = Array.from({ length: ASSETS }, (_, i) => `<link rel="stylesheet" href="assets/s${i}.css">`).join('\n')

const SLOW_PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Slow page</title>
${links}
<style>
  body { margin: 0; font: 15px/1.4 system-ui, sans-serif; color: #1f2937; background: #f8fafc; }
  main { max-width: 560px; margin: 0 auto; padding: 24px; }
  button { font: inherit; padding: 6px 12px; border: 1px solid #cbd5e1; border-radius: 6px; background: #fff; }
  button.on { background: #0d9488; border-color: #0d9488; color: #fff; }
  .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin-top: 12px; }
</style></head>
<body><main>
  <h1>Slow page</h1>
  <p>Each button reloads the whole page, as a design that sets its address does.</p>
  <button id="full">full</button> <button id="empty">empty</button>
  <div class="card" id="body"></div>
</main>
<script>
  var state = new URLSearchParams(location.search).get('state') || 'full'
  document.getElementById(state).className = 'on'
  document.getElementById('body').textContent = state === 'empty' ? 'Nothing here yet' : 'Three things here'
  ;['full', 'empty'].forEach(function (s) {
    document.getElementById(s).onclick = function () { location.search = '?state=' + s }
  })
  window.parent.postMessage({ type: 'runcastle-design-report', state: state, tweaks: {} }, '*')
</script></body></html>
`

await runScenario('slow-design-server', async (ctx) => {
  const project = registeredProject(ctx, PROJECT)

  const run = scenarioRun()
  const feature = await createFeature(ctx, {
    projectId: project.id,
    title: `Slow design ${run}`,
    oneLiner: 'Seeded by the Slow design server scenario.',
    brief: BRIEF,
  })

  const worktree = featureWorktreeDir(project.id, feature)
  const write = (rel: string, text: string): void => {
    const file = join(worktree, rel)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  write('preview/slow-page.html', SLOW_PAGE)
  for (let i = 0; i < ASSETS; i++) write(`preview/assets/s${i}.css`, `.s${i} { color: inherit; }\n`)
  write('.runcastle/slow-design-server.py', SERVER)
  write('.runcastle/design.json', `${JSON.stringify({ command: DESIGN_COMMAND }, null, 2)}\n`)

  recordDesign(ctx, feature.id, { path: '/preview/slow-page.html', title: 'Slow page' })

  return `/p/${encodeURIComponent(project.id)}/f/${encodeURIComponent(feature.slug)}`
})
