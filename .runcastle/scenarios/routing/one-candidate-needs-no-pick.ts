/**
 * Scenario: a repo with one candidate branch needs no pick
 * (one-candidate-needs-no-pick).
 *
 * The repo has only `main` and the checkout is on it. Nothing is remembered,
 * but there is one candidate, so the card's footer reads `from main` and the
 * accept button is on. Accepting remembers `main` for the project.
 *
 * Nothing runs (a scenario starts no agent), but Accept is a real routing. Run
 * by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle; it prints the New chat as `ENTRY_URL=…`. A second run reuses the
 * open card; once it was accepted, a fresh card is seeded in the same state.
 */
import { branchCardScenario, branches } from '../_fixtures/routing-branch.ts'

await branchCardScenario({ name: 'one-candidate-needs-no-pick', remembered: null })
