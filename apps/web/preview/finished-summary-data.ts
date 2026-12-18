import type { FeatureSummary, ReviewPackage } from '@runcastle/core'
import { STATES as PACKAGE_STATES } from './review-package-data'

/** Sample summaries for a-finished-feature-tells-you-what-matters-in-one-summary: every line below is made up. */

export const SUMMARY: FeatureSummary = {
  got: 'Notes export to PDF from a note’s menu, keeping their headings, lists and tables. The page size comes from Settings.',
  worthKnowing: [
    {
      n: 3,
      title: 'PDFs are made on the server',
      line: 'PDFs are made on the server, not in the browser, so they look the same on every device; exporting needs the server running.',
    },
    {
      n: 5,
      title: 'Wide tables shrink to fit',
      line: 'Wide tables shrink to fit the page instead of splitting across pages, so a very wide table prints in small text.',
    },
  ],
  otherDecisions: [
    { n: 4, title: 'The export dialog remembers the last page size' },
    { n: 6, title: 'An empty note cannot be exported' },
    { n: 7, title: 'Files are named after the note’s title' },
  ],
  leftUndone: ['Exporting several notes at once: parked as its own feature.', 'Word (.docx) export: refused with a line saying it is not supported yet.'],
}

/** A small feature: nothing worth knowing, two folded decisions, nothing left undone. */
export const QUIET: FeatureSummary = {
  got: 'The notes list sorts by last edited, newest first, and remembers the order you pick.',
  worthKnowing: [],
  otherDecisions: [
    { n: 2, title: 'The sort control sits beside the search box' },
    { n: 3, title: 'Pinned notes stay on top in every order' },
  ],
  leftUndone: [],
}

/** No decision made without the human at all. */
export const BARE: FeatureSummary = {
  got: 'Deleted notes can be brought back for 30 days from the bin.',
  worthKnowing: [],
  otherDecisions: [],
  leftUndone: [],
}

const DRIVEN = PACKAGE_STATES.ready.pack
const READ_CODE = PACKAGE_STATES['read-code'].pack

export type StateKey = 'ready' | 'ready-open' | 'read-code-open' | 'self-merged' | 'quiet' | 'bare' | 'review-alone' | 'older-open'

export const STATES: Record<
  StateKey,
  { label: string; hint: string; summary: FeatureSummary | null; pack: ReviewPackage | null; open?: boolean; merged?: boolean }
> = {
  ready: {
    label: 'At ready',
    hint: 'The lead declared ready: one card, the summary on top and the review’s package as its lower half.',
    summary: SUMMARY,
    pack: { ...DRIVEN, summary: SUMMARY },
  },
  'ready-open': {
    label: 'Review page',
    hint: 'The review page opens with the summary; the review’s own parts follow it.',
    summary: SUMMARY,
    pack: { ...DRIVEN, summary: SUMMARY },
    open: true,
  },
  'read-code-open': {
    label: 'Review page, no pictures',
    hint: 'A review that read the code: the summary heads the one column.',
    summary: SUMMARY,
    pack: { ...READ_CODE, summary: SUMMARY },
    open: true,
  },
  'self-merged': {
    label: 'Merged itself',
    hint: 'At “Involve me in: Nothing” with no review: the summary, then runcastle’s merge line.',
    summary: SUMMARY,
    pack: null,
    merged: true,
  },
  quiet: {
    label: 'Nothing worth knowing',
    hint: 'A small feature with no review: its decisions fold away and nothing was left undone.',
    summary: QUIET,
    pack: null,
  },
  bare: {
    label: 'No decisions',
    hint: 'The lead decided nothing without you, and there was no review: the summary is two lines.',
    summary: BARE,
    pack: null,
  },
  'review-alone': {
    label: 'Review mid-feature',
    hint: 'A review package no summary closes yet: its own card, with the verdict under its line.',
    summary: null,
    pack: DRIVEN,
  },
  'older-open': {
    label: 'Older feature',
    hint: 'A package from before the summary keeps today’s look: decision titles only.',
    summary: null,
    pack: {
      ...DRIVEN,
      decidedWithoutYou: [
        { n: 3, title: 'PDFs are made on the server' },
        { n: 5, title: 'Wide tables shrink to fit' },
      ],
    },
    open: true,
  },
}
