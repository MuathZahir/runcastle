/**
 * Reading a repo's `conductor.json` (setup-reads-a-repo-s-conductor-json).
 *
 * Conductor, another tool that runs coding agents in parallel, kept a repo's
 * workspace scripts in `conductor.json` at its root:
 * `{ "scripts": { "setup", "run", "archive" }, "runScriptMode" }`, every field
 * optional. Project preparation reads it so the orchestrator proposes the
 * project's setup and dev commands pre-filled instead of asking from scratch
 * (decision 2: `setup` → `setupCommand`, `run` → `devCommand`, `archive` used
 * for nothing). Pure: the server reads the file, this parses its text.
 */

/** The file's name at the repo root. */
export const CONDUCTOR_FILE = 'conductor.json'

/** The scripts a `conductor.json` names: only non-empty strings are kept. */
export interface ConductorScripts {
  setup?: string
  run?: string
  archive?: string
}

/**
 * What the repo's `conductor.json` holds, as the prep view and the
 * orchestrator's start note report it: the scripts found, or why the file
 * could not be read. Absent files are `null` where this is used.
 */
export type ConductorConfig = { ok: true; scripts: ConductorScripts } | { ok: false; reason: string }

const SCRIPT_NAMES = ['setup', 'run', 'archive'] as const

/**
 * A `conductor.json`'s text as its scripts. Fields of the wrong type are
 * skipped one by one (decision 5); text that is not a JSON object is
 * `{ ok: false }` with a short reason, never a throw.
 */
export function parseConductorJson(text: string): ConductorConfig {
  let data: unknown
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    return { ok: false, reason: 'it is not valid JSON' }
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { ok: false, reason: 'it is not a JSON object' }
  }
  const raw = (data as Record<string, unknown>)['scripts']
  const scripts: ConductorScripts = {}
  if (typeof raw === 'object' && raw !== null && !Array.isArray(raw)) {
    for (const name of SCRIPT_NAMES) {
      const value = (raw as Record<string, unknown>)[name]
      if (typeof value === 'string' && value.trim() !== '') scripts[name] = value.trim()
    }
  }
  return { ok: true, scripts }
}

/** Whether a parsed file names any script at all. */
export function hasConductorScripts(config: ConductorConfig | null): boolean {
  return config !== null && config.ok && Object.keys(config.scripts).length > 0
}
