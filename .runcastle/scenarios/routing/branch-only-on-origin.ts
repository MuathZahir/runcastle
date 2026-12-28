/**
 * Scenario: the branch you want exists only on origin (branch-only-on-origin).
 *
 * The repo has one local branch, `main`, and the card reads `from main`. Origin
 * also has `dev`, known from an earlier fetch, and `release-3`, pushed since.
 * Opening the menu shows `origin/dev` under "Remote (creates a local branch)" at
 * once, and `origin/release-3` a moment later. Accepting with one of them makes
 * its local branch, starts the work from it, and the project remembers it by its
 * local name. `git switch dev` in the repo (its path is on the settings page)
 * and coming back turns the card to "Pick a branch", with `dev` as your checkout.
 *
 * Nothing runs (a scenario starts no agent), but Accept is a real routing. Run
 * by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle; it prints the New chat as `ENTRY_URL=…`. Every run puts the repo
 * back; once the card was accepted, a fresh one is seeded in the same state.
 */
import { branchCardScenario, onlyOnOrigin } from '../_fixtures/routing-branch.ts'

await branchCardScenario({ name: 'branch-only-on-origin', prepare: onlyOnOrigin, remembered: null })
