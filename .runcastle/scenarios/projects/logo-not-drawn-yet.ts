/**
 * Scenario: a project with a logo in its repo and no icon yet, to watch its
 * agent draw one. The entry is the page of `paper-kite`, a copy of the
 * tiny-notes fixture with a full-colour logo committed at `public/logo.svg`;
 * its tile shows letters. Any message in a project chat there carries the note
 * that asks the agent to draw the icon, and a real agent answers it, so this
 * needs the machine's own agent login and spends a little usage.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle. Each run opens a fresh project in the drive's data dir, so a
 * second run starts without an icon again. Prints `ENTRY_URL=/p/<id>`.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { demoProject, runScenario, scenarioRun } from '../_fixtures/drive-seed.ts'

const LOGO = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <rect width="128" height="128" rx="28" fill="#1d4ed8"/>
  <path d="M64 16 96 52 64 92 32 52z" fill="#fde047"/>
  <path d="M64 16v76M32 52h64" stroke="#ea580c" stroke-width="5"/>
  <path d="M64 92c-14 8 14 12 0 22" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>
</svg>
`

await runScenario('logo-not-drawn-yet', async (ctx, dataDir) => {
  const project = await demoProject(ctx, dataDir, 'paper-kite', join('logo-not-drawn-yet', scenarioRun()), (repo) => {
    mkdirSync(join(repo, 'public'), { recursive: true })
    writeFileSync(join(repo, 'public', 'logo.svg'), LOGO)
  })
  return `/p/${encodeURIComponent(project.id)}`
})
