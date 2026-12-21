import { maskCommand } from '../util/mask-secrets'

/** The project's prepared settings a briefing shows, already resolved project first (`resolvePreparedSettings`). */
export interface PreparedChecks {
  verifyCommands?: string
  knownFailures?: string
}

/**
 * The `## This project's checks` section of a lead's or build worker's opening
 * briefing (leads-and-the-orchestrator-work-in-parallel decision 4): the
 * project's test commands and the tests known to fail, which only the Review
 * worker was shown before, so nobody hunts for the commands or chases a known
 * failure. Empty when neither is recorded.
 */
export function projectChecksSection(prepared: PreparedChecks, audience: 'lead' | 'worker'): string[] {
  const { verifyCommands, knownFailures } = prepared
  if (!verifyCommands && !knownFailures) return []
  const commands = verifyCommands
    ? [
        audience === 'lead'
          ? 'The full checks, which you run once before the review:'
          : 'The full checks, for knowing the commands: your lead runs them whole, you run only the parts that cover your work.',
        '```',
        maskCommand(verifyCommands),
        '```',
      ]
    : []
  const known = knownFailures
    ? ['These already fail on this repo, before any feature: never chase them.', '```', knownFailures, '```']
    : []
  return ["## This project's checks", ...commands, ...known, '']
}
