/**
 * Scenario: a chat whose model chip shows fast mode (a-better-message-box):
 * the human last picked Opus 5.5 at high effort with fast mode on, so the chip
 * on the message box reads "Opus 5.5 · High" with the flame after it, and the
 * model panel's "Fast mode" switch is on.
 *
 * The chip offers fast mode only for a model whose catalog entry says the
 * runtime has it, and a fresh drive has no catalog yet (a session writes it
 * when it starts). So this scenario also writes the drive's Claude Code model
 * catalog, keeping any entries a session there already wrote and marking Opus
 * 5.5 as fast-capable. It writes only the drive's own data dir.
 *
 * Nothing runs (a scenario starts no agent). The chat is an epic, Export, of
 * the project fast-demo (a copy of the tiny-notes fixture under `fast-demo/`
 * in the drive's data dir), with one finished turn. Run by the project's
 * scenario runner (`bun {file}`) inside a test drive of runcastle; it prints
 * the chat's page as `ENTRY_URL=…`. Each run seeds a new chat.
 */
import type { ModelChoice } from '../../../packages/core/src/thread.ts'
import type { AppCtx } from '../../../packages/server/src/db/types.ts'
import { readModelCatalog, writeModelCatalog } from '../../../packages/server/src/threads/model-catalog.ts'
import { appendThreadEvent } from '../../../packages/server/src/threads/log.ts'
import { demoProject, MINUTE, runScenario, scenarioRun, seedEpic } from '../_fixtures/drive-seed.ts'

const OPUS: ModelChoice = { id: 'claude-opus-5-5', label: 'Opus 5.5', fast: true, efforts: ['low', 'medium', 'high', 'xhigh', 'max'], defaultEffort: 'high' }

/** The drive's catalog with Opus 5.5 fast-capable; every other entry kept as it was. */
function catalogWithFastOpus(): void {
  const known = readModelCatalog('claude-code')
  const models = known?.models ?? []
  const has = models.some((m) => m.id === OPUS.id)
  writeModelCatalog('claude-code', {
    ...(known ?? {}),
    models: has ? models.map((m) => (m.id === OPUS.id ? { ...m, fast: true } : m)) : [OPUS, ...models],
  })
}

async function seed(ctx: AppCtx, dataDir: string): Promise<string> {
  catalogWithFastOpus()
  const project = await demoProject(ctx, dataDir, 'fast-demo')
  const chat = seedEpic(
    ctx,
    project.id,
    project.repoPath,
    {
      name: `Export ${scenarioRun()}`,
      color: 'blue',
      icon: null,
      startedAgo: 10 * MINUTE,
      said: 'Notes should keep their headings when exported to PDF.',
      answered: 'One feature: headings in the PDF export. Say when and I will cut it.',
    },
    Date.now(),
  )
  // The human's pick in the composer, after the turn: it is what the next message runs on.
  appendThreadEvent(chat, { type: 'model', model: OPUS.id, label: OPUS.label, effort: 'high', fast: true, picked: true })
  return `/p/${encodeURIComponent(project.id)}/chat?thread=${encodeURIComponent(chat)}`
}

await runScenario('fast-mode-in-the-chip', seed)
