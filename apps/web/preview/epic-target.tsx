import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '../src/theme.css'
import '../src/styles.css'
import { TooltipProvider } from '../src/ui/tooltip'
import { ToastProvider, useToast } from '../src/lib/toast'
import { IconButton } from '../src/ui'
import { PageTopbar } from '../src/ui/page'
import { ChatThread } from '../src/components/chat/thread/ChatThread'
import { Composer } from '../src/components/chat/thread/Composer'
import { EpicCompleteOffer } from '../src/components/chat/thread/EpicClose'
import { EpicGlyph } from '../src/components/SidebarEpics'
import { PhoneChatBar } from '../src/components/phone/PhoneChatBar'
import {
  EpicMergeButton,
  EpicRefusalCard,
  EpicTargetMenu,
  EpicTargetSheets,
  offMain,
  type EpicMergeRefusal,
  type TargetBranches,
} from '../src/components/EpicMainBar'
import { ProjectDriveButton } from '../src/components/project/ProjectDriveButton'
import { PanelToggle } from '../src/components/workspace/FeaturePanel'
import { IconBranch, IconGitMerge, IconMore } from '../src/icons'
import type { ThreadItem } from '../src/lib/chat-thread'
import { applyStoredTheme } from '../src/lib/theme'
import { installSilentEventSource } from '../../../.runcastle/preview/event-source'
import { useDesignReport } from '../../../.runcastle/preview/design-report'
import { DesignBar, killLinks } from './calm-design-bar'

/**
 * An epic names its real target, and you can change it
 * (docs/features/an-epic-names-its-real-target-and-you-can-change-it): the
 * epic's bar says the branch it really merges into, in its status and its
 * Merge button, and the status is the menu that changes it. A pick asks once,
 * with how many commits come along. On a phone the same lives in the "…" sheet.
 *
 * The story: Billing Export was cut from main, but the human works on dev.
 *
 * States: ?state=on-main | menu | confirm | confirm-none | changed | on-target |
 * conflict | gone | merging | complete | narrow | phone | phone-branches | phone-confirm.
 *
 */

applyStoredTheme()
installSilentEventSource()
killLinks()

const noop = () => {}
const BRANCH = 'epic/billing-export'
const LIST: TargetBranches = {
  branches: ['main', 'dev', 'release-2', 'spike/pdf-fonts', BRANCH, 'runcastle/scratch'].filter((b) => b !== BRANCH),
  detected: 'main',
  checkout: 'dev',
}
/** Commits main has that each other branch lacks, as the confirm counts them. */
const CARRIED: Record<string, number> = { dev: 12, 'release-2': 0, 'spike/pdf-fonts': 31, main: 0 }

type Key =
  | 'on-main'
  | 'menu'
  | 'confirm'
  | 'confirm-none'
  | 'changed'
  | 'on-target'
  | 'conflict'
  | 'gone'
  | 'merging'
  | 'complete'
  | 'narrow'
  | 'phone'
  | 'phone-branches'
  | 'phone-confirm'

interface Sample {
  target: string
  features: number
  notes: boolean
  pending?: string
  gone?: boolean
  merging?: boolean
  refusal?: EpicMergeRefusal
  offer?: boolean
  told?: boolean
  column?: number
  phone?: 'bar' | 'sheet' | 'branches' | 'confirm'
  openMenu?: boolean
}

const STATES: { key: Key; label: string; hint: string; sample: Sample }[] = [
  {
    key: 'on-main',
    label: 'Cut from main',
    hint: 'Billing Export was cut from main: the status says "3 not on main", Merge says "Merge to main". Click the status to change where it merges.',
    sample: { target: 'main', features: 3, notes: true },
  },
  { key: 'menu', label: 'Menu open', hint: 'The status opened as the shared branch list: main line and your checkout on top, main ticked.', sample: { target: 'main', features: 3, notes: true, openMenu: true } },
  {
    key: 'confirm',
    label: 'Confirm',
    hint: 'dev picked: one small card asks once, with the 12 commits main has that dev lacks.',
    sample: { target: 'main', features: 3, notes: true, pending: 'dev' },
  },
  {
    key: 'confirm-none',
    label: 'Nothing extra',
    hint: 'release-2 already has everything main gave the epic: the count line is left out.',
    sample: { target: 'main', features: 3, notes: true, pending: 'release-2' },
  },
  {
    key: 'changed',
    label: 'Changed',
    hint: 'Changed to dev: the bar says dev, and runcastle’s line in the chat wakes the epic to bring dev in.',
    sample: { target: 'dev', features: 3, notes: true, told: true },
  },
  { key: 'on-target', label: 'On dev', hint: 'Everything is on dev: a quiet "On dev ▾", still the menu; no Merge.', sample: { target: 'dev', features: 0, notes: false } },
  {
    key: 'conflict',
    label: 'Conflict',
    hint: 'dev moved and conflicts: the refusal names dev, and "Ask the epic" asks it to bring dev in.',
    sample: { target: 'dev', features: 3, notes: true, refusal: { kind: 'conflict' } },
  },
  { key: 'gone', label: 'Target gone', hint: 'dev was deleted: "dev is gone ▾" in the warning colour, no count and no Merge; the menu picks another.', sample: { target: 'dev', features: 3, notes: true, gone: true } },
  { key: 'merging', label: 'Merging', hint: 'Merge to dev is running: the menu is off until it lands.', sample: { target: 'dev', features: 3, notes: true, merging: true } },
  { key: 'complete', label: 'Complete card', hint: 'The Complete card names dev: "Merges 3 features to dev, then closes the epic."', sample: { target: 'dev', features: 3, notes: true, offer: true } },
  { key: 'narrow', label: 'Narrow', hint: 'A 500px column: the status keeps its glyph and branch ("dev ▾"), Merge its glyph.', sample: { target: 'dev', features: 3, notes: true, column: 500 } },
  { key: 'phone', label: 'Phone', hint: 'View at 390px. The "…" sheet: "Merge to dev", then "Merges into dev".', sample: { target: 'main', features: 3, notes: true, phone: 'sheet' } },
  { key: 'phone-branches', label: 'Phone · branches', hint: 'View at 390px. The branch sheet, main ticked, the main line and your checkout named.', sample: { target: 'main', features: 3, notes: true, phone: 'branches' } },
  { key: 'phone-confirm', label: 'Phone · confirm', hint: 'View at 390px. The same question as a sheet: the count is read, never hovered.', sample: { target: 'main', features: 3, notes: true, phone: 'confirm', pending: 'dev' } },
]

const ITEMS: ThreadItem[] = [
  { kind: 'user', id: 'u1', text: 'Billing needs a CSV export, branded invoice PDFs and tax lines. Can you cut those?' },
  {
    kind: 'agent',
    id: 'a1',
    model: 'Opus 5.5',
    text: `Three features, each cut from **${BRANCH}** and merging back into it: **Export as CSV**, **Invoice PDF branding** and **Tax lines on invoices**.`,
  },
  { kind: 'user', id: 'r1', from: 'runcastle', text: `Export as CSV merged into ${BRANCH}.` },
  { kind: 'user', id: 'r2', from: 'runcastle', text: `Tax lines on invoices merged into ${BRANCH}.` },
  { kind: 'user', id: 'r3', from: 'runcastle', text: `Invoice PDF branding merged into ${BRANCH}.` },
]

const told = (from: string, to: string): ThreadItem => ({
  kind: 'user',
  id: 'told',
  from: 'runcastle',
  text: `This epic now merges into ${to} (it was ${from}). Bring ${to} into ${BRANCH} and settle any conflicts.`,
})

/** Open the status's branch list after load, as a click would. */
function useOpenMenu(on: boolean, key: string) {
  useEffect(() => {
    if (!on) return
    const t = setTimeout(() => document.querySelector<HTMLButtonElement>('[data-target-menu] button')?.click(), 200)
    return () => clearTimeout(t)
  }, [on, key])
}

/** Open the phone's "…" sheet after load, as a tap would. */
function useOpenMore(on: boolean, key: string) {
  useEffect(() => {
    if (!on) return
    const t = setTimeout(() => document.querySelector<HTMLButtonElement>('button[aria-label="More"]')?.click(), 200)
    return () => clearTimeout(t)
  }, [on, key])
}

function useEpic(initial: Sample) {
  const toast = useToast()
  const [s, setS] = useState<Sample>(initial)
  const [items, setItems] = useState<ThreadItem[]>(initial.told ? [...ITEMS, told('main', initial.target)] : ITEMS)
  const [changing, setChanging] = useState(false)
  return {
    s,
    items,
    changing,
    pick: (b: string) => setS((x) => ({ ...x, pending: b })),
    cancel: () => setS((x) => ({ ...x, pending: undefined, phone: x.phone ? 'bar' : undefined })),
    confirm: () => {
      setChanging(true)
      setTimeout(() => {
        setChanging(false)
        setItems((is) => [...is, told(s.target, s.pending!)])
        setS((x) => ({ ...x, target: x.pending!, pending: undefined, gone: false, refusal: undefined, phone: x.phone ? 'bar' : undefined }))
      }, 900)
    },
    merge: () => {
      setS((x) => ({ ...x, merging: true }))
      setTimeout(() => {
        setS((x) => ({ ...x, merging: false, features: 0, notes: false }))
        toast.push(`3 features merged to ${s.target}`, 'success')
      }, 1200)
    },
    dismiss: () => setS((x) => ({ ...x, refusal: undefined, offer: false })),
    phone: (p: Sample['phone']) => setS((x) => ({ ...x, phone: p })),
  }
}

/** The bar's status, which is the target menu, and Merge. */
function BarParts({ epic }: { epic: ReturnType<typeof useEpic> }) {
  const { s } = epic
  // A deleted target is in no branch list, and the checkout cannot sit on it.
  const list: TargetBranches = s.gone ? { branches: LIST.branches!.filter((b) => b !== s.target), detected: 'main', checkout: 'main' } : LIST
  return {
    status: (
      <span data-target-menu className="flex min-w-0">
        <EpicTargetMenu
          branch={BRANCH}
          target={s.target}
          features={s.features}
          notes={s.notes}
          gone={s.gone ?? false}
          list={list}
          disabled={s.merging ?? false}
          pending={s.pending ?? null}
          carried={s.pending ? CARRIED[s.pending] : undefined}
          changing={epic.changing}
          onPick={epic.pick}
          onConfirm={epic.confirm}
          onCancel={epic.cancel}
        />
      </span>
    ),
    merge: s.gone ? null : (
      <span className="mr-1 flex">
        <EpicMergeButton
          target={s.target}
          features={s.features}
          notes={s.notes}
          merging={s.merging ?? false}
          refusal={s.refusal ?? null}
          onMerge={epic.merge}
          onDismissRefusal={epic.dismiss}
          onAskEpic={epic.dismiss}
        />
      </span>
    ),
  }
}

function Desktop({ sample, stateKey }: { sample: Sample; stateKey: string }) {
  const epic = useEpic(sample)
  useOpenMenu(sample.openMenu ?? false, stateKey)
  const { s } = epic
  const parts = BarParts({ epic })
  return (
    <section
      aria-label="Billing Export"
      className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface"
      {...(s.column ? { style: { maxWidth: s.column } } : {})}
    >
      <PageTopbar
        crumbs={[{ label: 'Billing Export', icon: <EpicGlyph small color="teal" icon="layers" />, shrink: true, floor: 'min-w-22' }]}
        trail
        actionsGiveWay
        status={parts.status}
        actions={
          <>
            <ProjectDriveButton
              card={{ state: 'ready' }}
              starting={false}
              scenarios={{ own: [], others: [], othersLabel: 'Scenarios', defaultScenario: null }}
              onStart={noop}
              onSetUp={noop}
              onReturn={noop}
              branch={BRANCH}
            />
            {parts.merge}
            <IconButton label="Epic actions" size="md" icon={<IconMore />} className="shrink-0" />
            <PanelToggle open={false} views={['details']} onToggle={noop} />
          </>
        }
      />
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ChatThread
          items={epic.items}
          state="idle"
          tail={
            s.offer ? (
              <EpicCompleteOffer
                epic={{ title: 'Billing Export', color: 'teal', icon: 'layers' }}
                startedAt={Date.now() - 23 * 86_400_000}
                recent={[
                  { title: 'Invoice PDF branding', mergedAt: Date.now() - 2 * 3_600_000 },
                  { title: 'Tax lines on invoices', mergedAt: Date.now() - 26 * 3_600_000 },
                ]}
                shipped={12}
                drafts={2}
                offMain={s.features}
                target={s.target}
                onComplete={noop}
                onLater={epic.dismiss}
              />
            ) : undefined
          }
          footer={<Composer value="" onChange={noop} state="idle" onSend={noop} placeholder="Message the epic" />}
        />
      </div>
    </section>
  )
}

function Phone({ sample, stateKey }: { sample: Sample; stateKey: string }) {
  const epic = useEpic(sample)
  const { s } = epic
  useOpenMore(sample.phone === 'sheet', stateKey)
  const waiting = offMain(s.features, s.notes)
  return (
    <div className="mx-auto flex h-full w-full max-w-[390px] flex-col overflow-hidden border-x border-border bg-surface">
      <PhoneChatBar
        title="Billing Export"
        onBack={noop}
        actions={[
          ...(waiting && !s.gone
            ? [{ key: 'merge', icon: <IconGitMerge />, label: `Merge to ${s.target}`, hint: 'The epic stays open', onClick: epic.merge }]
            : []),
          {
            key: 'target',
            icon: <IconBranch />,
            label: s.gone ? `${s.target} is gone` : `Merges into ${s.target}`,
            hint: 'Change the branch',
            onClick: () => epic.phone('branches'),
          },
        ]}
      />
      {s.refusal && (
        <div className="shrink-0 px-3 pt-2">
          <EpicRefusalCard refusal={s.refusal} target={s.target} onDismiss={epic.dismiss} />
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <ChatThread items={epic.items} state="idle" footer={<Composer value="" onChange={noop} state="idle" onSend={noop} placeholder="Message the epic" />} />
      </div>
      <EpicTargetSheets
        step={s.phone === 'branches' ? 'branches' : s.phone === 'confirm' ? 'confirm' : null}
        target={s.target}
        list={LIST}
        pending={s.pending ?? null}
        carried={s.pending ? CARRIED[s.pending] : undefined}
        changing={epic.changing}
        onPick={(b) => {
          epic.pick(b)
          epic.phone('confirm')
        }}
        onConfirm={epic.confirm}
        onClose={epic.cancel}
      />
    </div>
  )
}

function Page() {
  const [key, setKey] = useState<Key>(() => STATES.find((s) => s.key === new URLSearchParams(location.search).get('state'))?.key ?? 'on-main')
  useDesignReport(key, {})
  const state = STATES.find((s) => s.key === key)!
  const go = (k: Key) => {
    setKey(k)
    history.replaceState(null, '', `?state=${k}`)
  }
  return (
    <div className="flex h-screen flex-col bg-canvas">
      <DesignBar states={STATES} state={key} onPick={go} hint={state.hint} />
      <div className="flex min-h-0 flex-1 p-3">
        {state.sample.phone ? (
          <Phone key={key} sample={state.sample} stateKey={key} />
        ) : (
          <Desktop key={key} sample={state.sample} stateKey={key} />
        )}
      </div>
    </div>
  )
}

const rootEl = document.getElementById('root')
if (!rootEl) throw new Error('#root not found')
createRoot(rootEl).render(
  <StrictMode>
    <TooltipProvider>
      <ToastProvider>
        <Page />
      </ToastProvider>
    </TooltipProvider>
  </StrictMode>,
)
