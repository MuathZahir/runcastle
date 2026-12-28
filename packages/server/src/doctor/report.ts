import type { DoctorMode, DoctorReport, ProbeResult, ProbeStatus } from './doctor'

/**
 * Human-readable rendering of a {@link DoctorReport} for the `doctor` CLI.
 * Kept separate from the probe library (which is pure data) so the output is
 * trivially testable and the library stays IO-free.
 */

const GLYPH: Record<ProbeStatus, string> = {
  ok: '✓',
  stale: '✗',
  missing: '✗',
  unhealthy: '✗',
  unset: '!',
  'api-key': '!',
}

/** One-word status shown after the glyph, e.g. `MISSING`, `DAEMON-DEAD`. */
function statusWord(status: ProbeStatus): string {
  return status.toUpperCase()
}

function line(r: ProbeResult): string {
  // An `info` gap is a runtime nothing the operator configured runs on: report
  // what was found, but never as a defect — no ✗, no fix line, no issue count.
  const informational = r.severity === 'info' && r.status !== 'ok'
  // A `warning` gap never fails the report but is still a gap worth its fix line.
  const warning = r.severity === 'warning' && r.status !== 'ok'
  const tier = `[T${r.tier}]`
  const suffix = informational && r.runtime !== undefined ? ' (not in use)' : warning ? ' (optional)' : ''
  const head = `${informational ? '·' : warning ? '!' : GLYPH[r.status]} ${tier} ${r.label} — ${statusWord(r.status)}${suffix}`
  const detail = `    ${r.detail}`
  if (r.status === 'ok' || informational || !r.fix) return `${head}\n${detail}`
  return `${head}\n${detail}\n    fix: ${r.fix}`
}

/** Render the full report as a block of text, one stanza per probe. */
export function formatReport(report: DoctorReport, mode: DoctorMode = 'diagnostic'): string {
  const body = report.results.map(line).join('\n')
  const warnings = report.results.filter((r) => r.severity === 'warning' && r.status !== 'ok')
  // One that is only out of date still works; its own line says what it costs.
  const absent = warnings.filter((r) => r.status !== 'stale')
  const warningLine = absent.length
    ? `\n${absent.length} optional tool(s) missing: reviews cannot drive your app or record a video until installed (see the ! lines above).`
    : ''
  const failing = report.results.filter((r) => r.severity === 'error' && r.status !== 'ok')
  const tier1Failing = failing.filter((r) => r.tier === 1)

  let summary: string
  if (report.ok) {
    summary = 'All prerequisites satisfied.'
  } else if (mode === 'gate') {
    summary = report.tier1Ok
      ? `Ready to boot — ${failing.length} warning(s) (Tier-2, non-blocking).`
      : `Cannot boot — ${tier1Failing.length} required (Tier-1) prerequisite(s) missing.`
  } else {
    summary = `${failing.length} issue(s): ${tier1Failing.length} required (Tier-1), ${
      failing.length - tier1Failing.length
    } warning(s).`
  }

  return `runcastle doctor\n\n${body}\n\n${summary}${warningLine}\n`
}
