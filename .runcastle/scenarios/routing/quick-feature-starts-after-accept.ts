/**
 * Scenario: a card with one quick feature, whose Accept answers right away
 * (features-start-faster decision 1).
 *
 * Accepting lands on the feature's page at once, reading as started; its
 * branch, folder and agent follow a moment later. Accept launches a real agent
 * in the drive; the scenario itself runs none. A second run reuses the open
 * card, or seeds a fresh one once it was accepted.
 *
 * Run by the project's scenario runner (`bun {file}`) inside a test drive of
 * runcastle; it prints the New chat as `ENTRY_URL=…`.
 */
import { branchCardScenario } from '../_fixtures/routing-branch.ts'

await branchCardScenario({ name: 'quick-feature-starts-after-accept', remembered: 'main', quickOnly: true })
