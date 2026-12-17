/**
 * Scenario: the routing card names the project's remembered branch
 * (card-names-the-remembered-branch).
 *
 * The project remembers `dev` as its branch for new work, and the human's
 * checkout is on `main`. The card's footer reads `from dev` and the accept
 * button is on: the checkout does not steer it. The menu can still change the
 * branch, and a change is remembered when the card is accepted.
 *
 * Nothing runs (a scenario starts no agent), but Accept is a real routing. Run
 * by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle; it prints the New chat as `ENTRY_URL=…`. A second run reuses the
 * open card; once it was accepted, a fresh card is seeded in the same state.
 */
import { branchCardScenario, branches } from '../_fixtures/routing-branch.ts'

await branchCardScenario({ name: 'card-names-the-remembered-branch', prepare: (p) => branches(p, 'main'), remembered: 'dev' })
