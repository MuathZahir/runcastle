import { describe, expect, it } from 'vitest'
import { hasConductorScripts, parseConductorJson } from '../src/conductor'

/** A repo's conductor.json (setup-reads-a-repo-s-conductor-json decisions 2, 5). */
describe('parseConductorJson', () => {
  it('reads the setup, run and archive scripts', () => {
    const text = JSON.stringify({
      scripts: { setup: 'pnpm i', run: 'pnpm dev', archive: './script/archive.sh' },
      runScriptMode: 'nonconcurrent',
    })
    expect(parseConductorJson(text)).toEqual({
      ok: true,
      scripts: { setup: 'pnpm i', run: 'pnpm dev', archive: './script/archive.sh' },
    })
  })

  it('keeps whichever scripts are present', () => {
    expect(parseConductorJson('{"scripts":{"setup":"git fetch; direnv allow"}}')).toEqual({
      ok: true,
      scripts: { setup: 'git fetch; direnv allow' },
    })
    expect(parseConductorJson('{}')).toEqual({ ok: true, scripts: {} })
  })

  it('skips fields of the wrong type or empty, one by one', () => {
    const text = JSON.stringify({ scripts: { setup: 42, run: '  ', archive: ['x'], other: 'y' } })
    expect(parseConductorJson(text)).toEqual({ ok: true, scripts: {} })
    expect(parseConductorJson('{"scripts":"pnpm i"}')).toEqual({ ok: true, scripts: {} })
    expect(parseConductorJson('{"scripts":{"run":" bun dev \\n"}}')).toEqual({ ok: true, scripts: { run: 'bun dev' } })
  })

  it('reports text that is not a JSON object, never throwing', () => {
    expect(parseConductorJson('{"scripts": {')).toEqual({ ok: false, reason: 'it is not valid JSON' })
    expect(parseConductorJson('')).toEqual({ ok: false, reason: 'it is not valid JSON' })
    expect(parseConductorJson('[1,2]')).toEqual({ ok: false, reason: 'it is not a JSON object' })
    expect(parseConductorJson('null')).toEqual({ ok: false, reason: 'it is not a JSON object' })
  })
})

describe('hasConductorScripts', () => {
  it('is true only for a readable file naming a script', () => {
    expect(hasConductorScripts(null)).toBe(false)
    expect(hasConductorScripts({ ok: false, reason: 'x' })).toBe(false)
    expect(hasConductorScripts({ ok: true, scripts: {} })).toBe(false)
    expect(hasConductorScripts({ ok: true, scripts: { run: 'bun dev' } })).toBe(true)
  })
})

describe('parseConductorJson with a byte-order mark', () => {
  it('reads a file saved with one, as Windows editors may', () => {
    expect(parseConductorJson('﻿{"scripts":{"run":"npm run dev"}}')).toEqual({ ok: true, scripts: { run: 'npm run dev' } })
  })
})
