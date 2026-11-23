import { useState } from 'react'
import { cx } from '../src/ui'
import { useTheme } from '../src/lib/theme'
import { useIsPhone } from '../src/lib/use-phone'
import { useDesignReport } from '../../../.runcastle/preview/design-report'

/**
 * The epics-hold-their-own-work design pages' own corner panel, "Design ·
 * states": a button per state, the current one marked, the theme toggle, and
 * the hint for the state in front. It reports the state to the Design tab.
 */
export function StatesPanel<K extends string>({
  states,
  state,
  onPick,
}: {
  states: readonly { key: K; label: string; hint: string }[]
  state: K
  onPick: (s: K) => void
}) {
  const theme = useTheme()
  const phone = useIsPhone()
  const [open, setOpen] = useState(!phone)
  useDesignReport(state)
  const pill = (on: boolean) =>
    cx('h-6 cursor-pointer rounded-md px-2 text-left whitespace-nowrap', on ? 'bg-surface-selected text-text' : 'hover:bg-surface-hover hover:text-text-secondary')
  if (!open) {
    return (
      <button
        type="button"
        data-design-panel
        onClick={() => setOpen(true)}
        style={{ position: 'fixed', right: 12, bottom: 12, zIndex: 1000 }}
        className="h-7 cursor-pointer rounded-md border border-dashed border-border-strong bg-surface-raised px-2.5 font-mono text-xs text-text-tertiary shadow-popover"
      >
        Design · states
      </button>
    )
  }
  return (
    <div
      data-design-panel
      style={{ position: 'fixed', right: 12, bottom: 12, width: 340, zIndex: 1000 }}
      className="flex flex-col gap-1 rounded-lg border border-dashed border-border-strong bg-surface-raised p-1.5 text-xs text-text-tertiary shadow-popover"
    >
      <div className="flex items-center px-1.5 pt-0.5">
        <span className="font-mono text-text-secondary">Design · states</span>
        <button type="button" onClick={() => setOpen(false)} className={cx(pill(false), 'ml-auto')}>
          Hide
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {states.map((s) => (
          <button key={s.key} type="button" aria-pressed={s.key === state} onClick={() => onPick(s.key)} className={pill(s.key === state)}>
            {s.label}
          </button>
        ))}
        <button type="button" onClick={theme.toggle} className={cx(pill(false), 'ml-auto')}>
          {theme.resolved === 'dark' ? 'Light theme' : 'Dark theme'}
        </button>
      </div>
      <p className="m-0 px-2 pb-0.5 leading-4">{states.find((s) => s.key === state)!.hint}</p>
    </div>
  )
}

/** The state named in the address, or the first. */
export function stateFromAddress<K extends string>(states: readonly { key: K }[]): K {
  const asked = new URLSearchParams(location.search).get('state')
  return states.find((s) => s.key === asked)?.key ?? states[0]!.key
}

/** Put the state in the address without a reload. */
export function writeState(state: string): void {
  history.replaceState(null, '', `?${new URLSearchParams({ state }).toString()}`)
}
