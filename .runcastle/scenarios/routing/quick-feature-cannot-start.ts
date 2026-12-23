/**
 * Scenario: a card with one quick feature whose branch cannot be made the
 * first time (features-start-faster decision 2).
 *
 * Accepting lands on the feature's page at once; a moment later the page says
 * "Couldn't start" with git's reason, the feature is in the sidebar in red, and
 * its brief is whole. Git refuses a feature branch once, through a hook in the
 * demo repo that removes itself, so pressing Start then works (and launches a
 * real agent). A second run puts the hook back and reuses the open card, or
 * seeds a fresh one.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle; it prints the New chat as `ENTRY_URL=…`.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { branchCardScenario } from '../_fixtures/routing-branch.ts'

/** Refuses the first `feature/` branch made, then removes itself. */
const REFUSE_ONCE = `#!/bin/sh
[ "$1" = prepared ] || exit 0
grep -q ' refs/heads/feature/' || exit 0
rm -f "$0"
echo "fatal: cannot lock ref: no space left on device" >&2
exit 1
`

await branchCardScenario({
  name: 'quick-feature-cannot-start',
  remembered: 'main',
  quickOnly: true,
  prepare: (project) => {
    const hooks = join(project.repoPath, '.git', 'hooks')
    mkdirSync(hooks, { recursive: true })
    writeFileSync(join(hooks, 'reference-transaction'), REFUSE_ONCE, { mode: 0o755 })
  },
})
