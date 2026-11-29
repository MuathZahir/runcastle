/**
 * The pictures on runcastle.dev/docs: the app's own components on sample data,
 * one per `<!-- app:<name> -->` marker in the docs pages. `docs-pages.tsx`
 * renders them to static HTML for the site; `docs-pictures.html` mounts them
 * live, one state per picture, so they can be looked at before a render.
 *
 * One running example throughout: tags on shiplog, the README's demo app.
 */
import type { ReactElement, ReactNode } from 'react'
import type { DesignEntry, ScenarioEntry, ThreadItem } from '@runcastle/core'
import { Button, cx } from '../src/ui'
import { ThreadItemView, opensTurn } from '../src/components/chat/thread/ChatThread'
import { FeatureStatusLine } from '../src/components/workspace/FeatureStatusLine'
import { HeaderAction } from '../src/components/workspace/HeaderAction'
import { DesignBar } from '../src/components/design/DesignList'
import { WorkersStartedCard, type WorkerStartedRow } from '../src/components/workers/WorkersStartedCard'
import { ReviewPackageCard } from '../src/components/review/ReviewPackageCard'
import { ScenarioControl } from '../src/components/review/ScenarioPicker'
import { DriveNotes } from '../src/components/review/DriveNotes'
import { Checklist, ChecklistRow } from '../src/components/Checklist'
import { StepActions, StepHeading } from '../src/components/first-run/StepLayout'
import { ModelTable, type TableModel, type TableRow } from '../src/components/settings/ModelTable'
import { NoteDot, NoteRow } from '../src/components/project/NoteRow'
import { IconArrowRight, IconSparkle, IconTerminal } from '../src/icons'
import { TAGS_PACKAGE } from './readme-shots-data'

const noop = (): void => {}
const now = Date.now()

// ---------------------------------------------------------------- the frame

/** One app surface, as it sits in the app: a bordered panel on the canvas. */
function Panel({ children }: { children: ReactNode }) {
  return <div className="overflow-hidden rounded-lg border border-border bg-canvas">{children}</div>
}

/** The feature header row: title, status line, the one next step. */
function FeatureHeader({ title, status, action }: { title: string; status: Parameters<typeof FeatureStatusLine>[0]['status']; action?: Parameters<typeof HeaderAction>[0]['action'] }) {
  return (
    <div className="flex h-11 items-center gap-3 border-b border-border px-4">
      <span className="text-md font-medium text-text">{title}</span>
      <FeatureStatusLine status={status} />
      <span className="flex-1" />
      {action && <HeaderAction action={action} busy={false} onAction={noop} />}
    </div>
  )
}

/** One row of the chat: a thread item, or the card of workers a lead's turn started. */
type Row = ThreadItem | { kind: 'workers'; id: string; rows: WorkerStartedRow[] }

/** A run of chat rows, spaced as the chat thread spaces them. A workers card ends the lead's own turn. */
function Thread({ items }: { items: Row[] }) {
  return (
    <div className="flex flex-col">
      {items.map((item, i) => (
        <div key={item.id} className={cx('flex min-w-0 flex-col', i > 0 && (item.kind !== 'workers' && opensTurn(item) ? 'mt-10' : 'mt-3'))}>
          {item.kind === 'workers' ? <WorkersStartedCard rows={item.rows} /> : <ThreadItemView item={item} locked={false} />}
        </div>
      ))}
    </div>
  )
}

/** shiplog, the user's app, as their own dev server would draw it (not runcastle's UI). */
function Shiplog({ filter, entries }: { filter?: string; entries: { mood: 'win' | 'grind'; text: string; when: string; tags: string[] }[] }) {
  const mood = { win: { bg: '#173a26', fg: '#5fd08a' }, grind: { bg: '#3b3214', fg: '#e6c35c' } }
  const box = { border: '1px solid #2c3039', borderRadius: 10, background: '#1c1f26' }
  return (
    <div style={{ background: '#15171c', color: '#e8e9ec', font: '14px/1.5 system-ui, sans-serif', padding: '22px 24px' }}>
      <div style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.02em' }}>shiplog</div>
      <div style={{ color: '#9aa0ab', margin: '2px 0 16px' }}>A tiny ship-journal.</div>
      {filter && (
        <div style={{ color: '#9aa0ab', fontSize: 13, margin: '0 0 10px' }}>
          Filter: <span style={{ color: '#7aaafa' }}>#{filter}</span>
        </div>
      )}
      {entries.map((e) => (
        <div key={e.text} style={{ ...box, padding: '12px 14px', marginBottom: 10 }}>
          <span style={{ background: mood[e.mood].bg, color: mood[e.mood].fg, borderRadius: 5, padding: '1px 7px', fontSize: 11, fontWeight: 600, letterSpacing: '0.05em' }}>
            {e.mood.toUpperCase()}
          </span>
          {e.tags.map((t) => (
            <span key={t} style={{ marginLeft: 6, border: '1px solid #2f4a7a', color: '#9cc0ff', borderRadius: 999, padding: '0 8px', fontSize: 12 }}>
              #{t}
            </span>
          ))}
          <div style={{ margin: '6px 0 2px', fontSize: 15 }}>{e.text}</div>
          <div style={{ color: '#7c828e', fontSize: 12 }}>{e.when}</div>
        </div>
      ))}
    </div>
  )
}

const ENTRIES = [
  { mood: 'win' as const, text: 'Shipped the mood filter.', when: 'Today, 4:12 PM', tags: ['release'] },
  { mood: 'grind' as const, text: 'Chasing a flaky test in the entry store.', when: 'Yesterday, 6:30 PM', tags: ['bug', 'store'] },
]

// ---------------------------------------------------------------- the workers

/** The two parts the plan hands to workers; the agent builds the tags table itself. */
const CHIPS: WorkerStartedRow = {
  workerId: 'worker_chips',
  label: 'Tag chips',
  purpose: 'Tag chips on an entry: add, suggest, remove (on 6 Sol)',
  kind: 'on-its-own',
}
const FILTER: WorkerStartedRow = {
  workerId: 'worker_filter',
  label: 'Tag filter',
  purpose: 'Filter the feed by one or more tags (on Sonnet 5.5)',
  kind: 'on-its-own',
}

// ---------------------------------------------------------------- the models table

export const OPUS = 'claude-opus-5-5'
export const MODELS: TableModel[] = [
  { id: OPUS, label: 'Opus 5.5', runtime: 'claude-code', efforts: ['low', 'medium', 'high', 'xhigh', 'max'], fast: true },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', runtime: 'claude-code', efforts: ['low', 'medium', 'high', 'max'], fast: false },
  { id: 'gpt-6-sol', label: '6 Sol', runtime: 'codex', efforts: ['low', 'medium', 'high', 'xhigh'], fast: false },
]
const UNSET = { model: null, effort: null, fast: null }
const FOLLOWS = { from: 'Default', model: OPUS, effort: 'high', fast: false }
/** Settings → Models as the app lists it: Default, then each kind of work (MODEL_STEP_LABEL). */
export const ROWS: TableRow[] = [
  { key: 'default', label: 'Default', description: 'Any work below you leave unset', own: { model: OPUS, effort: 'high', fast: null } },
  { key: 'project', label: 'Planning', description: 'Epics, which turn your requests into features', own: { model: null, effort: 'xhigh', fast: true }, follows: FOLLOWS },
  { key: 'chat', label: 'Running a feature', description: 'The agent you talk with in each feature’s chat', own: UNSET, follows: FOLLOWS },
  { key: 'worker', label: 'Building parts', description: 'Workers a feature’s agent starts for parts of it', own: { model: 'gpt-6-sol', effort: null, fast: null }, follows: FOLLOWS },
  { key: 'review', label: 'Reviewing', description: 'Checks a feature before you try it', own: { model: 'claude-sonnet-5-5', effort: null, fast: null }, follows: FOLLOWS },
  { key: 'prepare', label: 'Test drives', description: 'Gets the app ready for you to try it', own: UNSET, follows: FOLLOWS },
]

// ---------------------------------------------------------------- the pictures

const SCENARIO: ScenarioEntry = { file: '.runcastle/scenarios/tags/entries-with-tags.ts', group: 'Tags', name: 'Entries with tags', own: true, hasCall: false }

const DESIGN: DesignEntry = { id: 'dsn_1', title: 'Tag chips on an entry', path: '/preview/tag-chips.html', width: 1440, state: 'waiting', isNew: true, shownAt: now - 60_000, report: null }

/** Each picture: the element, the width it is laid out at, and the caption under it on the page. */
export interface Picture {
  width: number
  caption: string
  el: ReactElement
}

export const PICTURES: Record<string, Picture> = {
  wizard: {
    width: 600,
    caption: 'Connect at least one coding agent to continue.',
    el: (
      <Panel>
        <div className="px-6 py-6">
          <StepHeading title="Connect a coding agent">
            runcastle drives whichever agent you have — sign in to one or both. The ones you connect here are the ones whose models you can pick later.
          </StepHeading>
          <div className="mt-6">
            <Checklist>
              <ChecklistRow label="Claude Code" status="Ready" detail="Signed in" ok />
              <ChecklistRow label="Codex" status="Not signed in" detail="Installed" ok={false}>
                <Button size="sm" icon={<IconTerminal />} onClick={noop}>
                  Run codex login
                </Button>
              </ChecklistRow>
            </Checklist>
          </div>
          <StepActions>
            <Button variant="primary" icon={<IconArrowRight />} onClick={noop}>
              Continue
            </Button>
          </StepActions>
        </div>
      </Panel>
    ),
  },
  models: {
    width: 820,
    caption: 'Settings → Models. A row left on Default uses the default model.',
    el: (
      <Panel>
        <div className="px-5 pt-4 pb-5">
          <ModelTable rows={ROWS} models={MODELS} onChange={noop} />
        </div>
      </Panel>
    ),
  },
  orchestrator: {
    width: 660,
    caption: 'Most of this idea was already being built. The orchestrator says where, then asks about the rest.',
    el: (
      <Panel>
        <div className="flex h-11 items-center gap-2 border-b border-border px-4">
          <span className="text-md font-medium text-text">Orchestrator</span>
          <span className="text-sm text-text-tertiary">Shared team feed</span>
        </div>
        <div className="px-5 py-4">
          <Thread
            items={[
              { kind: 'user', id: 'u3', text: 'Everyone on the team posts to one feed, and on Friday we all get a recap email of what shipped.' },
              { kind: 'work', id: 'w3', steps: [], seconds: 120 },
              {
                kind: 'agent',
                id: 'a3',
                text:
                  'About two thirds of this is already in flight:\n\n- **The shared feed** is mostly *Realtime team collaboration*, building now.\n- **The Friday email** can share *Weekly digest email*\'s sending code.\n\nWhat neither covers: entries have no author, and nobody has an email address.\n\nFirst question, since it decides the size of this: **is one install one team**, or do you want real accounts?',
              },
            ]}
          />
        </div>
      </Panel>
    ),
  },
  notes: {
    width: 520,
    caption: 'Open notes wait here until you triage them.',
    el: (
      <Panel>
        <div className="flex h-10 items-center border-b border-border px-4 text-sm font-medium text-text">Notes</div>
        <section aria-label="Notes" className="flex flex-col">
          <div className="flex items-center gap-3 px-4 pt-3 pb-2">
            <span className="min-w-0 flex-1 text-xs text-pretty text-text-tertiary">Grouped, questioned and routed in a triage chat.</span>
            <Button size="sm" icon={<IconSparkle />} className="shrink-0" onClick={noop}>
              Triage 3
            </Button>
          </div>
          <ul className="m-0 flex list-none flex-col px-1 py-1">
            <NoteRow lead={<NoteDot />} when="33m">The empty feed says "No entries" while it is still loading.</NoteRow>
            <NoteRow lead={<NoteDot />} when="56m">Mood chips wrap onto a second line at phone width.</NoteRow>
            <NoteRow lead={<NoteDot />} when="3h">Let me press N anywhere to start a new entry.</NoteRow>
          </ul>
        </section>
      </Panel>
    ),
  },
  plan: {
    width: 640,
    caption: 'The agent says what it will build, then starts.',
    el: (
      <Panel>
        <FeatureHeader title="Entry tags" status={{ kind: 'working', label: 'Working' }} action={{ label: 'Stop', kind: 'stopAgent', danger: true }} />
        <div className="px-5 py-4">
          <Thread
            items={[
              { kind: 'user', id: 'u1', text: 'Let me tag entries and filter the feed by one or more tags.' },
              { kind: 'work', id: 'w1', steps: [], seconds: 252 },
              {
                kind: 'agent',
                id: 'a1',
                model: 'Opus 5.5',
                text:
                  'Here is what I will build:\n\n1. **A tags table** and the entry-to-tag link, which I do myself\n2. **Tag chips** on an entry: add, suggest, remove, by a worker\n3. **Filter the feed** by one or more tags, by a second worker\n\nDecided without you: **suggestions come from tags you already used**, not from the entry\'s text. Tell me if you want that changed.\n\nStarting now. A review test drives it before you try it.',
              },
            ]}
          />
        </div>
      </Panel>
    ),
  },
  design: {
    width: 800,
    caption: 'The design runs in your app. Approve accepts it.',
    el: (
      <Panel>
        <div className="grid grid-cols-1 sm:grid-cols-[5fr_7fr]">
          <div className="px-5 py-4">
            <Thread
              items={[
                {
                  kind: 'agent',
                  id: 'a2',
                  text: 'I built the tag chips with your own `EntryCard`, on sample entries. It is your app, running.\n\nApprove it, or tell me what to change.',
                },
              ]}
            />
          </div>
          <div className="border-t border-border sm:border-t-0 sm:border-l">
            <DesignBar design={DESIGN} index={0} count={1} othersWaiting={0} onBack={noop} onStep={noop} onApprove={noop} />
            <Shiplog entries={ENTRIES} />
          </div>
        </div>
      </Panel>
    ),
  },
  round: {
    width: 620,
    caption: 'Two parts build at the same time, one on Codex and one on Claude.',
    el: (
      <Panel>
        <FeatureHeader title="Entry tags" status={{ kind: 'working', label: 'Working' }} action={{ label: 'Stop', kind: 'stopAgent', danger: true }} />
        <div className="px-5 py-4">
          <Thread
            items={[
              { kind: 'work', id: 'w4', steps: [], seconds: 384 },
              {
                kind: 'agent',
                id: 'a4',
                model: 'Opus 5.5',
                text: 'The tags table is in and its tests pass. Both workers are building on top of it; each lands its part on the feature\'s branch when its tests pass.',
              },
              { kind: 'workers', id: 'cw1', rows: [{ ...CHIPS, status: 'working' }, { ...FILTER, status: 'working' }] },
            ]}
          />
        </div>
      </Panel>
    ),
  },
  review: {
    // The package card caps at 520px in the app; the panel hugs it (520 + the 2×20px padding).
    width: 560,
    caption: 'The review package. With nothing left to fix, the next step is Merge.',
    el: (
      <Panel>
        <div className="flex flex-col gap-3 px-5 py-4">
          <ReviewPackageCard pack={TAGS_PACKAGE} onOpen={noop} />
          <div className="flex items-center gap-3">
            <FeatureStatusLine status={{ kind: 'needsYou', label: 'Ready to test' }} />
            <HeaderAction action={{ label: 'Merge & ship', kind: 'merge' }} busy={false} onAction={noop} />
          </div>
        </div>
      </Panel>
    ),
  },
  drive: {
    width: 820,
    caption: 'A test drive of the feature branch, with one note written.',
    el: (
      <Panel>
        <div className="flex min-h-11 flex-wrap items-center gap-2 border-b border-border px-3 py-1.5">
          <span className="text-sm text-text-secondary">
            Driving <span className="font-mono text-text">feature/entry-tags</span>
          </span>
          <ScenarioControl
            menu={{ own: [SCENARIO], others: [], othersLabel: 'Scenarios', defaultScenario: SCENARIO }}
            scenario={{ file: SCENARIO.file, name: SCENARIO.name, status: 'landed' }}
            blank={false}
            onPick={noop}
            onNew={noop}
          />
          <span className="flex-1" />
          <Button size="sm" variant="secondary" onClick={noop}>
            Stop drive
          </Button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-[7fr_5fr]">
          <Shiplog filter="release" entries={[ENTRIES[0]!, { mood: 'win', text: 'Markdown export works, tables included.', when: 'Mon, 11:05 AM', tags: ['release', 'export'] }]} />
          <div className="flex flex-col border-t border-border sm:border-t-0 sm:border-l">
            <div className="flex h-10 items-center px-4 text-sm font-medium text-text">Notes</div>
            <DriveNotes
              notes={[{ id: 'n1', text: 'Removing the last tag leaves an empty chip behind.', when: '1m' }]}
              foot={null}
              onOpenPicture={noop}
              onEdit={noop}
              onDelete={noop}
              onPicture={noop}
            />
          </div>
        </div>
      </Panel>
    ),
  },
}
