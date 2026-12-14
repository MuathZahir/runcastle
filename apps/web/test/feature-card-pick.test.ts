import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { FeaturesCard, pickWords, type FeatureActionRow } from '../src/components/chat/thread/FeatureCards'
import { listItem } from './fixtures'

/**
 * The epic's pick on its features card (a-models-page-you-can-scan decision
 * 17): a created row shows the feature's model and effort as quiet words
 * beside "Involve me in". Words only: the feature's chat changes it.
 */

const row = (over: Parameters<typeof listItem>[0]): FeatureActionRow => ({
  featureId: 'f1',
  feature: { ...listItem({ id: 'f1', ...over }), title: 'Dark mode' },
  title: 'Dark mode',
  actions: ['created'],
})

const card = (rows: FeatureActionRow[]) =>
  renderToStaticMarkup(
    createElement(FeaturesCard, {
      rows,
      onOpen: () => {},
      involvement: { levelOf: ({ feature }) => feature?.involvement ?? null, onChange: () => {} },
    }),
  )

describe("the epic's pick on a created feature's row", () => {
  it('reads "Opus 5.5 · High" in the quiet grey beside "Involve me in"', () => {
    const html = card([row({ model: 'claude-opus-5-5', effort: 'high' })])
    expect(html).toContain('Involve me in')
    expect(html).toMatch(/<span class="[^"]*text-text-tertiary[^"]*">Opus 5\.5 · High<\/span>/)
  })

  it('shows nothing when the epic picked none', () => {
    expect(card([row({})])).not.toContain('·')
  })

  it('names a model alone, an effort alone, and a 1M or Codex model readably', () => {
    expect(pickWords({ model: 'claude-sonnet-5', effort: null })).toBe('Sonnet 5')
    expect(pickWords({ model: null, effort: 'xhigh' })).toBe('Extra high effort')
    expect(pickWords({ model: 'claude-opus-5-5[1m]', effort: 'max' })).toBe('Opus 5.5 (1M) · Max')
    expect(pickWords({ model: 'gpt-5.6-sol', effort: 'low' })).toBe('5.6 Sol · Low')
    expect(pickWords({ model: null, effort: null })).toBeNull()
  })
})

describe("what the epic's agent did to its drafts", () => {
  const acted = (action: FeatureActionRow['actions'][number]) => card([{ ...row({}), actions: [action] }])

  it('says each change in plain words', () => {
    expect(acted('edited')).toContain('Edited')
    expect(acted('level')).toContain('Level changed')
    expect(acted('archived')).toContain('Archived')
    expect(acted('unarchived')).toContain('Back in the backlog')
  })
})
