import type { AgentRuntime } from '@runcastle/core'
import { IconClaude, IconCodex } from '../../icons'
import { RUNTIME_LABEL } from '../../lib/settings'

/**
 * The small pieces settings tables share: the column heading row, the
 * hover-revealed row action, and the runtime glyph before a model's name.
 */

/** A column heading row: 12px tertiary, sentence case, no fill. */
export const TABLE_HEAD =
  'min-h-8 border-b border-border-subtle px-2 text-xs font-medium text-text-tertiary'

/** Hover-revealed, like every row action: never visible at rest. */
export const REVEAL =
  'opacity-0 transition-opacity duration-(--dur-1) group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100'

/**
 * Which CLI a model launches, as that provider's glyph. A property of the
 * model, not a status, so it is a neutral icon rather than a coloured chip; the
 * runtime's name is its accessible name and its tooltip.
 */
export function RuntimeIcon({ runtime }: { runtime: AgentRuntime }) {
  const Glyph = runtime === 'codex' ? IconCodex : IconClaude
  return (
    <span
      role="img"
      aria-label={RUNTIME_LABEL[runtime]}
      title={RUNTIME_LABEL[runtime]}
      className="inline-flex size-4 shrink-0 items-center justify-center text-icon"
    >
      <Glyph size={14} />
    </span>
  )
}
