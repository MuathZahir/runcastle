/**
 * Scenario: the project's remembered branch for new work no longer exists
 * (one-lasting-orchestrator-chat decision 5; ADR-0026).
 *
 * The project remembers `release-2`, which the repo no longer has. The
 * orchestrator's top bar says the branch is gone and asks for another, and its
 * question in the chat offers `main` and `dev`.
 *
 * Picking wakes the orchestrator: a real agent turn. Run by the project's
 * scenario runner (`bun {file}`) inside a test drive of runcastle; it prints
 * the chat as `ENTRY_URL=…`. A second run seeds nothing twice.
 */
import { branches, branchOwedScenario } from '../_fixtures/orchestrator.ts'

await branchOwedScenario({
  name: 'branch-is-gone',
  prepare: (p) => branches(p, 'main'),
  remembered: 'release-2',
  offered: ['main', 'dev'],
  because: 'This project started new work from `release-2`, which the repo no longer has.',
})
