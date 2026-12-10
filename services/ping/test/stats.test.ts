import { describe, expect, it } from 'vitest'
import { buildReport, explainFailure, formatReport, parseRows, type PingRow } from '../../../scripts/ping-stats.ts'

const row = (install_id: string, day: string, platform = 'linux', version = '1.0.0'): PingRow => ({
  install_id, day, platform, version,
})

const today = '2026-12-10'
const rows: PingRow[] = [
  row('a', '2026-11-01'), row('a', '2026-12-10', 'darwin', '1.1.0'), // old, active today
  row('b', '2026-12-08'), row('b', '2026-12-09'), // new, returned
  row('c', '2026-12-09', 'win32'), // 1 day old, never came back
  row('d', '2026-12-10', 'win32'), // new today: not yet eligible
  row('e', '2026-12-01'), // 9 days old, never came back
  row('f', '2026-10-01'), // lapsed, not active in 30 days
]

describe('buildReport', () => {
  const r = buildReport(rows, today)
  it('counts installs and actives', () => {
    expect(r.installs).toBe(6)
    expect(r.active).toEqual({ today: 2, d7: 4, d30: 5 })
  })
  it('lists 14 days of new installs by first day', () => {
    expect(r.newPerDay).toHaveLength(14)
    expect(r.newPerDay[0]!.day).toBe('2026-11-27')
    expect(r.newPerDay.at(-1)).toEqual({ day: today, count: 1 })
    expect(r.newPerDay.find((d) => d.day === '2026-12-09')!.count).toBe(1)
  })
  it('computes day-1 and day-7 retention', () => {
    expect(r.retention.d1).toEqual({ eligible: 5, returned: 2 }) // a, b, c, e, f; a and b came back
    expect(r.retention.d7).toEqual({ eligible: 3, returned: 1 }) // a, e, f; only a came back
  })
  it('counts day-7 retention only for returns on day 7 or later', () => {
    const first = '2026-11-20'
    const r2 = buildReport([
      row('early', first), row('early', '2026-11-22'), // back on day 2 only
      row('day7', first), row('day7', '2026-11-27'), // back on exactly day 7
      row('day6', first), row('day6', '2026-11-26'), // last seen day 6
    ], today)
    expect(r2.retention.d1).toEqual({ eligible: 3, returned: 3 })
    expect(r2.retention.d7).toEqual({ eligible: 3, returned: 1 })
  })
  it('splits active installs by newest platform and version', () => {
    expect(r.platforms).toEqual([{ name: 'linux', count: 2 }, { name: 'win32', count: 2 }, { name: 'darwin', count: 1 }])
    expect(r.versions[0]).toEqual({ name: '1.0.0', count: 4 })
  })
  it('handles no rows', () => {
    const empty = buildReport([], today)
    expect(formatReport(empty)).toContain('day 1: n/a')
  })
})

describe('report text', () => {
  it('prints the retention definition', () => {
    expect(formatReport(buildReport(rows, today))).toMatch(/day 1 \/ day 7 or later/)
  })
})

describe('wrangler output', () => {
  it('parses --json results', () => {
    const out = JSON.stringify([{ results: [row('a', '2026-12-01')], success: true }])
    expect(parseRows(` ⛅️ wrangler\n${out}`)).toHaveLength(1)
  })
  it('explains a missing login plainly', () => {
    expect(explainFailure('You are not authenticated. Please run `wrangler login`.')).toMatch(/not logged in/)
    expect(explainFailure('boom')).toMatch(/wrangler failed/)
  })
})
