/**
 * Scenario: the project's remembered branch no longer exists
 * (remembered-branch-is-gone).
 *
 * The project remembers `release-2`, which the repo no longer has. The card's
 * footer reads "release-2 is gone. Pick a branch" in the warning colour and
 * the accept button is off until another branch is picked.
 *
 * Nothing runs (a scenario starts no agent), but Accept is a real routing. Run
 * by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle; it prints the New chat as `ENTRY_URL=…`. A second run reuses the
 * open card; once it was accepted, a fresh card is seeded in the same state.
 */
import { branchCardScenario, branches } from '../_fixtures/routing-branch.ts'

await branchCardScenario({ name: 'remembered-branch-is-gone', prepare: (p) => branches(p, 'main'), remembered: 'release-2' })
