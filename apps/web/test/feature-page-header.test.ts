import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Need } from '@runcastle/core'
import type { NextStep } from '../src/lib/feature-ui'
import { featureStatus, headerActions } from '../src/lib/feature-ui/status-line'
import { ToastProvider } from '../src/lib/toast'
import { FeatureHeader } from '../src/components/workspace/FeatureHeader'
import { FeatureStatusLine } from '../src/components/workspace/FeatureStatusLine'
import { HeaderAction } from '../src/components/workspace/HeaderAction'
import { PageTopbar } from '../src/ui'
import { full, need } from './fixtures'

/**
 * The feature page's header as `Workspace` composes it (`the-feature-lead-runs-
 * rounds` decision 24, design-mode decision 12): the one header row — title,
 * status line and at most one action — over the title and one meta line;
 * nothing else above the content.
 *
 * Reproduced first on a review-phase feature in the shape the human drove in
 * lap 1: before this change the same composition rendered the phase stepper,
 * the "Run until ready / Ask before each round" switch, "1.7M tokens" and an
 * "Agent" button beside the status, and this test failed on the stepper.
 */
const review = full().feature

/** The review resolver's row, with everything the lap-1 header used to show. */
const ns: NextStep = {
  kick: '',
  busy: false,
  primary: { label: 'Start test drive', kind: 'testDriveStart' },
  secondary: [
    { label: 'Chat', kind: 'chat' },
    { label: 'Merge & ship', kind: 'merge' },
    { label: 'Fix the drive', kind: 'fixDrive' },
  ],
}

/** The server's need once the agent declared ready on the Checkout drive. */
const readyToTest: Need = need('Ready to test · Checkout', { since: 20 })

function header(over: { driving?: boolean; running?: boolean } = {}): string {
  const status = featureStatus({
    feature: review,
    need: readyToTest,
    workersWorking: over.running ? 2 : 0,
    agentWorking: false,
    driving: over.driving ?? false,
    selfPlanning: false,
    working: false,
    declared: true,
  })
  const row = headerActions(ns, status)
  const onAction = () => undefined
  // The header row's left and its buttons, as `Workspace` composes them
  // (you-always-know-what-s-waiting decision 6), over the body's title and meta line.
  return renderToStaticMarkup(
    createElement(
      ToastProvider,
      null,
      createElement(PageTopbar, {
        crumbs: [{ label: review.title }],
        status: createElement(FeatureStatusLine, { status }),
        actions: createElement(
          'span',
          null,
          row.action && createElement(HeaderAction, { action: row.action, busy: false, onAction }),
          row.merge && createElement(HeaderAction, { action: row.merge, busy: false, onAction, quiet: true }),
        ),
      }),
      createElement(FeatureHeader, { feature: review, isDraft: false, facts: [{ text: 'Started 15m ago' }] }),
      createElement('div', { 'data-overflow': row.overflow.map((a) => a.label).join('|') }),
    ),
  )
}

/** The visible label of every button in the row (icons render as SVG, not text). */
const buttons = (html: string): string[] =>
  [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => m[1]!.replace(/<[^>]*>/g, '').trim())

describe('the feature page header', () => {
  it('is the title, one meta line and the status line — no stepper, switch, token figure or Agent button', () => {
    const html = header()
    expect(html).toContain(review.title)
    expect(html).toContain('Started 15m ago')
    expect(html).toContain('Ready to test')
    // The scenario is the status's hover tip, not text on the bar (a-simpler-feature-top-bar decision 2).
    expect(html).not.toContain('Checkout')
    expect(html).not.toContain('aria-label="Pipeline"')
    expect(html).not.toContain('Autonomy')
    expect(html).not.toMatch(/Run until ready|Ask before each round/)
    expect(html).not.toContain('tokens')
    expect(buttons(html)).not.toContain('Agent')
    expect(html).not.toContain('Agent live')
  })

  it('has one primary — Start test drive when ready to test — Merge quiet beside it, the rest in ⋯', () => {
    const html = header()
    expect(html.match(/<button[^>]*class="[^"]*\bbg-primary\b/g) ?? []).toHaveLength(1)
    const labels = buttons(html)
    // The row's two, then the meta line's branch.
    expect(labels.slice(0, 2)).toEqual(['Start test drive', 'Merge'])
    expect(html).toContain('data-overflow="Fix the drive"')
    expect(labels.some((l) => /burn/i.test(l))).toBe(false)
  })

  it('swaps the primary for Stop drive while driving, and Stop while a round runs', () => {
    expect(buttons(header({ driving: true }))).toContain('Stop drive')
    expect(buttons(header({ driving: true }))).not.toContain('Start test drive')
    // Declared ready, Start test drive keeps its button over workers
    // at work; Stop waits in ⋯.
    expect(buttons(header({ running: true }))).toContain('Start test drive')
    expect(header({ running: true })).toContain('data-overflow="Stop|Fix the drive"')
  })

  it('says nothing of what to test — the agent says it in the chat', () => {
    expect(header()).not.toContain('What to test')
  })

  // The round-10 review, at ~900px: a thread named by its long first message
  // drew over the status ("Needs you · ReThis is a test…"). There is no layout
  // engine here, so the test pins what keeps the row from overlapping: the
  // thread is named as the breadcrumb's last item (threads-in-the-sidebar
  // decision 6), which the breadcrumb truncates first and caps beside a status,
  // and no part of the status line refuses to shrink.
  it('never overlaps in a narrow window: the thread name truncates in the breadcrumb, the status line shrinks with an ellipsis', () => {
    const source = readFileSync(join(import.meta.dirname, '../src/components/Workspace.tsx'), 'utf8')
    expect(source).not.toContain('<ThreadSwitcher')
    expect(source).toContain("...(threadCrumb ? [{ label: threadCrumb, shrink: true, floor: 'min-w-12' }] : [])")

    const line = renderToStaticMarkup(
      createElement(FeatureStatusLine, {
        status: featureStatus({
          feature: review,
          need: readyToTest,
          workersWorking: 0,
          agentWorking: false,
          driving: false,
          selfPlanning: false,
          working: false,
          declared: true,
        }),
      }),
    )
    const spans = [...line.matchAll(/<span class="([^"]*)">[^<]/g)].map((m) => m[1]!)
    expect(spans).toHaveLength(1)
    for (const cls of spans) {
      expect(cls).toMatch(/\bmin-w-0\b/)
      expect(cls).toMatch(/\btruncate\b/)
      expect(cls).not.toMatch(/\bshrink-0\b/)
    }
  })

  // a-simpler-feature-top-bar: at ~776px a long scenario name squeezed the
  // title down to "Save…". The scenario's name is the part that gives way:
  // "Test drive · " stays whole, the name truncates down to a 3rem floor, and
  // the bar's actions shrink before its crumbs. Merge never shrinks.
  it('truncates the Test drive’s scenario name, not the title, in a narrow window', () => {
    const onAction = () => undefined
    const html = renderToStaticMarkup(
      createElement(
        ToastProvider,
        null,
        createElement(PageTopbar, {
          crumbs: [{ label: review.title }],
          status: createElement('span', null, 'Ready to test'),
          actionsGiveWay: true,
          actions: createElement(
            'span',
            null,
            createElement(HeaderAction, {
              action: { label: 'Start test drive', kind: 'testDriveStart' },
              busy: false,
              onAction,
              split: {
                kind: 'testDriveStart',
                label: 'Test drive · Apply a coupon over the API',
                tail: 'Apply a coupon over the API',
                picker: null,
                menuLabel: 'Choose a scenario',
              },
            }),
            createElement(HeaderAction, { action: { label: 'Merge', kind: 'merge' }, busy: false, onAction, quiet: true }),
          ),
        }),
      ),
    )
    // The lead stays whole; the name truncates over a floor; the full label is the hover tip.
    expect(html).toContain('title="Test drive · Apply a coupon over the API"')
    expect(html).toMatch(/<span class="shrink-0 whitespace-pre">Test drive<\/span><span class="shrink-0 whitespace-pre @max-\[560px\]\/topbar:hidden"> · <\/span>/)
    expect(html).toMatch(/grid-cols-\[minmax\(3rem,max-content\)\] @max-\[560px\]\/topbar:hidden"><span class="truncate">Apply a coupon over the API<\/span>/)
    // The main half may shrink; Merge and the caret hold their width.
    const classOf = (name: string) =>
      [...html.matchAll(/<button[^>]*class="([^"]*)"[^>]*>([\s\S]*?)<\/button>/g)].find((m) => m[0].includes(name))![1]!
    expect(classOf('Apply a coupon')).not.toMatch(/\bshrink-0\b/)
    expect(classOf('Merge')).toMatch(/\bshrink-0\b/)
    expect(classOf('Choose a scenario')).toMatch(/\bshrink-0\b/)
    // The bar hands the shortfall to its actions before the crumbs.
    expect(html).toMatch(/<div class="flex items-center gap-1 shrink-\[1000000\]">/)
  })

  // The drive review at a ~776px window with the sidebar open: the title shrank
  // to nothing. No layout engine here, so this pins what holds it: the bar is a
  // width container that steps down (the epic to its glyph, the scenario name
  // dropped, Merge to its glyph, the status to its dot), the left side may not
  // shrink below what its parts hold open, and the title holds a few words.
  it('keeps the title’s words in a narrow window: the bar steps down by its own width', () => {
    const html = renderToStaticMarkup(
      createElement(PageTopbar, {
        crumbs: [
          { label: 'Checkout flow', floor: 'min-w-0', narrow: true, onClick: () => {} },
          { label: 'Saved cards', shrink: true, floor: 'min-w-22' },
        ],
        status: createElement('span', null, 'Ready to test'),
        actionsGiveWay: true,
        actions: createElement(HeaderAction, { action: { label: 'Merge', kind: 'merge' }, busy: false, onAction: () => {}, quiet: true }),
      }),
    )
    expect(html).toContain('@container/topbar')
    // The left side has no min-w-0: its parts' floors hold it open.
    expect(html).toMatch(/<div class="flex items-center gap-2 flex-auto">/)
    expect(html).toMatch(/<li class="flex min-w-0 items-center gap-1 shrink-\[50\] min-w-22">/)
    // A name counts as 0 wide at its smallest, so only a floor holds it.
    expect(html).toContain('<span class="inline-grid min-w-0 grid-cols-[minmax(0,max-content)] @max-[640px]/topbar:sr-only"><span class="truncate">Checkout flow</span>')
    expect(html).toContain('min-w-16 grow shrink-[1000000] grid-cols-[minmax(0,max-content)] @max-[440px]/topbar:min-w-3')
    expect(html).toContain('<span class="@max-[480px]/topbar:sr-only">Merge</span>')
  })

  it('keeps Test drive whole when there is no scenario name to give way', () => {
    const html = renderToStaticMarkup(
      createElement(HeaderAction, {
        action: { label: 'Start test drive', kind: 'testDriveStart' },
        busy: false,
        onAction: () => undefined,
        split: { kind: 'testDriveStart', label: 'Start test drive', tail: null, picker: null, menuLabel: 'Choose a scenario' },
      }),
    )
    expect(html).not.toContain('truncate')
    for (const m of html.matchAll(/<button[^>]*class="([^"]*)"/g)) expect(m[1]).toMatch(/\bshrink-0\b/)
  })
})
