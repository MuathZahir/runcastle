/**
 * Scenario: runcastle as a brand-new install, with a sample repo moved off Conductor.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle that `.runcastle/drive-setup.ts` started empty for this scenario —
 * no database, config or .env of the owner's runcastle; the machine's own git
 * identity and coding-agent login stay, as on a typical new user's machine. So
 * the drive opens on runcastle's first screen for that machine (the setup
 * wizard only when something is missing), and this file only prepares what the
 * human opens: a fresh copy of the tiny-notes fixture, one commit on `main`, in
 * the drive's data dir, with a `conductor.json` at its root as a repo moved off
 * Conductor has (setup-reads-a-repo-s-conductor-json). Opening it lands on the
 * "Start the project" card with its one line about the file, and starting the
 * project shows the scripts proposed. It touches no database. Prints
 * `SAMPLE_REPO=<path>` and `ENTRY_URL=/`.
 */
import { cpSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { driveDataDir, git, TINY_NOTES } from '../_fixtures/drive-seed.ts'

function main(): void {
  const repo = join(driveDataDir(), 'tiny-notes-from-conductor')
  rmSync(repo, { recursive: true, force: true })
  cpSync(TINY_NOTES, repo, { recursive: true })
  writeFileSync(
    join(repo, 'conductor.json'),
    `${JSON.stringify(
      {
        scripts: {
          setup: 'bun install && cp "$CONDUCTOR_ROOT_PATH/.env" .env',
          run: 'PORT=$CONDUCTOR_PORT bun run dev',
          archive: 'rm -rf .cache',
        },
        runScriptMode: 'nonconcurrent',
      },
      null,
      2,
    )}\n`,
  )

  // The drive's global git config is empty by design, so the identity is explicit.
  git(repo, ['init', '-b', 'main'])
  git(repo, ['add', '-A'])
  git(repo, [
    '-c',
    'user.name=Tiny Notes',
    '-c',
    'user.email=tiny-notes@example.com',
    'commit',
    '-m',
    'Initial commit',
  ])

  console.log(`SAMPLE_REPO=${repo}`)
  console.log('ENTRY_URL=/')
}

try {
  main()
} catch (e) {
  console.error(`[repo-with-conductor-json] ${e instanceof Error ? e.message : String(e)}`)
  process.exit(1)
}
