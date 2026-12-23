import type { ReactNode } from "react";
import { cx, DoneDot, StatusDot, UsageLimitMark } from "../ui";
import type { FeatureListItem } from "../lib/api";
import type { ThreadEntry } from "../lib/chat-thread";
import { IconArrowRight, IconList } from "../icons";
import { usageLimitWords } from "@runcastle/core";
import {
  EpicIcon,
  epicStyle,
  type EpicColor,
  type EpicIconId,
} from "../lib/epic-look";
import { orderEpicList, orderLone, type Epic } from "../lib/feature-ui/epics";
import { standingNeed } from "../lib/feature-ui/sidebar";
import { usePrefetchThreadProps } from "../lib/prefetch-feature";
import { featureEpic } from "../lib/sidebar-threads";
import type { Crumb } from "../ui/page";
import { FeatureActionsMenu, type FeatureAction } from "./FeatureActionsMenu";
import { SidebarAskNew } from "./SidebarAskNew";
import { baseWords } from "../lib/base-branch";
import {
  openRowMenu,
  SIDEBAR_CARD,
  type FeatureWorkers,
} from "./SidebarParts";
import {
  EpicCardBody,
  EpicFeature,
  LONE_NEED_VARS,
  NeedDot,
  needCount,
  needsAllDone,
} from "./SidebarEpicFeatures";

/**
 * The sidebar's list of epics (docs/features/orchestrator-chats-become-epics,
 * decisions 4–11): each orchestrator chat is an epic, a card whose head is the
 * chat's door, and the features it cut that are in motion or up next sit
 * inside the card on hairlines. Epics with something yellow come first; features with no epic
 * follow in their own section, "Quick features" (new-work-finds-its-own-home decision 7). Markup over resolved values: the caller
 * fetches, groups by origin chat, and says who runs each feature.
 */

/** A row's hover controls show on hover or keyboard focus; the marks under them hide on the same. */
const REVEAL =
  "opacity-0 group-hover/nav:opacity-100 group-has-[:focus-visible]/nav:opacity-100";
const CONCEAL =
  "group-hover/nav:opacity-0 group-has-[:focus-visible]/nav:opacity-0";

/**
 * An epic's mark: its icon in a small tile of its colour (epics-that-look-alive
 * decisions 1–2). `quiet` is the neutral tile of a feature with no epic (All features).
 */
export function EpicGlyph({
  quiet = false,
  small = false,
  color,
  icon,
}: {
  quiet?: boolean;
  small?: boolean;
  color?: EpicColor | null | undefined;
  icon?: EpicIconId | null | undefined;
}) {
  return (
    <span
      aria-hidden
      style={quiet ? undefined : epicStyle(color)}
      className={cx(
        "inline-flex shrink-0 items-center justify-center",
        // The icon alone, in the epic's colour: no tile behind it (a-calmer-sidebar-again).
        small ? "size-4" : "size-5",
        quiet ? "text-icon" : "text-(--epic-text)",
      )}
    >
      {quiet ? (
        <IconList size={small ? 13 : 15} />
      ) : (
        <EpicIcon icon={icon} size={small ? 14 : 16} />
      )}
    </span>
  );
}

/**
 * A feature page's first crumb (decision 15): its epic, the chat it came from
 * (`chatId`), as the epic's glyph and name; clicking opens that chat. It stays
 * after the feature ships. Null when the feature has no epic the list holds.
 */
export function epicCrumb(
  feature: { chatId?: string | null | undefined },
  threads: readonly ThreadEntry[],
  onOpen: (chatId: string) => void,
): Crumb | null {
  const epic = featureEpic(feature, threads);
  if (!epic) return null;
  return {
    label: (
      <span
        className="block max-w-44 min-w-0 truncate"
        title={`Epic: ${epic.title}`}
      >
        {epic.title}
      </span>
    ),
    icon: <EpicGlyph small color={epic.color} icon={epic.icon} />,
    onClick: () => onOpen(epic.id),
    // It gives way with the owner and the title, down to a few letters.
    shrink: true,
    ...(epic.title.length > 6 ? { floor: "min-w-24" } : {}),
  };
}

/**
 * What an epic's row says under its name: Needs you · <the agent's line>,
 * Working, Waiting for the usage limit · resumes 14:05, or nothing.
 */
function epicWords(chat: ThreadEntry): string | null {
  const need = standingNeed(chat.need);
  if (need) return `Needs you · ${need.why}`;
  if (chat.state === "working") return "Working";
  if (epicHeld(chat)) return usageLimitWords(chat.limitUntil);
  return null;
}

/** The usage limit holds the epic's chat, and nothing outranks it: it neither asks nor works. */
function epicHeld(chat: ThreadEntry): boolean {
  return chat.limitUntil !== undefined && !standingNeed(chat.need) && chat.state !== "working";
}

/**
 * One epic's row: its tile and name, and under them what its chat is doing.
 * Asking, the amber dot sits at the name's end, the one dot for that question
 * (decision 2); working, the word shimmers; at rest it is one line. Clicking
 * opens the chat; "…" on hover or right-click.
 */
export function SidebarEpicRow({
  chat,
  active,
  onOpen,
  actions = [],
}: {
  chat: ThreadEntry;
  active: boolean;
  onOpen: (chatId: string) => void;
  actions?: FeatureAction[];
}) {
  const prefetch = usePrefetchThreadProps();
  const words = epicWords(chat);
  const asking = !!standingNeed(chat.need);
  // Offered to complete and asks nothing: the green done mark (a-green-dot-when-work-is-done decision 6).
  const offersClose = !asking && !!chat.closeOfferedAt;
  return (
    <div
      data-epic={chat.id}
      className={cx(
        "group/nav relative shrink-0 rounded-lg transition-colors duration-(--dur-1) ease-app",
        active ? SIDEBAR_CARD : "hover:bg-fill",
      )}
      onContextMenu={actions.length > 0 ? openRowMenu : undefined}
    >
      <button
        type="button"
        title={words ? `${chat.title} — ${words}` : chat.title}
        aria-current={active ? "page" : undefined}
        onClick={() => onOpen(chat.id)}
        {...prefetch(chat.id)}
        className="flex w-full cursor-pointer items-start gap-2 rounded-[inherit] py-1.5 pr-2.5 pl-2.5 text-left"
      >
        <EpicGlyph color={chat.color} icon={chat.icon} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex h-5 min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-md font-medium text-text">
              {chat.title}
            </span>
            {asking && (
              <span
                className={cx(
                  "transition-opacity duration-(--dur-1)",
                  actions.length > 0 && CONCEAL,
                )}
              >
                <StatusDot tone="warning" />
              </span>
            )}
            {offersClose && (
              <span
                className={cx(
                  "inline-flex transition-opacity duration-(--dur-1)",
                  actions.length > 0 && CONCEAL,
                )}
              >
                <DoneDot label="Ready to complete" seen={!!chat.closeOfferSeen} />
              </span>
            )}
          </span>
          {words && (
            <span
              className={cx(
                "truncate text-xs",
                asking
                  ? "text-text-secondary"
                  : chat.state === "working"
                    ? "text-shimmer text-text-tertiary"
                    : "text-text-tertiary",
              )}
            >
              {words}
            </span>
          )}
        </span>
      </button>
      {actions.length > 0 && (
        <span
          data-row-actions=""
          className={cx(
            "absolute top-1 right-1 flex items-center transition-opacity duration-(--dur-1)",
            REVEAL,
          )}
        >
          <FeatureActionsMenu actions={actions} label="Epic actions" />
        </span>
      )}
    </div>
  );
}

/**
 * The wash an epic's head sits on, in its colour (`--epic`): a faint tint at the
 * icon, gone by the card's far edge.
 */
const EPIC_WASH =
  "bg-[linear-gradient(100deg,color-mix(in_oklab,var(--epic)_14%,var(--color-canvas)),color-mix(in_oklab,var(--epic)_4%,var(--color-canvas))_75%)]";

/** The same wash, brighter, while the epic's chat is the one in front. */
const EPIC_WASH_OPEN =
  "bg-[linear-gradient(100deg,color-mix(in_oklab,var(--epic)_26%,var(--color-canvas)),color-mix(in_oklab,var(--epic)_9%,var(--color-canvas))_75%)]";

/** The fine grid behind an epic's head, fading out leftward under its name. */
const EPIC_GRID =
  "pointer-events-none absolute inset-y-0 right-0 -z-10 w-1/2 [background-image:linear-gradient(to_right,color-mix(in_oklab,var(--epic)_13%,transparent)_1px,transparent_1px),linear-gradient(to_bottom,color-mix(in_oklab,var(--epic)_13%,transparent)_1px,transparent_1px)] [background-size:10px_10px] [mask-image:linear-gradient(to_left,black,transparent)]";

/** An epic's icon in its card's head: alone, in its colour, brighter while its chat is in front. */
function EpicTile({
  open = false,
  icon,
}: {
  open?: boolean;
  icon?: EpicIconId | null | undefined;
}) {
  return (
    <span
      aria-hidden
      className={cx(
        "inline-flex size-5 shrink-0 items-center justify-center text-(--epic-text) transition-opacity duration-(--dur-2) ease-app",
        !open && "opacity-85",
      )}
    >
      <EpicIcon icon={icon} size={16} />
    </span>
  );
}

/**
 * One epic as a card (decisions 4–11): its head is the chat's door, on the
 * Orchestrator card's accent wash and grid, with the hub tile, the name, and
 * under it what the chat is doing or how many features it holds; its features
 * sit below on hairlines. The edge is one quiet hairline in every state: its
 * chat in front, the head's wash and its tile brighten; working, the
 * hub's nodes breathe and a slow sheen crosses the head; asking, the amber dot
 * sits at the name's end.
 */
export function SidebarEpicCard({
  chat,
  active,
  onOpen,
  actions = [],
  color,
  icon,
  waiting = 0,
  waitingDone = false,
  children,
}: {
  chat: ThreadEntry;
  /** How many of its features need you: the count in its head, when shown. */
  waiting?: number;
  /** Every one {@link waiting} counts is ready to test: the count turns green (a-green-dot-when-work-is-done decision 4). */
  waitingDone?: boolean;
  /** Its colour (decision 2): the head's wash, grid and tile. */
  color?: EpicColor | null | undefined;
  /** Its icon (decision 1); the default chat bubble while unset. */
  icon?: EpicIconId | null | undefined;
  active: boolean;
  onOpen: (chatId: string) => void;
  actions?: FeatureAction[];
  /** Its features: an {@link EpicFeatureList}. */
  children?: ReactNode;
}) {
  const prefetch = usePrefetchThreadProps();
  const doing = epicWords(chat);
  const need = standingNeed(chat.need);
  const working = chat.state === "working";
  const showCount = waiting > 0;
  // Its agent offered to complete it and nothing of its own asks you: done, come and look (decision 6).
  const offersClose = !need && !!chat.closeOfferedAt;
  // A question anywhere in the epic keeps the count in the epic's colour (decision 4).
  const countDone = waitingDone && !need;
  return (
    <div
      style={epicStyle(color)}
      // One hairline in every state: the head says which epic is open and which works.
      className="card relative isolate shrink-0 overflow-hidden rounded-lg"
    >
      <div
        data-epic={chat.id}
        className={cx(
          "group/nav relative isolate overflow-hidden transition-[background] duration-(--dur-2) ease-app",
          working ? "hub-working" : "orchestrator-beat",
          active ? EPIC_WASH_OPEN : EPIC_WASH,
        )}
        onContextMenu={actions.length > 0 ? openRowMenu : undefined}
      >
        <span aria-hidden className={EPIC_GRID} />
        <span
          aria-hidden
          data-sheen
          className="pointer-events-none absolute inset-y-0 left-0 -z-10 w-1/2 [transform:translateX(-110%)] bg-[linear-gradient(100deg,transparent,color-mix(in_oklab,var(--epic)_16%,transparent),transparent)]"
        />
        <button
          type="button"
          title={doing ? `${chat.title} — ${doing}` : chat.title}
          aria-current={active ? "page" : undefined}
          onClick={() => onOpen(chat.id)}
          {...prefetch(chat.id)}
          className="flex h-9 w-full cursor-pointer items-center gap-2 pr-2.5 pl-2.5 text-left"
        >
          <EpicTile open={active} icon={icon} />
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-md font-semibold tracking-tight text-text">
              {chat.title}
            </span>
            {need && (
              // The same dot a feature row wears (dots-go-when-you-ve-seen-them decision 3), in place of the chat icon.
              <span
                className={cx(
                  "inline-flex size-4 items-center justify-center transition-opacity duration-(--dur-1) [--need:var(--epic,var(--color-text-secondary))]",
                  actions.length > 0 && CONCEAL,
                )}
              >
                <NeedDot label="Asks you" seen={!!need.seen} />
              </span>
            )}
            {offersClose && (
              <span
                className={cx(
                  "inline-flex size-4 items-center justify-center transition-opacity duration-(--dur-1)",
                  actions.length > 0 && CONCEAL,
                )}
              >
                <DoneDot label="Ready to complete" seen={!!chat.closeOfferSeen} />
              </span>
            )}
            {epicHeld(chat) && (
              <span
                className={cx(
                  "inline-flex transition-opacity duration-(--dur-1)",
                  actions.length > 0 && CONCEAL,
                )}
              >
                <UsageLimitMark />
              </span>
            )}
            {showCount && (
              <span
                aria-label={countDone ? `${waiting} ready to test` : `${waiting} need${waiting === 1 ? "s" : ""} you`}
                className={cx(
                  "inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-xs font-semibold text-canvas tabular-nums transition-opacity duration-(--dur-1)",
                  countDone ? "gap-1 bg-success pr-1.5 pl-1.5" : "bg-(--epic)",
                  actions.length > 0 && CONCEAL,
                )}
              >
                {countDone && (
                  // A check before the number, so a done count differs from a question count by shape too (decision 4).
                  <svg viewBox="0 0 10 10" className="size-2.5 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M2.4 5.3 4.2 7.1 7.6 3.3" />
                  </svg>
                )}
                {waiting}
              </span>
            )}
          </span>
        </button>
        {actions.length > 0 && (
          <span
            data-row-actions=""
            className={cx(
              "absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center transition-opacity duration-(--dur-1)",
              REVEAL,
            )}
          >
            <FeatureActionsMenu actions={actions} label="Epic actions" />
          </span>
        )}
      </div>
      {children && (
        <div className="border-t border-border">{children}</div>
      )}
    </div>
  );
}

const NO_GLOW: ReadonlySet<string> = new Set();

/** A ring that comes and goes twice around a card or a row that just received routed work. */
const GLOW =
  "outline-[1.5px] outline-offset-1 outline-solid [outline-color:transparent] animate-glow-twice";

/**
 * A section's quiet name over its list: "Epics", "Quick features". With
 * `onOpen` it is the door to the page that lists them all, an arrow after the
 * name saying so (a-calmer-sidebar-again): no "All N epics" or "All features" row.
 */
function SectionLabel({
  children,
  onOpen,
  current = false,
  title,
}: {
  children: ReactNode;
  onOpen?: (() => void) | undefined;
  current?: boolean;
  title?: string;
}) {
  const words = "m-0 flex h-6 items-center px-2.5 text-xs font-medium";
  if (!onOpen)
    return <h2 className={cx(words, "text-text-tertiary")}>{children}</h2>;
  return (
    <h2 className="m-0 flex">
      <button
        type="button"
        title={title}
        aria-current={current ? "page" : undefined}
        onClick={onOpen}
        className={cx(
          words,
          "group/section cursor-pointer gap-1 rounded-md transition-colors duration-(--dur-1) ease-app hover:text-text",
          current ? "text-text" : "text-text-tertiary",
        )}
      >
        {children}
        <IconArrowRight
          size={12}
          className="transition-transform duration-(--dur-1) ease-app group-hover/section:translate-x-0.5"
        />
      </button>
    </h2>
  );
}

export interface SidebarEpicsProps {
  /** The epics listed (decision 16 says which); their features, by origin chat, with who runs each. */
  epics: readonly Epic[];
  /** Lone features: in motion with no epic, each its own row (new-work-finds-its-own-home decision 2). */
  lone?: readonly FeatureListItem[];
  /** New chats still routing, newest first (new-work-finds-its-own-home decision 15): not epics; the newest takes the Ask box's face. */
  routing?: readonly ThreadEntry[];
  /** Every epic the project has, listed or not: "All N epics". */
  total: number;
  /** The chat in front, or null. */
  currentChat: string | null;
  /** The feature in front, or null. */
  currentFeature: string | null;
  onOpenEpic: (chatId: string) => void;
  onSelectFeature: (featureId: string) => void;
  /** Where every epic lives (today's Conversations page). */
  onAllEpics: () => void;
  /** The All features page, on Shipped: the "Quick features" heading is its door, and shows even with no quick feature. */
  onAllFeatures?: () => void;
  /** The All features page is in front, on a shelf with no row of its own (the Backlog has one). */
  allFeaturesCurrent?: boolean;
  epicActions?: (chat: ThreadEntry) => FeatureAction[];
  featureActions?: (f: FeatureListItem) => FeatureAction[];
  /** A feature's way down to its workers, when it has some. */
  workersFor?: (f: FeatureListItem) => FeatureWorkers | undefined;
  /** "+" on a feature row's hover: New worker, on a feature in progress; undefined for the rest. */
  newWorkerFor?: (f: FeatureListItem) => (() => void) | undefined;
  /** What the list calls a chat: "epic" (decision 14), or "chat". */
  noun?: "epic" | "chat";
  /**
   * Start new work: "New", the Ask box on top (new-work-finds-its-own-home
   * decision 9), opens the New screen with what was typed or pasted in it. No box without it.
   */
  onNewEpic?: (seed?: string, images?: File[]) => void;
  /** Words left unsent on the New screen: the Ask box holds them while you are elsewhere. */
  newDraft?: string;
  /** Design pages only: draw the "New" slot another way while its look is chosen. */
  renderNew?: (open: boolean, onClick: () => void) => ReactNode;
  /** The New screen is in front: the Ask box steps out of the list. */
  newEpicOpen?: boolean;
  /** An epic's "3 shipped": All features on Shipped, narrowed to it (epics-hold-their-own-work decision 5). */
  onShipped?: (chatId: string) => void;
  /** An epic's "N more in All features": the page on Backlog, narrowed to it (decision 3). */
  onMoreParked?: (chatId: string) => void;
  /**
   * The places routed work just went to (new-work-finds-its-own-home decision
   * 13), by epic chat id or quick feature id: each glows twice.
   */
  glowing?: ReadonlySet<string>;
  /** Now; the clock when left out. */
  now?: number;
}

/**
 * The list of epics, ending in "All N epics": "New", the Ask box, on top, then
 * a card for each epic, busy or idle (new-work-finds-its-own-home decision 7),
 * then "Quick features", the features with no epic. The epics take an "Epics"
 * heading only while Quick features shows: alone, the cards say what they are. No fold and no lanes: the nesting says what belongs
 * to what, and the yellow-first order keeps the next step on top (decision 8).
 */
export function SidebarEpics({
  epics,
  lone = [],
  routing = [],
  total,
  currentChat,
  currentFeature,
  onOpenEpic,
  onSelectFeature,
  onAllEpics,
  onAllFeatures,
  allFeaturesCurrent = false,
  epicActions,
  featureActions,
  workersFor,
  newWorkerFor,
  noun = "epic",
  onNewEpic,
  newEpicOpen = false,
  newDraft = "",
  glowing = NO_GLOW,
  renderNew,
  onShipped,
  onMoreParked,
}: SidebarEpicsProps) {
  const groups = orderEpicList(epics);
  const loneRows = orderLone(lone);
  const many = noun === "epic" ? "Epics" : "Chats";
  // A busy card's body: what needs you, the open drawer, then the tray (decisions 3–4).
  const cardBody = (epic: Epic) =>
    epic.features.length === 0 &&
    !epic.parked?.length &&
    !epic.shipped &&
    !epic.offMain ? undefined : (
      <EpicCardBody
        epicId={epic.chat.id}
        label={epic.chat.title}
        items={epic.features}
        parked={epic.parked ?? []}
        shipped={epic.shipped ?? 0}
        currentFeature={currentFeature}
        onSelect={onSelectFeature}
        featureActions={featureActions}
        workersFor={workersFor}
        newWorkerFor={newWorkerFor}
        onShipped={onShipped && (() => onShipped(epic.chat.id))}
        onMoreParked={onMoreParked && (() => onMoreParked(epic.chat.id))}
        offMain={epic.offMain ?? 0}
        base={baseWords(epic.base)}
        onOffMain={() => onOpenEpic(epic.chat.id)}
      />
    );
  return (
    <div className="flex flex-col gap-2.5">
      {onNewEpic &&
        (renderNew?.(newEpicOpen, onNewEpic) ?? (
          <SidebarAskNew
            epics={epics}
            open={newEpicOpen}
            draft={newDraft}
            routing={routing}
            onOpen={onNewEpic}
            onOpenRouting={onOpenEpic}
          />
        ))}
      <div className="flex flex-col gap-5">
        <section aria-label={many} className="flex flex-col gap-1.5">
          {(total > 0 || loneRows.length > 0) && (
            <SectionLabel
              onOpen={total > 0 ? onAllEpics : undefined}
              title={`All ${total} ${many.toLowerCase()}`}
            >
              {many}
            </SectionLabel>
          )}
          <div className="flex flex-col gap-2.5">
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
              {groups.map((g, i) => (
                <li
                  key={g.epic.chat.id}
                  className="flex animate-rise-in flex-col"
                  style={{ animationDelay: `${Math.min(i, 6) * 40}ms` }}
                >
                  <div
                    className={cx(
                      "flex flex-col rounded-lg",
                      glowing.has(g.epic.chat.id) && GLOW,
                    )}
                  >
                    <SidebarEpicCard
                      chat={g.epic.chat}
                      active={g.epic.chat.id === currentChat}
                      onOpen={onOpenEpic}
                      actions={epicActions?.(g.epic.chat) ?? []}
                      color={g.epic.color}
                      icon={g.epic.icon}
                      waiting={needCount(g.epic.features)}
                      waitingDone={needsAllDone(g.epic.features)}
                    >
                      {cardBody(g.epic)}
                    </SidebarEpicCard>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>
        {(loneRows.length > 0 || onAllFeatures) && (
          <section
            aria-label="Quick features"
            className={cx("flex flex-col gap-1.5", LONE_NEED_VARS)}
          >
            <SectionLabel
              onOpen={onAllFeatures}
              current={allFeaturesCurrent}
              title="All features"
            >
              Quick features
            </SectionLabel>
            <div className="flex flex-col gap-px px-1">
              {loneRows.map((f) => (
                <div
                  key={f.id}
                  className={cx(
                    "flex flex-col rounded-md",
                    glowing.has(f.id) && GLOW,
                  )}
                >
                  <EpicFeature
                    lone
                    item={{ feature: f }}
                    active={f.id === currentFeature}
                    onSelect={onSelectFeature}
                    actions={featureActions?.(f) ?? []}
                    onNewWorker={newWorkerFor?.(f)}
                    workers={workersFor?.(f)}
                  />
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
