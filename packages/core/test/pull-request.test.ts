import { describe, expect, it } from 'vitest'
import { briefPurpose, describeEpic, describeFeature, githubRepoOf, verdictLine, type DescribedFeature } from '../src/pull-request'

const REPO = 'acme/billing'
const pic = (folder: string, n: number) => `https://github.com/acme/billing/blob/runcastle-media/${folder}/shot-${n}.png?raw=true`

const csv = (folder: string): DescribedFeature => ({
  title: 'Export as CSV',
  oneLiner: 'Customers can export any invoice list as a CSV file, with the filters they have on screen applied',
  purpose: 'Finance asked for it so month-end totals can be checked in a spreadsheet.',
  checks: 'Typecheck and 412 tests pass.',
  folder,
  review: {
    mode: 'drive',
    failed: false,
    openDefects: 0,
    video: true,
    scenarios: [
      {
        name: 'Export with a filter on',
        shots: [
          { file: 'shot-1.png', caption: 'The invoice list filtered to March' },
          { file: 'shot-2.png', caption: 'The export dialog names the 38 invoices it will write' },
        ],
      },
      { name: 'Empty list', shots: [{ file: 'shot-3.png', caption: 'Export is off with nothing to export, and says why' }] },
    ],
    fixes: [{ title: 'Amounts lost their currency', detail: 'A EUR invoice exported as a bare number.', fix: 'The file now has a currency column' }],
  },
})

describe('describeFeature', () => {
  it('lays a feature out as the dialog shows it', () => {
    const out = describeFeature(REPO, csv('export-as-csv'))
    expect(out.title).toBe('Export as CSV')
    expect(out.shots).toBe(3)
    expect(out.video).toBe(true)
    expect(out.body).toBe(`## What it does

Customers can export any invoice list as a CSV file, with the filters they have on screen applied. Finance asked for it so month-end totals can be checked in a spreadsheet.

## How it was checked

Reviewed by driving the app: **passed**, after one fix. Typecheck and 412 tests pass.

**Export with a filter on**

![The invoice list filtered to March](${pic('export-as-csv', 1)})
![The export dialog names the 38 invoices it will write](${pic('export-as-csv', 2)})

**Empty list**

![Export is off with nothing to export, and says why](${pic('export-as-csv', 3)})

[Watch the walkthrough](https://github.com/acme/billing/blob/runcastle-media/export-as-csv/walkthrough.webm)

## Found and fixed

- **Amounts lost their currency.** A EUR invoice exported as a bare number. The file now has a currency column.
`)
  })

  it('leaves out what a review that read the diff has none of', () => {
    const out = describeFeature(REPO, {
      title: 'Faster invoice queries',
      oneLiner: 'The invoice list loads in one query.',
      purpose: null,
      checks: null,
      folder: 'faster-invoice-queries',
      review: { mode: 'gates', failed: false, openDefects: 0, video: false, scenarios: [], fixes: [] },
    })
    expect(out.body).toBe(`## What it does

The invoice list loads in one query.

## How it was checked

Reviewed by reading the diff: **passed**.
`)
    expect(out.shots).toBe(0)
    expect(out.video).toBe(false)
  })

  it('has no "How it was checked" for a feature that was never reviewed', () => {
    const out = describeFeature(REPO, { title: 'T', oneLiner: 'Does a thing', purpose: null, checks: null, folder: 't', review: null })
    expect(out.body).toBe('## What it does\n\nDoes a thing.\n')
  })

  it('never writes "Decided without you", a file list or a credit line', () => {
    const { body } = describeFeature(REPO, csv('x'))
    expect(body).not.toMatch(/Decided without you|runcastle\.dev|## What changed/)
  })

  it('keeps a caption with brackets or line breaks on one picture line', () => {
    const feature = csv('x')
    feature.review!.scenarios = [{ name: null, shots: [{ file: 'shot-1.png', caption: 'A [draft]\nrow' }] }]
    expect(describeFeature(REPO, feature).body).toContain(`![A draft row](${pic('x', 1)})`)
  })
})

describe('verdictLine', () => {
  const base = { mode: 'drive' as const, failed: false, openDefects: 0, video: false, scenarios: [], fixes: [] }
  it('says what is still open, and a review that could not finish', () => {
    expect(verdictLine({ ...base, openDefects: 2 })).toBe('Reviewed by driving the app: **2 findings still open**.')
    expect(verdictLine({ ...base, failed: true })).toBe('Reviewed by driving the app: the review **could not finish**.')
    expect(verdictLine({ ...base, mode: null, fixes: [{ title: 'a', detail: 'b', fix: null }, { title: 'c', detail: 'd', fix: null }] })).toBe(
      'Reviewed: **passed**, after two fixes.',
    )
  })
})

describe('describeEpic', () => {
  it('gives each feature a section, with the rest folded', () => {
    const branding: DescribedFeature = {
      title: 'Invoice PDF branding',
      oneLiner: "An invoice PDF carries the customer's logo and accent colour, set once in Settings.",
      purpose: 'ignored in an epic',
      checks: null,
      folder: 'billing-export/invoice-pdf-branding',
      review: {
        mode: 'drive',
        failed: false,
        openDefects: 0,
        video: false,
        scenarios: [{ name: 'Branding', shots: [{ file: 'shot-1.png', caption: 'Settings with a logo uploaded' }] }],
        fixes: [],
      },
    }
    const out = describeEpic(REPO, { name: 'Billing Export', checks: 'Typecheck and 431 tests pass on the branch.' }, [
      csv('billing-export/export-as-csv'),
      branding,
    ])
    expect(out.title).toBe('Billing Export: Export as CSV, Invoice PDF branding')
    expect(out.shots).toBe(4)
    expect(out.video).toBe(true)
    expect(out.body).toBe(`## Billing Export

Two features.

- **Export as CSV**: Customers can export any invoice list as a CSV file, with the filters they have on screen applied
- **Invoice PDF branding**: An invoice PDF carries the customer's logo and accent colour, set once in Settings.

Typecheck and 431 tests pass on the branch.

### Export as CSV

Customers can export any invoice list as a CSV file, with the filters they have on screen applied. Reviewed by driving the app: **passed**, after one fix.

![The invoice list filtered to March](${pic('billing-export/export-as-csv', 1)})
![The export dialog names the 38 invoices it will write](${pic('billing-export/export-as-csv', 2)})

<details>
<summary>More from this review: 1 screenshot, the walkthrough, 1 fix</summary>

![Export is off with nothing to export, and says why](${pic('billing-export/export-as-csv', 3)})

[Watch the walkthrough](https://github.com/acme/billing/blob/runcastle-media/billing-export/export-as-csv/walkthrough.webm)

- **Amounts lost their currency.** A EUR invoice exported as a bare number. The file now has a currency column.

</details>

### Invoice PDF branding

An invoice PDF carries the customer's logo and accent colour, set once in Settings. Reviewed by driving the app: **passed**.

![Settings with a logo uploaded](${pic('billing-export/invoice-pdf-branding', 1)})
`)
  })

  it('titles a long list with the epic name alone', () => {
    const many = Array.from({ length: 6 }, (_, i) => ({ ...csv(`e/f${i}`), title: `A fairly long feature title ${i}` }))
    expect(describeEpic(REPO, { name: 'Launch', checks: null }, many).title).toBe('Launch')
  })
})

describe('briefPurpose', () => {
  it('reads the first paragraph under Purpose', () => {
    expect(briefPurpose('## Purpose\n\nFinance asked\nfor it.\n\nMore.\n\n## Decisions\n\nx')).toBe('Finance asked for it.')
    expect(briefPurpose('## Decisions\n\nx')).toBeNull()
    expect(briefPurpose('## Purpose\n\n## Decisions\n')).toBeNull()
  })
})

describe('githubRepoOf', () => {
  it('reads owner/name from every GitHub remote form, and nothing else', () => {
    expect(githubRepoOf('https://github.com/acme/billing.git')).toBe('acme/billing')
    expect(githubRepoOf('https://github.com/acme/billing')).toBe('acme/billing')
    expect(githubRepoOf('https://token@github.com/acme/billing.git')).toBe('acme/billing')
    expect(githubRepoOf('git@github.com:acme/billing.git')).toBe('acme/billing')
    expect(githubRepoOf('ssh://git@github.com/acme/bill.ing.git')).toBe('acme/bill.ing')
    expect(githubRepoOf('https://gitlab.com/acme/billing.git')).toBeNull()
    expect(githubRepoOf('/tmp/origin.git')).toBeNull()
  })
})
