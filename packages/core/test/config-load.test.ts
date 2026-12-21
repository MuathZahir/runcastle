import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadConfig, migrateCollapsedModelSteps } from '../src/config-load'

/**
 * Env-override edge cases for `loadConfig`. The hazard these pin down is the
 * exported-but-EMPTY variable — `export RUNCASTLE_SERVER_PORT=` in a shell
 * profile, or a CI matrix declaring a name without a value. It is not
 * `undefined`, so a presence check admits it, and `Number('')` is `0`. An
 * operator who set nothing must get the defaults.
 *
 * `loadConfig` also merges `~/.runcastle/config.json`, so these run against an
 * empty temp data dir: the values under test are then the env's alone.
 */
describe('loadConfig — numeric env overrides', () => {
  let dataDir: string
  let previousDataDir: string | undefined

  beforeAll(() => {
    dataDir = mkdtempSync(join(tmpdir(), 'runcastle-config-'))
    previousDataDir = process.env.RUNCASTLE_DATA_DIR
    process.env.RUNCASTLE_DATA_DIR = dataDir
  })

  afterAll(() => {
    if (previousDataDir === undefined) delete process.env.RUNCASTLE_DATA_DIR
    else process.env.RUNCASTLE_DATA_DIR = previousDataDir
    rmSync(dataDir, { recursive: true, force: true })
  })

  /** Every numeric knob, with a value the schema accepts and its default. */
  const KNOBS = [
    { envVar: 'RUNCASTLE_SERVER_PORT', field: 'serverPort', set: '4600', fallback: 4512 },
    { envVar: 'RUNCASTLE_CHAT_COMPACT_TOKENS', field: 'chatCompactTokens', set: '250000', fallback: 300_000 },
    { envVar: 'RUNCASTLE_WORKER_COMPACT_TOKENS', field: 'workerCompactTokens', set: '0', fallback: 400_000 },
  ] as const

  for (const { envVar, field, set, fallback } of KNOBS) {
    describe(envVar, () => {
      it('takes a number', () => {
        const cfg = loadConfig({ [envVar]: set }) as unknown as Record<string, unknown>
        expect(cfg[field]).toBe(Number(set))
      })

      it('falls back to the default when unset', () => {
        const cfg = loadConfig({}) as unknown as Record<string, unknown>
        expect(cfg[field]).toBe(fallback)
      })

      it('treats an exported-but-empty value as unset', () => {
        const cfg = loadConfig({ [envVar]: '' }) as unknown as Record<string, unknown>
        expect(cfg[field]).toBe(fallback)
      })
    })
  }

  it('rejects an unparseable number instead of silently ignoring it', () => {
    expect(() => loadConfig({ RUNCASTLE_SERVER_PORT: 'nope' })).toThrow()
  })

  it('ignores the retired workers-at-once env var', () => {
    const cfg = loadConfig({ RUNCASTLE_BURN_CONCURRENCY: '6' }) as unknown as Record<string, unknown>
    expect('burnConcurrency' in cfg).toBe(false)
  })

  it('ignores the retired sandbox, image, CPU, guard and cache env vars', () => {
    const cfg = loadConfig({
      RUNCASTLE_SANDBOX: 'podman',
      RUNCASTLE_SANDBOX_IMAGE: 'x:y',
      RUNCASTLE_BURN_CPUS: 'nope',
      RUNCASTLE_BURN_GUARD: '0',
      RUNCASTLE_BURN_CACHE: 'nope',
    }) as unknown as Record<string, unknown>
    for (const key of ['sandbox', 'sandboxImage', 'burnCpus', 'burnGuard', 'burnCache']) {
      expect(key in cfg).toBe(false)
    }
  })

  it('loads a config file that still carries the retired keys', () => {
    writeFileSync(
      join(dataDir, 'config.json'),
      JSON.stringify({ sandbox: 'docker', sandboxImage: 'a:b', burnCpus: 2, burnGuard: false, burnCache: 'off', burnConcurrency: 2 }),
    )
    try {
      const cfg = loadConfig({}) as unknown as Record<string, unknown>
      expect('burnConcurrency' in cfg).toBe(false)
      expect('sandbox' in cfg).toBe(false)
    } finally {
      rmSync(join(dataDir, 'config.json'), { force: true })
    }
  })
})

describe('loadConfig — collapsed chat step read-compat', () => {
  let dataDir: string
  let previousDataDir: string | undefined

  beforeAll(() => {
    dataDir = mkdtempSync(join(tmpdir(), 'runcastle-chat-step-'))
    previousDataDir = process.env.RUNCASTLE_DATA_DIR
    process.env.RUNCASTLE_DATA_DIR = dataDir
  })

  afterAll(() => {
    if (previousDataDir === undefined) delete process.env.RUNCASTLE_DATA_DIR
    else process.env.RUNCASTLE_DATA_DIR = previousDataDir
    rmSync(dataDir, { recursive: true, force: true })
  })

  it('moves a persisted ideation model to chat without changing current steps', () => {
    writeFileSync(
      join(dataDir, 'config.json'),
      JSON.stringify({
        stepModels: {
          ideation: 'claude-opus-5',
          smoke: 'claude-haiku-4-5-20251001',
        },
      }),
    )

    expect(loadConfig({}).steps).toEqual({
      chat: { model: 'claude-opus-5' },
      // Building parts starts as the feature chat's model; reviews keep the model they ran on.
      worker: { model: 'claude-opus-5' },
      review: { model: 'claude-sonnet-5-5' },
    })
  })

  it('silently drops persisted qa and revisit models', () => {
    writeFileSync(
      join(dataDir, 'config.json'),
      JSON.stringify({ stepModels: { qa: 'qa-model', revisit: 'revisit-model' } }),
    )

    expect(loadConfig({}).steps).toEqual({ review: { model: 'claude-sonnet-5-5' } })
  })

  it('keeps an explicit chat model instead of the persisted ideation model', () => {
    writeFileSync(
      join(dataDir, 'config.json'),
      JSON.stringify({ stepModels: { chat: 'chat-model', ideation: 'ideation-model' } }),
    )

    expect(loadConfig({}).steps).toMatchObject({ chat: { model: 'chat-model' }, worker: { model: 'chat-model' } })
  })

  it('is the exported migration, leaving every key outside stepModels untouched', () => {
    expect(
      migrateCollapsedModelSteps({ model: 'm', stepModels: { ideation: 'i', qa: 'q' } }),
    ).toEqual({ model: 'm', stepModels: { chat: 'i' } })
  })
})
