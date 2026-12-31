import type { ConductorConfig } from '@runcastle/core'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { conductorNote, StartTheProject } from '../src/components/project/StartTheProject'

/** The Start card's one factual line about conductor.json (setup-reads-a-repo-s-conductor-json decision 4). */
function card(conductor: ConductorConfig | null, empty = false): string {
  return renderToStaticMarkup(
    createElement(StartTheProject, { name: 'moved', empty, starting: false, onStart: () => {}, conductor }),
  )
}

const text = (html: string): string => html.replace(/<[^>]+>/g, '')

describe('the Start card and conductor.json', () => {
  it('says the setup and run scripts will be proposed', () => {
    const html = card({ ok: true, scripts: { setup: 'pnpm i', run: 'pnpm dev', archive: 'x' } })
    expect(html).toContain('data-conductor-note')
    expect(text(html)).toContain('Found conductor.json. Its setup and run scripts will be proposed for you to confirm.')
  })

  it('names only the script that is there', () => {
    expect(conductorNote({ ok: true, scripts: { run: 'bun dev' } })).toBe('. Its run script will be proposed for you to confirm.')
    expect(conductorNote({ ok: true, scripts: { setup: 'bun i' } })).toBe('. Its setup script will be proposed for you to confirm.')
  })

  it('says plainly when the file cannot be used', () => {
    expect(text(card({ ok: false, reason: 'it is not valid JSON' }))).toContain(
      'Found conductor.json, but it is not valid JSON, so setup starts from scratch.',
    )
    expect(conductorNote({ ok: true, scripts: { archive: 'x' } })).toBe(
      ', but it names no setup or run script, so setup starts from scratch.',
    )
  })

  it('shows nothing without the file, or on an empty repo', () => {
    expect(card(null)).not.toContain('data-conductor-note')
    expect(card({ ok: true, scripts: { run: 'bun dev' } }, true)).not.toContain('data-conductor-note')
  })
})

describe('the Start card names who starts the project', () => {
  it('says the orchestrator does it, for a repo with code and an empty one', () => {
    expect(text(card(null))).toContain('The orchestrator reads the repo, gets test drives working with you, then asks what we’re building.')
    expect(text(card(null, true))).toContain('The orchestrator starts by asking what we’re building.')
  })
})
