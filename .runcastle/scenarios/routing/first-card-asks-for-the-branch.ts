/**
 * Scenario: the first routing card in a project asks for the branch
 * (first-card-asks-for-the-branch).
 *
 * The repo has two branches, `main` and `dev`, and the human's checkout is on
 * `dev`. No branch for new work is remembered yet, so the two candidates
 * differ and runcastle will not guess. The card's footer reads "Pick a branch"
 * in the warning colour and the accept button is off. The menu offers `dev`
 * ("your checkout") and `main` ("main line"). Picking one turns the footer
 * into `from dev` and frees the button. Accept cuts the epic's branch and the
 * quick feature's branch from the pick and remembers it for the project.
 *
 * Nothing runs (a scenario starts no agent), but Accept is a real routing. Run
 * by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle; it prints the New chat as `ENTRY_URL=…`. A second run reuses the
 * open card; once it was accepted, a fresh card is seeded in the same state.
 */
import { branchCardScenario, branches } from '../_fixtures/routing-branch.ts'

await branchCardScenario({ name: 'first-card-asks-for-the-branch', prepare: (p) => branches(p, 'dev'), remembered: null })
