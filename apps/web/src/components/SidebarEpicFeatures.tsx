import { useState, type ReactNode } from "react";
import { isReadyToTestWhy, USAGE_LIMIT_WORDS, usageLimitResumes, usageLimitWords } from "@runcastle/core";
import { cx, DoneDot, UsageLimitMark } from "../ui";
import type { FeatureListItem } from "../lib/api";
import { limitHeldUntil, needsMe, triageOf, unseenNeed, upNextProblem } from "../lib/feature-ui";
import { relTimeAgo } from "../lib/format";
import { UNKNOWN_BASE } from "../lib/base-branch";
import {
  workerGroups,
  WORKER_STATUS_WORDS,
  workerStatusWhy,
  type WorkerEntry,
} from "../lib/workers";
import {
  IconAlert,
  IconBranch,
  IconArrowRight,
  IconChevronRight,
  IconClock,
  IconGitMerge,
  IconMessage,
  IconPlus,
} from "../icons";
import { IconButton } from "../ui";
import { FeatureActionsMenu, type FeatureAction } from "./FeatureActionsMenu";
import { openRowMenu, SIDEBAR_CARD, type FeatureWorkers } from "./SidebarParts";
import { usePrefetchProps, usePrefetchThreadProps } from "../lib/prefetch-feature";

/**
 * The features inside an epic's card (docs/features/a-calmer-sidebar): what
 * needs you stands out, the rest folds away. Each feature is one line — its
 * mark in front, its title, and an arrow at the end when it has live workers —
 * with no status words and no progress ring (decisions 2, 5, 9). Features that need you come
 * first; every other one folds into one quiet line, "3 working · 1 idle",
 * opened per epic (decision 3). The feature in front always shows, folded or not.
 */

/** A title's room for one or two hover controls, kept while they show. */
const HOVER_ROOM_ONE =
  "group-hover/nav:mr-5 group-has-[:focus-visible]/nav:mr-5";
const HOVER_ROOM_TWO =
  "group-hover/nav:mr-11 group-has-[:focus-visible]/nav:mr-11";

/** A row's hover controls show on hover or keyboard focus. */
const CONCEAL = "group-hover/nav:hidden group-has-[:focus-visible]/nav:hidden";
const REVEAL =
  "opacity-0 group-hover/nav:opacity-100 group-has-[:focus-visible]/nav:opacity-100";

/** One feature in an epic's card, with what it takes to draw it. */
export interface EpicFeatureItem {
  feature: FeatureListItem;
}

// ---------------------------------------------------------------------------
// Remembered folds: kept on this browser, closed by default.
// ---------------------------------------------------------------------------

function useStoredOpen(key: string): [boolean, () => void] {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  });
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try {
      if (next) localStorage.setItem(key, "1");
      else localStorage.removeItem(key);
    } catch {
      // localStorage unavailable (private mode): the fold still holds in-session.
    }
  };
  return [open, toggle];
}

const EPIC_FOLD_KEY = (epicId: string) =>
  `runcastle.sidebar.epicOpen:${epicId}`;
const WORKERS_OPEN_KEY = (featureId: string) =>
  `runcastle.sidebar.workersOpen:${featureId}`;

// ---------------------------------------------------------------------------
// The marks: one icon at the front of a row, in the app's own line style
// ---------------------------------------------------------------------------

/** What a row is waiting on: go test it, go answer it, or something broke (decision 10). */
export type NeedKind = "ready" | "question" | "failed" | "stuck";

/**
 * A row that needs you stands out in its epic's colour (`--need`, grey on a
 * card with none) and stays still: a tint behind it, its mark in a small tile,
 * an unread dot at its end, and a count in the epic's head. Only working rows
 * move, so motion always means "busy" and stillness plus colour means "you".
 */
export const NEED_VARS =
  "[--need:var(--epic,var(--color-text-secondary))] [--need-text:var(--epic-text,var(--color-text))]";
/** A lone feature has no epic colour: what needs you there wears the app's accent. */
export const LONE_NEED_VARS =
  "[--need:var(--color-accent)] [--need-text:var(--color-accent-text)]";
/** A needs-you row's mark: the icon alone in the epic's colour, no tile behind it (a-calmer-sidebar-again). */
const NEED_TILE = "text-(--need-text)";

/** A mark outside the tray (an epic's own question), in the epic's colour, soft enough to sit beside grey. */
const SOFT_EPIC =
  "text-[color-mix(in_oklab,var(--epic-text,var(--color-text-secondary))_85%,var(--color-text-tertiary))]";

const NEED_LABEL: Record<NeedKind, string> = {
  ready: "Ready to test",
  question: "Asks you",
  failed: "Failed",
  stuck: "Can't start",
};

/** Ready to test: an outlined play, drawn like the app's other line icons. */
function IconRun({ size = 14 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M5 3.6v8.8a.5.5 0 0 0 .76.43l7.04-4.4a.5.5 0 0 0 0-.86L5.76 3.17A.5.5 0 0 0 5 3.6z" />
    </svg>
  );
}

/** A row's mark: lit (the epic's look for "needs you") on a needs-you row, soft epic colour in an epic's head, red when something broke. */
export function NeedMark({
  kind,
  soft = false,
  lit = false,
}: {
  kind: NeedKind;
  soft?: boolean;
  lit?: boolean;
}) {
  const danger = kind === "failed" || kind === "stuck";
  const tone = danger
    ? "text-danger"
    : soft
      ? SOFT_EPIC
      : lit
        ? NEED_TILE
        : "text-text-secondary";
  return (
    <span
      aria-label={NEED_LABEL[kind]}
      role="img"
      className={cx(
        "relative inline-flex size-4 shrink-0 items-center justify-center",
        tone,
      )}
    >
      {kind === "ready" ? (
        <IconRun />
      ) : kind === "question" ? (
        <IconMessage size={14} />
      ) : (
        <IconAlert size={14} />
      )}
    </span>
  );
}

/** How many rows in a list need you and are not seen yet: the head's count (dots-go-when-you-ve-seen-them decision 8). */
export function needCount(items: readonly EpicFeatureItem[]): number {
  return items.filter((x) => triageOf(x.feature) === "needsYou" && unseenNeed(x.feature.need)).length;
}

/** Whether every unseen need {@link needCount} counts is a ready to test: the head's count turns green (a-green-dot-when-work-is-done decision 4). */
export function needsAllDone(items: readonly EpicFeatureItem[]): boolean {
  const counted = items.filter((x) => triageOf(x.feature) === "needsYou" && unseenNeed(x.feature.need));
  return counted.length > 0 && counted.every((x) => isReadyToTestWhy(x.feature.need?.why ?? ""));
}

/**
 * A chat's own needs-you dot, on a feature row or at an epic's name: the
 * epic's colour (`--need`) until opened, then a quiet gray while the question
 * stays open (dots-go-when-you-ve-seen-them decision 2, the human's pick).
 */
export function NeedDot({ label, seen }: { label: string; seen: boolean }): ReactNode {
  return (
    <span
      role="img"
      aria-label={seen ? `${label} · seen` : label}
      className={cx(
        "size-1.5 shrink-0 rounded-full",
        seen
          ? "bg-[color-mix(in_oklab,var(--color-text-tertiary)_65%,transparent)]"
          : "bg-(--need)",
      )}
    />
  );
}

/** A working row's mark: a small spinner, the one thing in the block that moves. */
function WorkingMark() {
  return (
    <span
      aria-label="Working"
      role="img"
      className="inline-flex size-4 shrink-0 items-center justify-center"
    >
      <span className="size-3 rounded-full border-[1.5px] border-[color-mix(in_oklab,var(--color-text-tertiary)_30%,transparent)] border-t-text-tertiary [animation:spin_1.1s_linear_infinite]" />
    </span>
  );
}

/** Whether a feature has a failed live worker: the server sets no need for it, so the sidebar marks it red itself. */
function hasFailedWorker(workers: FeatureWorkers | undefined): boolean {
  return !!workers?.entries.some((w) => !w.old && w.status === "failed");
}

/**
 * A feature's mark: a small dot, never an icon, so a row never reads as a second
 * epic head. The epic's colour when it needs you, red when something broke, a
 * small spinner while it works, a still pause while the usage limit holds it,
 * a hollow dot when parked, nothing at rest.
 */
export function rowDot(f: FeatureListItem, failed: boolean): ReactNode {
  const need = needsMe(f);
  if (need)
    return isReadyToTestWhy(need.why) ? (
      <DoneDot label={NEED_LABEL.ready} seen={!!need.seen} />
    ) : (
      <NeedDot label={NEED_LABEL.question} seen={!!need.seen} />
    );
  if (failed || upNextProblem(f))
    return (
      <span
        role="img"
        aria-label={NEED_LABEL[failed ? "failed" : "stuck"]}
        className="size-1.5 rounded-full bg-danger"
      />
    );
  if (triageOf(f) === "working")
    return (
      <span
        role="img"
        aria-label="Working"
        className="size-2.5 rounded-full border-[1.5px] border-[color-mix(in_oklab,var(--color-text-tertiary)_30%,transparent)] border-t-text-tertiary [animation:spin_1.1s_linear_infinite]"
      />
    );
  if (limitHeldUntil(f) !== null) return <UsageLimitMark />;
  if (triageOf(f) === "drafts")
    return (
      <span
        role="img"
        aria-label="Parked"
        className="size-1.5 rounded-full border border-icon"
      />
    );
  return null;
}

/** The row's hover line: the full title, what it waits on (the reason the row no longer says) and since when. */
export function featureTooltip(f: FeatureListItem, failed: boolean): string {
  const ago = relTimeAgo(f.lastActivityAt);
  const need = needsMe(f);
  if (need) return `${f.title} — ${need.why} · ${ago}`;
  if (failed) return `${f.title} — a worker failed · ${ago}`;
  const problem = upNextProblem(f);
  if (problem) return `${f.title} — ${problem}`;
  const held = limitHeldUntil(f);
  if (held !== null) return `${f.title} — ${usageLimitWords(held)} · ${ago}`;
  return `${f.title} · ${ago}`;
}

// ---------------------------------------------------------------------------
// One feature, one line: [mark] title ……… [arrow]
// ---------------------------------------------------------------------------

/** The arrow at a row's end that opens its live workers (decision 9). */
function Disclosure({
  open,
  onToggle,
  label,
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={label}
      title={open ? "Hide workers" : "Show workers"}
      onClick={onToggle}
      className="relative z-10 inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-icon transition-colors duration-(--dur-1) ease-app hover:bg-fill hover:text-text-secondary"
    >
      <IconChevronRight
        size={12}
        className={cx(
          "transition-transform duration-(--dur-2) ease-app",
          open && "rotate-90",
        )}
      />
    </button>
  );
}

/** A row's hover controls, just before its arrow when it has one. */
function RowActions({
  children,
  beforeArrow,
}: {
  children: ReactNode;
  beforeArrow: boolean;
}) {
  return (
    <span
      data-row-actions=""
      className={cx(
        "absolute top-1/2 z-10 flex -translate-y-1/2 items-center rounded-md transition-opacity duration-(--dur-1)",
        beforeArrow ? "right-7" : "right-1",
        REVEAL,
      )}
    >
      {children}
    </span>
  );
}

/**
 * A feature as one line: its mark in front, its title, and the arrow to its
 * live workers at the end. No time and no status words; the hover says both.
 * The whole row opens it; "+" and "…" show on hover.
 */
function EpicFeatureRow({
  f,
  active,
  onSelect,
  actions,
  onNewWorker,
  workers,
  workersOpen = false,
  onToggleWorkers,
  failed = false,
  lone = false,
}: {
  f: FeatureListItem;
  /**
   * A quick feature's own row, outside any card: its title starts at the
   * section's edge, under the "Quick features" heading.
   */
  lone?: boolean;
  active: boolean;
  onSelect: (id: string) => void;
  actions: FeatureAction[];
  onNewWorker?: (() => void) | undefined;
  /** Its live workers, when it has some. */
  workers?: readonly WorkerEntry[];
  workersOpen?: boolean;
  onToggleWorkers?: () => void;
  /** One of its live workers failed: the red "!" in front. */
  failed?: boolean;
}) {
  const lane = triageOf(f);
  // Once seen, the title goes quiet with its gray dot (decision 2).
  const asking = lane === "needsYou" && !f.need?.seen;
  const quiet = lane === "upNext" || lane === "drafts";
  const live = workers ?? [];
  const arrow = live.length > 0 && !!onToggleWorkers;
  const menu =
    actions.length > 0 ? <FeatureActionsMenu actions={actions} /> : undefined;
  const prefetch = usePrefetchProps();
  return (
    <div
      data-feature-row={f.id}
      data-needs-you={asking ? "" : undefined}
      className={cx(
        // Under its epic, not beside it: the title starts under the epic's name, smaller and quieter, its mark at the end (a-calmer-sidebar-again).
        "group/nav relative flex h-7 shrink-0 items-center gap-2 rounded-md pr-1 transition-colors duration-(--dur-1) ease-app",
        lone ? "pl-1" : "pl-8.5",
        active
          ? SIDEBAR_CARD + " rounded-md"
          : "hover:bg-fill",
      )}
      onContextMenu={menu ? openRowMenu : undefined}
    >
      <button
        type="button"
        title={featureTooltip(f, failed)}
        aria-label={f.title}
        aria-current={active ? "page" : undefined}
        onClick={() => onSelect(f.id)}
        {...prefetch(f.id)}
        className="absolute inset-0 cursor-pointer rounded-[inherit]"
      />
      {/* Its dot starts where the epic's name does; the title sits past it. Kept empty at rest so titles line up. */}
      <span className="pointer-events-none inline-flex w-2.5 shrink-0 items-center justify-center">
        {rowDot(f, failed)}
      </span>
      <span
        className={cx(
          "pointer-events-none min-w-0 flex-1 truncate text-sm",
          active || asking
            ? "text-text"
            : quiet
              ? "text-text-tertiary"
              : "text-text-secondary",
          active && "font-medium",
          // Room for "+" and "…" while they show, so they never sit on the title.
          (menu || onNewWorker) &&
            (onNewWorker && menu ? HOVER_ROOM_TWO : HOVER_ROOM_ONE),
        )}
      >
        {f.title}
      </span>
      {arrow ? (
        <Disclosure
          open={workersOpen}
          onToggle={onToggleWorkers}
          label={`${f.title}: ${live.length} worker${live.length === 1 ? "" : "s"}`}
        />
      ) : (
        <span aria-hidden className="w-1.5 shrink-0" />
      )}
      {(menu || onNewWorker) && (
        <RowActions beforeArrow={arrow}>
          {onNewWorker && (
            <IconButton
              size="sm"
              label="New worker"
              icon={<IconPlus />}
              onClick={onNewWorker}
            />
          )}
          {menu}
        </RowActions>
      )}
    </div>
  );
}

/**
 * A waiting worker's few quiet words at its row's end: "held" while a queued
 * worker's account hold keeps it from starting — the reason is too long for
 * one line, so it is the row's tooltip — or "waiting" while a drive review
 * waits for the project's one drive; "resumes 14:05" while the usage limit
 * holds its chat (its tooltip says the whole line). Lower case, as the fold
 * line's counts are.
 */
export function waitingWords(
  w: Pick<WorkerEntry, "status" | "heldBy" | "limitUntil">,
  now: number = Date.now(),
): string | undefined {
  if (w.status === "usage-limit") return usageLimitResumes(w.limitUntil, now);
  if (w.status !== "queued") return undefined;
  return w.heldBy ? "held" : "waiting";
}

/** One live worker under its feature, as one line: its mark in front (asks, failed, stalled, working), its label, and why a waiting one waits. */
function EpicWorkerRow({
  worker: w,
  active,
  onSelect,
  actions,
}: {
  worker: WorkerEntry;
  active: boolean;
  onSelect: (id: string) => void;
  actions: FeatureAction[];
}) {
  const prefetch = usePrefetchThreadProps();
  const asks = w.status === "needs-you";
  const failed = w.status === "failed";
  const menu =
    actions.length > 0 ? (
      <FeatureActionsMenu actions={actions} label="Worker actions" />
    ) : undefined;
  // A stalled worker is its lead's to act on, not the human's (a-worker-never-shows-working-with-nothing-running decision 6): amber, not lit.
  const stalled = w.status === "stalled";
  const waits = waitingWords(w);
  const mark = asks ? (
    <NeedMark kind="question" />
  ) : failed ? (
    <NeedMark kind="failed" />
  ) : stalled ? (
    <IconAlert size={14} className="text-warning" aria-label="Stalled" />
  ) : w.status === "working" ? (
    <WorkingMark />
  ) : w.status === "usage-limit" ? (
    <UsageLimitMark size={12} />
  ) : w.status === "queued" ? (
    <IconClock size={14} className="text-icon" aria-label="Waiting" />
  ) : null;
  return (
    <div
      className={cx(
        "group/nav relative flex h-7 shrink-0 items-center gap-2 rounded-md pr-2 pl-2 transition-colors duration-(--dur-1) ease-app",
        active ? SIDEBAR_CARD + " rounded-md" : "hover:bg-fill",
      )}
      onContextMenu={menu ? openRowMenu : undefined}
    >
      <button
        type="button"
        title={`${w.label} — ${WORKER_STATUS_WORDS[w.status]}${workerStatusWhy(w) ? ` · ${workerStatusWhy(w)}` : ""}${w.purpose ? ` · ${w.purpose}` : ""}${w.updatedAt > 0 ? ` · ${relTimeAgo(w.updatedAt)}` : ""}`}
        aria-label={w.label}
        aria-current={active ? "page" : undefined}
        onClick={() => onSelect(w.id)}
        {...prefetch(w.id)}
        className="absolute inset-0 cursor-pointer rounded-[inherit]"
      />
      <span className="pointer-events-none inline-flex size-4 shrink-0 items-center justify-center">
        {mark}
      </span>
      <span
        className={cx(
          "pointer-events-none min-w-0 flex-1 truncate text-sm",
          active || asks || failed
            ? "text-text"
            : stalled
              ? "text-warning-text"
              : w.status === "queued" || w.status === "usage-limit"
                ? "text-text-tertiary"
                : "text-text-secondary",
          active && "font-medium",
          menu && HOVER_ROOM_ONE,
        )}
      >
        {w.label}
      </span>
      {waits && (
        <span
          className={cx(
            "pointer-events-none max-w-[65%] shrink-0 truncate text-xs text-text-tertiary",
            menu && CONCEAL,
          )}
        >
          {waits}
        </span>
      )}
      {menu && <RowActions beforeArrow={false}>{menu}</RowActions>}
    </div>
  );
}

/** A feature and, opened, its live workers under it on a guide line. Finished workers are not drawn (decision 6); the arrow opens them (decision 9). */
export function EpicFeature({
  item,
  active,
  onSelect,
  actions,
  onNewWorker,
  workers,
  lone = false,
}: {
  item: EpicFeatureItem;
  /** Drawn as a lone feature's own row: see {@link EpicFeatureRow}. */
  lone?: boolean;
  active: boolean;
  onSelect: (id: string) => void;
  actions: FeatureAction[];
  onNewWorker?: (() => void) | undefined;
  workers?: FeatureWorkers | undefined;
}) {
  const f = item.feature;
  const [stored, toggle] = useStoredOpen(WORKERS_OPEN_KEY(f.id));
  const live = workers
    ? (({ needsYou, working }) => [...needsYou, ...working])(
        workerGroups(workers.entries),
      )
    : [];
  // A worker whose chat is in front keeps its feature's workers open.
  const open =
    live.length > 0 && (stored || live.some((w) => w.id === workers?.current));
  const row = (
    <EpicFeatureRow
      f={f}
      active={active}
      onSelect={onSelect}
      actions={actions}
      onNewWorker={onNewWorker}
      workers={live}
      workersOpen={open}
      onToggleWorkers={toggle}
      failed={hasFailedWorker(workers)}
      lone={lone}
    />
  );
  if (!open || !workers) return row;
  return (
    <div data-feature-group={f.id} className="flex flex-col">
      {row}
      <div
        role="group"
        aria-label={`${f.title} · workers`}
        className="relative flex animate-rise-in flex-col gap-px pb-0.5"
      >
        <span
          aria-hidden
          className={cx(
            "pointer-events-none absolute top-0.5 bottom-1.5 w-px bg-border",
            lone ? "left-[9.5px]" : "left-[37.5px]",
          )}
        />
        <div className={cx("flex flex-col gap-px", lone ? "ml-3" : "ml-10")}>
          {live.map((w) => (
            <EpicWorkerRow
              key={w.id}
              worker={w}
              active={w.id === workers.current}
              onSelect={workers.onOpen}
              actions={workers.actionsFor(w)}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// The fold
// ---------------------------------------------------------------------------

/** How the folded features read: "3 working · 1 waiting for the usage limit · 1 idle · 1 up next", the empty counts left out. */
function foldWords(items: readonly EpicFeatureItem[]): {
  working: number;
  limit: number;
  idle: number;
  upNext: number;
} {
  let working = 0;
  let limit = 0;
  let idle = 0;
  let upNext = 0;
  for (const { feature: f } of items) {
    const lane = triageOf(f);
    if (lane === "upNext") upNext++;
    else if (lane === "working") working++;
    else if (limitHeldUntil(f) !== null) limit++;
    else idle++;
  }
  return { working, limit, idle, upNext };
}

/** The fold's counts in words, the empty ones left out. */
function countWords({ working, limit, idle, upNext }: ReturnType<typeof foldWords>): string {
  return [
    working > 0 && `${working} working`,
    limit > 0 && `${limit} ${USAGE_LIMIT_WORDS.toLowerCase()}`,
    idle > 0 && `${idle} idle`,
    upNext > 0 && `${upNext} up next`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The fold as a row like the others: the spinner in front while any work and it is closed, the counts, and its arrow at the end. */
function FoldLine({
  items,
  open,
  onToggle,
  label,
  workersFor,
}: {
  items: readonly EpicFeatureItem[];
  open: boolean;
  onToggle: () => void;
  label: string;
  workersFor?: ((f: FeatureListItem) => FeatureWorkers | undefined) | undefined;
}) {
  const counts = foldWords(items);
  const { working, limit } = counts;
  // Something broke behind the fold (a failed worker, a stuck up-next): the red "!" in front while it is closed.
  const failed = items.some((x) => hasFailedWorker(workersFor?.(x.feature)));
  const stuck = items.some((x) => upNextProblem(x.feature));
  const words = countWords(counts);
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={`${label}: ${items.length} more feature${items.length === 1 ? "" : "s"}`}
      onClick={onToggle}
      className="flex h-7 w-full shrink-0 cursor-pointer items-center gap-2 rounded-md pr-1 pl-2 text-left text-xs text-text-tertiary transition-colors duration-(--dur-1) ease-app hover:bg-fill hover:text-text-secondary"
    >
      <span className="inline-flex size-4 shrink-0 items-center justify-center">
        {failed && !open ? (
          <NeedMark kind="failed" />
        ) : stuck && !open ? (
          <NeedMark kind="stuck" />
        ) : working > 0 && !open ? (
          <WorkingMark />
        ) : limit > 0 && !open ? (
          <UsageLimitMark />
        ) : null}
      </span>
      <span className="min-w-0 flex-1 truncate tabular-nums">{words}</span>
      <span className="inline-flex size-5 shrink-0 items-center justify-center">
        <IconChevronRight
          size={12}
          className={cx(
            "text-icon transition-transform duration-(--dur-2) ease-app",
            open && "rotate-90",
          )}
        />
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// The card's body
// ---------------------------------------------------------------------------

interface EpicFeatureListProps {
  /** Whose fold this is: the epic's chat id, or "other" for Other features. */
  foldId: string;
  label: string;
  items: readonly EpicFeatureItem[];
  currentFeature: string | null;
  onSelect: (id: string) => void;
  featureActions?: ((f: FeatureListItem) => FeatureAction[]) | undefined;
  workersFor?: ((f: FeatureListItem) => FeatureWorkers | undefined) | undefined;
  newWorkerFor?: ((f: FeatureListItem) => (() => void) | undefined) | undefined;
}

/** Every feature that doesn't need you folds, even a lone one: the human reads a bare row as one that wants a look. */
const FOLD_FROM = 1;

/**
 * An epic's features: those that need you on top, each its own line; then the
 * rest behind one fold line. The feature in front sits above the fold line
 * while it is closed, so the sidebar always shows where you are.
 */
export function EpicFeatureList({
  foldId,
  label,
  items,
  currentFeature,
  onSelect,
  featureActions,
  workersFor,
  newWorkerFor,
}: EpicFeatureListProps) {
  const [open, toggle] = useStoredOpen(EPIC_FOLD_KEY(foldId));
  const upfront = items.filter((x) => triageOf(x.feature) === "needsYou");
  const rest = items.filter((x) => !upfront.includes(x));
  const folds = rest.length >= FOLD_FROM;
  const pinned =
    folds && !open ? rest.filter((x) => x.feature.id === currentFeature) : [];
  // Closed, with only the feature in front behind it, the fold would hold nothing: leave its line out.
  const foldLine = folds && (open || rest.length > pinned.length);
  const row = (x: EpicFeatureItem) => (
    <EpicFeature
      key={x.feature.id}
      item={x}
      active={x.feature.id === currentFeature}
      onSelect={onSelect}
      actions={featureActions?.(x.feature) ?? []}
      onNewWorker={newWorkerFor?.(x.feature)}
      workers={workersFor?.(x.feature)}
    />
  );
  if (items.length === 0) return null;
  return (
    <div
      role="group"
      aria-label={label}
      className={cx("flex flex-col gap-px p-1", NEED_VARS)}
    >
      {upfront.length > 0 && (
        <div
          role="group"
          aria-label="Needs you"
          className="flex flex-col gap-0.5"
        >
          {upfront.map(row)}
        </div>
      )}
      {pinned.map(row)}
      {upfront.length + pinned.length > 0 && foldLine && (
        <span aria-hidden className="mx-2.5 my-1 h-px bg-border" />
      )}
      {folds
        ? foldLine && (
            <>
              <FoldLine
                items={open ? rest : rest.filter((x) => !pinned.includes(x))}
                open={open}
                onToggle={toggle}
                label={label}
                workersFor={workersFor}
              />
              {open && (
                <div className="flex animate-rise-in flex-col gap-px">
                  {rest.map(row)}
                </div>
              )}
            </>
          )
        : rest.map(row)}
    </div>
  );
}

// ---------------------------------------------------------------------------
// The epic's own work: a tray of what it holds (epics-hold-their-own-work)
// ---------------------------------------------------------------------------

/**
 * An epic card ends in one tray: a token for each kind of work it holds, each
 * a mark and a count, "◌ 2 working +1 · ◌ 2 parked · ⑂ 15 shipped". Pressing
 * "working" or "parked" opens that drawer above the tray (one at a time,
 * remembered per epic); "shipped" opens All features. Every row in a drawer
 * wears the same mark as its token, so the card reads as one vocabulary.
 */
export type EpicDrawer = "motion" | "parked";

const DRAWER_KEY = (epicId: string) => `runcastle.sidebar.epicDrawer:${epicId}`;

/** Which drawer an epic has open, kept on this browser; none by default. An old open fold reads as the motion drawer. */
export function useEpicDrawer(
  epicId: string,
): [EpicDrawer | null, (d: EpicDrawer) => void] {
  const [drawer, setDrawer] = useState<EpicDrawer | null>(() => {
    try {
      const v = localStorage.getItem(DRAWER_KEY(epicId));
      if (v === "motion" || v === "parked") return v;
      return localStorage.getItem(EPIC_FOLD_KEY(epicId)) === "1"
        ? "motion"
        : null;
    } catch {
      return null;
    }
  });
  const pick = (d: EpicDrawer) => {
    const next = drawer === d ? null : d;
    setDrawer(next);
    try {
      localStorage.removeItem(EPIC_FOLD_KEY(epicId));
      if (next) localStorage.setItem(DRAWER_KEY(epicId), next);
      else localStorage.removeItem(DRAWER_KEY(epicId));
    } catch {
      // localStorage unavailable (private mode): the drawer still holds in-session.
    }
  };
  return [drawer, pick];
}

/** How many parked drafts a drawer shows before "N more in All features" (decision 3). */
export const PARKED_CAP = 5;

/** Parked: a dashed ring, a feature not started. */
export function ParkedMark({ size = 14 }: { size?: number }) {
  return (
    <span
      aria-label="Parked"
      role="img"
      className="inline-flex size-4 shrink-0 items-center justify-center text-icon"
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        aria-hidden
      >
        <circle cx="8" cy="8" r="5.25" strokeWidth={1.75} strokeDasharray="0.01 2.75" />
      </svg>
    </span>
  );
}

/** Shipped: the merge mark, in the epic's colour, soft. */
export function ShippedMark() {
  return (
    <span
      aria-label="Shipped"
      role="img"
      className={cx(
        "inline-flex size-4 shrink-0 items-center justify-center",
        SOFT_EPIC,
      )}
    >
      <IconGitMerge size={13} />
    </span>
  );
}

/** Not on main: a branch, quiet grey — waiting on the human's merge, not on an agent. */
export function OffMainMark({ base = UNKNOWN_BASE }: { base?: string }) {
  return (
    <span
      aria-label={`Not on ${base}`}
      role="img"
      className="inline-flex size-4 shrink-0 items-center justify-center text-icon"
    >
      <IconBranch size={13} />
    </span>
  );
}

/** Where one feature in motion stands in the foot, the highest state first: each counts in exactly one. */
type MotionLane = "failed" | "stuck" | "working" | "limit" | "idle" | "upNext";

function motionLane(
  x: EpicFeatureItem,
  workersFor?: ((f: FeatureListItem) => FeatureWorkers | undefined) | undefined,
): MotionLane {
  if (hasFailedWorker(workersFor?.(x.feature))) return "failed";
  if (upNextProblem(x.feature)) return "stuck";
  const lane = triageOf(x.feature);
  if (lane === "working") return "working";
  if (limitHeldUntil(x.feature) !== null) return "limit";
  return lane === "upNext" ? "upNext" : "idle";
}

/** How many features in motion stand in each state. */
function motionCounts(
  items: readonly EpicFeatureItem[],
  workersFor?: ((f: FeatureListItem) => FeatureWorkers | undefined) | undefined,
): Record<MotionLane, number> {
  const counts: Record<MotionLane, number> = { failed: 0, stuck: 0, working: 0, limit: 0, idle: 0, upNext: 0 };
  for (const x of items) counts[motionLane(x, workersFor)]++;
  return counts;
}

/**
 * The work-in-motion token's marks, each beside its own count (so "⚠ 1 ◌ 1",
 * never "⚠ 2" for one broken of two): red when something broke, the spinner
 * for work, the still pause for a usage-limit hold, a quiet ring for the rest.
 */
function motionMarks(counts: Record<MotionLane, number>): TrayMark[] {
  const ring = (
    <span aria-hidden className="inline-flex size-4 shrink-0 items-center justify-center">
      <span className="size-2.5 rounded-full border-[1.5px] border-icon" />
    </span>
  );
  const marks: TrayMark[] = [
    { key: "failed", mark: <NeedMark kind="failed" />, count: counts.failed },
    { key: "stuck", mark: <NeedMark kind="stuck" />, count: counts.stuck },
    { key: "working", mark: <WorkingMark />, count: counts.working },
    {
      key: "limit",
      mark: (
        <span className="inline-flex size-4 shrink-0 items-center justify-center">
          <UsageLimitMark />
        </span>
      ),
      count: counts.limit,
    },
    { key: "rest", mark: ring, count: counts.idle + counts.upNext },
  ];
  return marks.filter((m) => m.count > 0);
}

/** What the work-in-motion token's hover says: "1 failed · 2 working · 1 idle", the empty counts left out. */
function motionWords(counts: Record<MotionLane, number>): string {
  return [
    counts.failed > 0 && `${counts.failed} failed`,
    counts.stuck > 0 && `${counts.stuck} can't start`,
    counts.working > 0 && `${counts.working} working`,
    counts.limit > 0 && `${counts.limit} ${USAGE_LIMIT_WORDS.toLowerCase()}`,
    counts.idle > 0 && `${counts.idle} idle`,
    counts.upNext > 0 && `${counts.upNext} up next`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** One mark in a tray token, beside its bare count. */
export interface TrayMark {
  key: string;
  mark: ReactNode;
  count: number;
}

/**
 * One token: marks, each with its bare count (a-calmer-sidebar-again); the
 * hover has the words. `open` while its drawer is.
 */
export function TrayToken({
  marks,
  open,
  onClick,
  label,
  end = false,
}: {
  /** Most tokens carry one; the work-in-motion token one per state. */
  marks: readonly TrayMark[];
  /** A drawer's token: pressed while open. Left out for a token that goes somewhere. */
  open?: boolean;
  onClick: () => void;
  label: string;
  /** Pushed to the tray's far end (shipped, which leaves the sidebar). */
  end?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={open}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cx(
        "relative inline-flex h-7 min-w-0 shrink-0 cursor-pointer items-center gap-1.5 rounded-md pr-1.5 pl-1 text-xs tabular-nums transition-colors duration-(--dur-1) ease-app",
        open
          ? "bg-fill text-text"
          : "text-text-tertiary hover:bg-fill hover:text-text-secondary",
        end && "ml-auto",
      )}
    >
      {marks.map((m) => (
        <span key={m.key} className="inline-flex items-center gap-1">
          {m.mark}
          <span>{m.count}</span>
        </span>
      ))}
    </button>
  );
}

/** An epic's parked drafts in their drawer: up to five, newest moved first, then "N more in All features". */
export function EpicParkedRows({
  label,
  parked,
  currentFeature,
  onSelect,
  featureActions,
  onMore,
}: {
  label: string;
  parked: readonly FeatureListItem[];
  currentFeature: string | null;
  onSelect: (id: string) => void;
  featureActions?: ((f: FeatureListItem) => FeatureAction[]) | undefined;
  /** "N more in All features": the page on Backlog, narrowed to this epic. */
  onMore?: (() => void) | undefined;
}) {
  const shown = parked.slice(0, PARKED_CAP);
  const more = parked.length - shown.length;
  return (
    <div
      role="group"
      aria-label={`${label} · parked`}
      className="flex animate-rise-in flex-col gap-px"
    >
      {shown.map((f) => (
        <EpicFeatureRow
          key={f.id}
          f={f}
          active={f.id === currentFeature}
          onSelect={onSelect}
          actions={featureActions?.(f) ?? []}
        />
      ))}
      {more > 0 && onMore && (
        <button
          type="button"
          onClick={onMore}
          className="flex h-7 w-full shrink-0 cursor-pointer items-center gap-2 rounded-md pr-1 pl-2 text-left text-xs text-text-tertiary transition-colors duration-(--dur-1) ease-app hover:bg-fill hover:text-text-secondary"
        >
          <span
            aria-hidden
            className="inline-flex size-4 shrink-0 items-center justify-center"
          >
            <IconArrowRight size={12} className="text-icon" />
          </span>
          {more} more in All features
        </button>
      )}
    </div>
  );
}

/**
 * A busy epic's body (decisions 3–4): what needs you on top, each its own
 * line; the open drawer's rows under them; then the tray. The feature in front
 * stays in view whichever drawer is shut.
 */
export function EpicCardBody({
  epicId,
  label,
  items,
  parked,
  shipped,
  currentFeature,
  onSelect,
  featureActions,
  workersFor,
  newWorkerFor,
  onShipped,
  onMoreParked,
  offMain = 0,
  base = UNKNOWN_BASE,
  onOffMain,
}: {
  epicId: string;
  label: string;
  items: readonly EpicFeatureItem[];
  parked: readonly FeatureListItem[];
  shipped: number;
  /** Its features on its branch and not yet on main (an-epic-has-its-own-branch): "3 not on main". */
  offMain?: number;
  /** The branch the epic's work goes to, by its real name. */
  base?: string;
  /** "3 not on main" pressed: the epic's page, where Merge to main is. */
  onOffMain?: (() => void) | undefined;
  currentFeature: string | null;
  onSelect: (id: string) => void;
  featureActions?: ((f: FeatureListItem) => FeatureAction[]) | undefined;
  workersFor?: ((f: FeatureListItem) => FeatureWorkers | undefined) | undefined;
  newWorkerFor?: ((f: FeatureListItem) => (() => void) | undefined) | undefined;
  onShipped?: (() => void) | undefined;
  onMoreParked?: (() => void) | undefined;
}) {
  const [stored, pick] = useEpicDrawer(epicId);
  const upfront = items.filter((x) => triageOf(x.feature) === "needsYou");
  const rest = items.filter((x) => !upfront.includes(x));
  // A drawer with nothing left in it reads as shut.
  const drawer =
    stored === "motion" && rest.length > 0
      ? "motion"
      : stored === "parked" && parked.length > 0
        ? "parked"
        : null;
  const pinnedMotion =
    drawer === "motion"
      ? []
      : rest.filter((x) => x.feature.id === currentFeature);
  const pinnedParked =
    drawer === "parked" ? [] : parked.filter((f) => f.id === currentFeature);
  const row = (x: EpicFeatureItem) => (
    <EpicFeature
      key={x.feature.id}
      item={x}
      active={x.feature.id === currentFeature}
      onSelect={onSelect}
      actions={featureActions?.(x.feature) ?? []}
      onNewWorker={newWorkerFor?.(x.feature)}
      workers={workersFor?.(x.feature)}
    />
  );
  const top = upfront.length + pinnedMotion.length + pinnedParked.length > 0;
  const tray =
    rest.length > 0 || parked.length > 0 || shipped > 0 || offMain > 0;
  if (!top && !drawer && !tray) return null;
  const motion = motionCounts(rest, workersFor);
  return (
    <div
      role="group"
      aria-label={label}
      className={cx("@container/epic flex flex-col", NEED_VARS)}
    >
      {(top || drawer) && (
        <div className="flex flex-col gap-px p-1">
          {upfront.length > 0 && (
            <div
              role="group"
              aria-label="Needs you"
              className="flex flex-col gap-0.5"
            >
              {upfront.map(row)}
            </div>
          )}
          {pinnedMotion.map(row)}
          {pinnedParked.map((f) => (
            <EpicFeatureRow
              key={f.id}
              f={f}
              active
              onSelect={onSelect}
              actions={featureActions?.(f) ?? []}
            />
          ))}
          {top && drawer && (
            <span aria-hidden className="mx-2.5 my-1 h-px bg-border" />
          )}
          {drawer === "motion" && (
            <div className="flex animate-rise-in flex-col gap-px">
              {rest.map(row)}
            </div>
          )}
          {drawer === "parked" && (
            <EpicParkedRows
              label={label}
              parked={parked}
              currentFeature={currentFeature}
              onSelect={onSelect}
              featureActions={featureActions}
              onMore={onMoreParked}
            />
          )}
        </div>
      )}
      {tray && (
        <div
          role="toolbar"
          aria-label={`${label} · work`}
          // No line over it: the small grey marks already read as the card's foot (a-calmer-sidebar-again).
          className={cx("flex items-center gap-0.5 px-1 pb-1", !(top || drawer) && "pt-1")}
        >
          {rest.length > 0 && (
            <TrayToken
              marks={motionMarks(motion)}
              open={drawer === "motion"}
              onClick={() => pick("motion")}
              label={`${label}: ${motionWords(motion)}`}
            />
          )}
          {parked.length > 0 && (
            <TrayToken
              marks={[{ key: "parked", mark: <ParkedMark />, count: parked.length }]}
              open={drawer === "parked"}
              onClick={() => pick("parked")}
              label={`${label}: ${parked.length} parked`}
            />
          )}
          {/* Both leave the card: off main opens the epic's page, shipped the list. They share the far end. */}
          {offMain > 0 && (
            <TrayToken
              marks={[{ key: "offMain", mark: <OffMainMark base={base} />, count: offMain }]}
              onClick={() => onOffMain?.()}
              label={`${label}: ${offMain} not on ${base}, open the epic to merge`}
              end
            />
          )}
          {shipped > 0 && (
            <TrayToken
              marks={[{ key: "shipped", mark: <ShippedMark />, count: shipped }]}
              onClick={() => onShipped?.()}
              label={`${label}: ${shipped} shipped, open the list`}
              end={offMain === 0}
            />
          )}
        </div>
      )}
    </div>
  );
}
