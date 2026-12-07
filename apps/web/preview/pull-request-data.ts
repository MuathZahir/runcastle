import type { PullRequestProposal } from '../src/components/pull-request/OpenPullRequestDialog'

/** Sample pull requests for the design pages: every picture, name and finding below is made up. */

/** A made-up screenshot of a billing app. */
function picture(heading: string, accent: string, rows: number, dialog = false): string {
  const lines = Array.from({ length: rows }, (_, i) => {
    const y = 214 + i * 92
    return `<rect x="352" y="${y}" width="1000" height="72" rx="10" fill="#1a1e27"/><rect x="376" y="${y + 18}" width="${420 - i * 40}" height="14" rx="4" fill="#3a4150"/><rect x="376" y="${y + 42}" width="${640 - i * 60}" height="10" rx="4" fill="#2a303c"/>`
  }).join('')
  const panel = dialog
    ? `<rect width="1440" height="900" fill="#000" opacity=".45"/><rect x="460" y="230" width="520" height="420" rx="14" fill="#1d2230"/><rect x="500" y="276" width="220" height="20" rx="5" fill="#eceef4"/><rect x="500" y="330" width="440" height="44" rx="8" fill="#12151c"/><rect x="500" y="392" width="440" height="44" rx="8" fill="#12151c"/><rect x="780" y="572" width="160" height="44" rx="8" fill="${accent}"/>`
    : ''
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="900" viewBox="0 0 1440 900">
<rect width="1440" height="900" fill="#12151c"/><rect width="288" height="900" fill="#0d1016"/>
<rect x="32" y="36" width="140" height="18" rx="4" fill="#3a4150"/><rect x="24" y="92" width="240" height="40" rx="8" fill="#1a1e27"/>
<text x="352" y="118" fill="#eceef4" font-family="system-ui, sans-serif" font-size="40" font-weight="600">${heading}</text>
<rect x="1192" y="84" width="160" height="48" rx="8" fill="${accent}"/>
${lines}${panel}
</svg>`
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}

const REPO = 'acme/billing'
const pictures: Record<string, string> = {}
/** A picture's line in a description, at the address the media branch will give it. */
function shot(folder: string, n: number, caption: string, heading: string, accent: string, rows: number, dialog = false): string {
  const url = `https://github.com/${REPO}/blob/runcastle-media/${folder}/shot-${n}.png?raw=true`
  pictures[url] = picture(heading, accent, rows, dialog)
  return `![${caption}](${url})`
}
const video = (folder: string) => `[Watch the walkthrough (1 min 12 s)](https://github.com/${REPO}/blob/runcastle-media/${folder}/walkthrough.webm)`

const FEATURE_BODY = `## What it does

Customers can export any invoice list as a CSV file, with the filters they have on screen applied. Finance asked for it so month-end totals can be checked in a spreadsheet.

## How it was checked

Reviewed by driving the app: **passed**, after one fix. Typecheck and 412 tests pass.

**Export with a filter on**

${shot('export-as-csv', 1, 'The invoice list filtered to March', 'Invoices', '#7ea6ff', 4)}
${shot('export-as-csv', 2, 'The export dialog names the 38 invoices it will write', 'Export', '#7ea6ff', 2, true)}

**Empty list**

${shot('export-as-csv', 3, 'Export is off with nothing to export, and says why', 'Invoices', '#e0b354', 1)}

${video('export-as-csv')}

## Found and fixed

- **Amounts lost their currency.** A EUR invoice exported as a bare number. The file now has a currency column.
`

const EPIC_BODY = `## Billing Export

Three features that let finance get invoices out of the app.

- **Export as CSV**: any invoice list as a file, filters applied
- **Invoice PDF branding**: the customer's logo and colours on the PDF
- **Tax lines on invoices**: tax shown per line, not only in the total

Typecheck and 431 tests pass on the branch.

### Export as CSV

Customers can export any invoice list as a CSV file, with the filters they have on screen applied. Reviewed by driving the app: **passed**, after one fix.

${shot('billing-export/export-as-csv', 1, 'The invoice list filtered to March', 'Invoices', '#7ea6ff', 4)}
${shot('billing-export/export-as-csv', 2, 'The export dialog names the 38 invoices it will write', 'Export', '#7ea6ff', 2, true)}

<details>
<summary>More from this review: 1 screenshot, the walkthrough, 1 fix</summary>

${shot('billing-export/export-as-csv', 3, 'Export is off with nothing to export, and says why', 'Invoices', '#e0b354', 1)}

${video('billing-export/export-as-csv')}

- **Amounts lost their currency.** A EUR invoice exported as a bare number. The file now has a currency column.

</details>

### Invoice PDF branding

An invoice PDF carries the customer's logo and accent colour, set once in Settings. Reviewed by driving the app: **passed**.

${shot('billing-export/invoice-pdf-branding', 1, 'Settings with a logo uploaded', 'Branding', '#5fbf8f', 3)}
${shot('billing-export/invoice-pdf-branding', 2, 'The PDF preview with the logo and colour', 'Invoice 2041', '#5fbf8f', 4)}

### Tax lines on invoices

Each invoice line shows its own tax, and the total sums them. Reviewed by driving the app: **passed**, after two fixes.

${shot('billing-export/tax-lines-on-invoices', 1, 'An invoice with two tax rates', 'Invoice 2041', '#7ea6ff', 4)}

<details>
<summary>More from this review: 2 fixes</summary>

- **Rounding differed from the total.** Line taxes are now rounded once, at the total.
- **A zero-rate line showed a blank.** It now shows 0.00.

</details>
`

export const FEATURE_PROPOSAL: PullRequestProposal = {
  branch: 'feature/export-as-csv',
  base: 'main',
  repo: REPO,
  title: 'Export as CSV',
  body: FEATURE_BODY,
  shots: 3,
  video: true,
  firstMedia: false,
  pictures,
  mediaFolder: 'export-as-csv',
  mediaDefault: true,
  creditDefault: true,
  featureIds: [],
}

export const EPIC_PROPOSAL: PullRequestProposal = {
  branch: 'epic/billing-export',
  base: 'main',
  repo: REPO,
  title: 'Billing Export: CSV export, PDF branding, tax lines',
  body: EPIC_BODY,
  shots: 6,
  video: true,
  firstMedia: false,
  pictures,
  mediaFolder: 'billing-export',
  mediaDefault: true,
  creditDefault: true,
  featureIds: [],
}

/** A feature whose review took no pictures (it read the diff). */
export const PLAIN_PROPOSAL: PullRequestProposal = {
  branch: 'feature/faster-invoice-queries',
  base: 'master',
  repo: REPO,
  title: 'Faster invoice queries',
  body: `## What it does

The invoice list loads in one query where it used to run one per row. A list of 500 invoices opens in about 80 ms, down from 2 s.

## How it was checked

Reviewed by reading the diff: **passed**. Typecheck and 412 tests pass.
`,
  shots: 0,
  video: false,
  firstMedia: false,
  pictures: {},
  mediaFolder: 'faster-invoice-queries',
  mediaDefault: true,
  creditDefault: true,
  featureIds: [],
}
