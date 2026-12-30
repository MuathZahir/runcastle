/**
 * Scenario: the orchestrator waits for the human to pick the branch new work
 * starts from (one-lasting-orchestrator-chat decisions 4, 5; ADR-0026).
 *
 * The repo has two branches, `main` and `dev`, and the human's checkout is on
 * `dev`. No branch is remembered, so runcastle will not guess. The human asked
 * for a small fix; the orchestrator asks which branch, on a normal question
 * card in the message box's place, and its top bar reads "Pick a branch".
 *
 * Either way of picking saves the branch and wakes the orchestrator, which
 * then starts the fix: a real agent turn, on the drive's own sign-in. Until
 * then nothing runs. Run by the project's scenario runner (`bun {file}`)
 * inside a test drive of runcastle; it prints the chat as `ENTRY_URL=…`. A
 * second run seeds nothing twice.
 */
import { branches, branchOwedScenario } from '../_fixtures/orchestrator.ts'

await branchOwedScenario({
  name: 'branch-not-picked',
  prepare: (p) => branches(p, 'dev'),
  remembered: null,
  offered: ['main', 'dev'],
  because: 'Your checkout is on `dev`, and `main` is the main line. Whichever you pick is kept for all new work here.',
})
