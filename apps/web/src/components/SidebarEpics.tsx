import type { ReactNode } from "react";
import { cx, StatusDot } from "../ui";
import type { FeatureListItem } from "../lib/api";
import type { ThreadEntry } from "../lib/chat-thread";
import { IconArrowRight, IconList, IconPlus } from "../icons";
import {
  EpicIcon,
  epicStyle,
  type EpicColor,
  type EpicIconId,
} from "../lib/epic-look";
import { epicIsIdle, orderEpicList, type Epic } from "../lib/feature-ui/epics";
import { relTime } from "../lib/format";
import { featureEpic } from "../lib/sidebar-threads";
import type { Crumb } from "../ui/page";
import { FeatureActionsMenu, type FeatureAction } from "./FeatureActionsMenu";
import {
  openRowMenu,
  SIDEBAR_CARD,
  ThreadListMore,
  type FeatureWorkers,
} from "./SidebarParts";
import {
  EpicCardBody,
  EpicFeatureList,
  EpicParkedRows,
  NeedMark,
  ParkedMark,
  ShippedMark,
  TrayToken,
  needCount,
  useEpicDrawer,
  type EpicFeatureItem,
} from "./SidebarEpicFeatures";

/**
 * The sidebar's list of epics (docs/features/orchestrator-chats-become-epics,
 * decisions 4–11): each orchestrator chat is an epic, a card whose head is the
 * chat's door, and the features it cut that are in motion or up next sit
 * inside the card on hairlines. Epics with something yellow come first; features with no epic
 * close the list as "Other features". Markup over resolved values: the caller
 * fetches, groups by origin chat, and says who runs each feature.
 */

/** A row's hover controls show on hover or keyboard focus; the marks under them hide on the same. */
const REVEAL =
  "opacity-0 group-hover/nav:opacity-100 group-has-[:focus-visible]/nav:opacity-100";
const CONCEAL =
  "group-hover/nav:opacity-0 group-has-[:focus-visible]/nav:opacity-0";

/**
 * An epic's mark: its icon in a small tile of its colour (epics-that-look-alive
 * decisions 1–2). `quiet` is the neutral tile of "Other features", which is not a chat.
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
        // `small`: the 16px tile a header crumb wears, beside 14px glyphs.
        small ? "size-4 rounded-sm" : "size-5 rounded-md",
        quiet
          ? "bg-fill-well text-icon"
          : "bg-[color-mix(in_oklab,var(--epic)_16%,transparent)] text-(--epic-text) ring-1 ring-[color-mix(in_oklab,var(--epic)_30%,transparent)] ring-inset",
      )}
    >
      {quiet ? (
        <IconList size={small ? 10 : 12} />
      ) : (
        <EpicIcon icon={icon} size={small ? 11 : 13} />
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

/** What an epic's row says under its name: Needs you · <the agent's line>, Working, or nothing. */
function epicWords(chat: ThreadEntry): string | null {
  if (chat.need) return `Needs you · ${chat.need.why}`;
  if (chat.state === "working") return "Working";
  return null;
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
  const words = epicWords(chat);
  const asking = !!chat.need;
  return (
    <div
      data-epic={chat.id}
      className={cx(
        "group/nav relative shrink-0 rounded-lg transition-colors duration-(--dur-1) ease-app",
        active ? SIDEBAR_CARD : "hover:bg-surface-hover",
      )}
      onContextMenu={actions.length > 0 ? openRowMenu : undefined}
    >
      <button
        type="button"
        title={words ? `${chat.title} — ${words}` : chat.title}
        aria-current={active ? "page" : undefined}
        onClick={() => onOpen(chat.id)}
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
          </span>
          {words && (
            <span
              className={cx(
                "truncate text-xs",
                asking
                  ? "text-text-secondary"
                  : "text-shimmer text-text-tertiary",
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

/** The wash an epic's head sits on, in its colour (`--epic`): brighter at the tile, fading right. */
const EPIC_WASH =
  "bg-[linear-gradient(100deg,color-mix(in_oklab,var(--epic)_14%,var(--color-canvas)),color-mix(in_oklab,var(--epic)_4%,var(--color-canvas))_75%)]";

/** The same wash, brighter, while the epic's chat is the one in front. */
const EPIC_WASH_OPEN =
  "bg-[linear-gradient(100deg,color-mix(in_oklab,var(--epic)_26%,var(--color-canvas)),color-mix(in_oklab,var(--epic)_9%,var(--color-canvas))_75%)]";

/** The fine grid behind an epic's head, fading out leftward under its name. */
const EPIC_GRID =
  "pointer-events-none absolute inset-y-0 right-0 -z-10 w-1/2 [background-image:linear-gradient(to_right,color-mix(in_oklab,var(--epic)_13%,transparent)_1px,transparent_1px),linear-gradient(to_bottom,color-mix(in_oklab,var(--epic)_13%,transparent)_1px,transparent_1px)] [background-size:10px_10px] [mask-image:linear-gradient(to_left,black,transparent)]";

/** An epic's tile in its card's head: its icon, a size up from the list glyph, in its colour. */
function EpicTile({
  quiet = false,
  open = false,
  icon,
}: {
  quiet?: boolean;
  open?: boolean;
  icon?: EpicIconId | null | undefined;
}) {
  return (
    <span
      aria-hidden
      className={cx(
        "inline-flex size-7 shrink-0 items-center justify-center rounded-md ring-1 ring-inset",
        quiet
          ? "bg-fill-well text-icon ring-border-subtle"
          : cx(
              "text-(--epic-text) shadow-[inset_0_1px_0_color-mix(in_oklab,var(--color-text)_12%,transparent)] transition-colors duration-(--dur-2) ease-app",
              open
                ? "bg-[color-mix(in_oklab,var(--epic)_28%,transparent)] ring-[color-mix(in_oklab,var(--epic)_60%,transparent)]"
                : "bg-[color-mix(in_oklab,var(--epic)_18%,transparent)] ring-[color-mix(in_oklab,var(--epic)_35%,transparent)]",
            ),
      )}
    >
      {quiet ? <IconList size={14} /> : <EpicIcon icon={icon} size={15} />}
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
  children,
}: {
  chat: ThreadEntry;
  /** How many of its features need you: the count in its head, when shown. */
  waiting?: number;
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
  const doing = epicWords(chat);
  const asking = !!chat.need;
  const working = chat.state === "working";
  const showCount = waiting > 0;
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
          className="flex w-full cursor-pointer items-center gap-2.5 py-1.5 pr-2.5 pl-1.5 text-left"
        >
          <EpicTile open={active} icon={icon} />
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-md font-semibold tracking-tight text-text">
              {chat.title}
            </span>
            {asking && (
              <span
                className={cx(
                  "inline-flex transition-opacity duration-(--dur-1)",
                  actions.length > 0 && CONCEAL,
                )}
              >
                <NeedMark kind="question" soft />
              </span>
            )}
            {showCount && (
              <span
                aria-label={`${waiting} need${waiting === 1 ? "s" : ""} you`}
                className={cx(
                  "inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-(--epic) px-1 text-xs font-semibold text-canvas tabular-nums transition-opacity duration-(--dur-1)",
                  actions.length > 0 && CONCEAL,
                )}
              >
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
        <div className="border-t border-border-subtle">{children}</div>
      )}
    </div>
  );
}

/** In a narrow slim row "…" shows over the epic's icon, so the icon steps aside on the same hover or focus. */
const SLIM_NARROW_CONCEAL =
  "@max-[300px]/slim:group-hover/nav:opacity-0 @max-[300px]/slim:group-has-[:focus-visible]/nav:opacity-0";

/** Wide, "…" shows over the time instead. */
const SLIM_WIDE_CONCEAL =
  "@min-[300px]/slim:group-hover/nav:opacity-0 @min-[300px]/slim:group-has-[:focus-visible]/nav:opacity-0";

/** An idle epic's slim row: a faint wash of its colour, fading right, like a card's head turned down. */
const SLIM_WASH =
  "bg-[linear-gradient(100deg,color-mix(in_oklab,var(--epic)_9%,var(--color-canvas)),color-mix(in_oklab,var(--epic)_2%,var(--color-canvas))_80%)] hover:bg-[linear-gradient(100deg,color-mix(in_oklab,var(--epic)_14%,var(--color-canvas)),color-mix(in_oklab,var(--epic)_4%,var(--color-canvas))_80%)]";

/** The same wash, brighter, while the epic's chat is the one in front. */
const SLIM_WASH_OPEN =
  "bg-[linear-gradient(100deg,color-mix(in_oklab,var(--epic)_20%,var(--color-canvas)),color-mix(in_oklab,var(--epic)_6%,var(--color-canvas))_80%)]";

/**
 * An epic at rest, as one slim line (epics-that-look-alive decision 4): a
 * card-edged strip on a faint wash of its colour, its icon in that colour
 * standing in the cards' tile column, its name, and on the right what it holds
 * and when it last moved ("2 parked · 3 shipped · 2h"). The counts are buttons
 * (epics-hold-their-own-work decision 4): "2 parked" opens its drafts under the
 * row, inside the same card; "3 shipped" opens All features. On hover "…"
 * takes only the time's place. The wash is a turned-down card head, so busy
 * cards still stand out over the quiet rows.
 */
function SidebarEpicSlimRow({
  chat,
  ago,
  shipped = 0,
  parked = [],
  active,
  onOpen,
  actions = [],
  color,
  icon,
  currentFeature = null,
  onSelectFeature,
  featureActions,
  onShipped,
  onMoreParked,
}: {
  chat: ThreadEntry;
  /** When its chat last moved: "2h". */
  ago: string;
  shipped?: number;
  parked?: readonly FeatureListItem[];
  active: boolean;
  onOpen: (chatId: string) => void;
  actions?: FeatureAction[];
  color?: EpicColor | null | undefined;
  icon?: EpicIconId | null | undefined;
  currentFeature?: string | null;
  onSelectFeature?: (id: string) => void;
  featureActions?: ((f: FeatureListItem) => FeatureAction[]) | undefined;
  onShipped?: (() => void) | undefined;
  onMoreParked?: (() => void) | undefined;
}) {
  const [drawer, pick] = useEpicDrawer(chat.id);
  const open = drawer === "parked" && parked.length > 0;
  const counts = parked.length > 0 || shipped > 0;
  return (
    <div
      style={epicStyle(color)}
      className={cx(
        "@container/slim card relative shrink-0 overflow-hidden rounded-lg transition-[background] duration-(--dur-1) ease-app",
        active ? SLIM_WASH_OPEN : SLIM_WASH,
      )}
    >
      <div
        data-epic={chat.id}
        className="group/nav relative flex h-8 items-center gap-2 pr-1 pl-2"
        onContextMenu={actions.length > 0 ? openRowMenu : undefined}
      >
        <button
          type="button"
          // The tooltip carries the full name, as the idle card's did.
          title={chat.title}
          aria-label={chat.title}
          aria-current={active ? "page" : undefined}
          onClick={() => onOpen(chat.id)}
          className="absolute inset-0 cursor-pointer rounded-[inherit]"
        />
        <span
          aria-hidden
          className={cx(
            "pointer-events-none flex w-8 shrink-0 justify-center text-(--epic-text) transition-opacity duration-(--dur-1)",
            actions.length > 0 && SLIM_NARROW_CONCEAL,
          )}
        >
          <EpicIcon icon={icon} size={15} />
        </span>
        <span
          className={cx(
            "pointer-events-none min-w-0 flex-1 truncate text-md",
            active
              ? "font-medium text-text"
              : "text-text-secondary group-hover/nav:text-text",
          )}
        >
          {chat.title}
        </span>
        {counts && (
          // The same tokens as a busy card's tray, marks and counts only: the name keeps its room.
          <span className="relative -mr-1 flex shrink-0 items-center @max-[300px]/slim:mr-0">
            {parked.length > 0 && (
              <TrayToken
                compact
                mark={<ParkedMark size={13} />}
                count={parked.length}
                word="parked"
                open={open}
                onClick={() => pick("parked")}
                label={`${chat.title}: ${parked.length} parked`}
              />
            )}
            {shipped > 0 && (
              <TrayToken
                compact
                mark={<ShippedMark />}
                count={shipped}
                word="shipped"
                onClick={() => onShipped?.()}
                label={`${chat.title}: ${shipped} shipped, open the list`}
              />
            )}
          </span>
        )}
        {/* The time, where "…" shows on hover; it ends where the cards' right-hand marks do. Narrow, the tokens take its place. */}
        <span
          className={cx(
            "pointer-events-none relative flex w-8 shrink-0 items-center justify-end pr-2.5",
            counts && "@max-[300px]/slim:hidden",
          )}
        >
          <span
            className={cx(
              "text-xs text-text-tertiary tabular-nums transition-opacity duration-(--dur-1)",
              actions.length > 0 && SLIM_WIDE_CONCEAL,
            )}
          >
            {ago}
          </span>
        </span>
        {actions.length > 0 && (
          <span
            data-row-actions=""
            className={cx(
              "absolute top-1/2 right-1 flex -translate-y-1/2 items-center transition-opacity duration-(--dur-1)",
              // Narrow, the tokens keep the right edge and "…" takes the icon's place instead.
              "@max-[300px]/slim:right-auto @max-[300px]/slim:left-3",
              REVEAL,
            )}
          >
            <FeatureActionsMenu actions={actions} label="Epic actions" />
          </span>
        )}
      </div>
      {open && onSelectFeature && (
        <div className="border-t border-border-subtle p-1">
          <EpicParkedRows
            label={chat.title}
            parked={parked}
            currentFeature={currentFeature}
            onSelect={onSelectFeature}
            featureActions={featureActions}
            onMore={onMoreParked}
          />
        </div>
      )}
    </div>
  );
}

/**
 * The one way into a new epic (decision 5): a dotted slot at the top of the
 * list. `open` while the new, still-empty chat is in front — it has no card
 * until its first message is sent, so the slot is what shows it is open.
 */
function NewEpicSlot({
  open = false,
  onClick,
}: {
  open?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={open ? "page" : undefined}
      onClick={onClick}
      className={cx(
        "group/new flex h-9 w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-lg border border-dashed pr-2.5 pl-2 text-left text-md transition-colors duration-(--dur-1) ease-app",
        open
          ? "border-[color-mix(in_oklab,var(--color-accent)_55%,transparent)] bg-[color-mix(in_oklab,var(--color-accent)_7%,transparent)] text-text"
          : "border-border-strong text-text-tertiary hover:border-[color-mix(in_oklab,var(--color-text-tertiary)_60%,transparent)] hover:bg-surface-hover hover:text-text-secondary",
      )}
    >
      <span
        aria-hidden
        className={cx(
          "flex w-8 shrink-0 justify-center",
          open && "text-accent-text",
        )}
      >
        <IconPlus size={14} />
      </span>
      <span className="min-w-0 flex-1 truncate">New epic</span>
      {open && (
        <span className="shrink-0 text-xs text-text-tertiary">
          Not sent yet
        </span>
      )}
    </button>
  );
}

/** The features with no epic (decision 7), as a quiet card: a neutral head that is a label, not a door. */
function OtherFeaturesCard({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="card relative shrink-0 overflow-hidden rounded-lg">
      <div
        className="flex items-center gap-2.5 py-1.5 pr-2.5 pl-1.5"
        title="Features not from an epic"
      >
        <EpicTile quiet />
        <span className="min-w-0 flex-1 truncate text-md font-semibold tracking-tight text-text-secondary">
          {label}
        </span>
      </div>
      <div className="border-t border-border-subtle">{children}</div>
    </div>
  );
}

export interface SidebarEpicsProps {
  /** The epics listed (decision 16 says which); their features, by origin chat, with who runs each. */
  epics: readonly Epic[];
  /** Features with no epic (decision 7). */
  other?: readonly FeatureListItem[];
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
  epicActions?: (chat: ThreadEntry) => FeatureAction[];
  featureActions?: (f: FeatureListItem) => FeatureAction[];
  /** A feature's way down to its workers, when it has some. */
  workersFor?: (f: FeatureListItem) => FeatureWorkers | undefined;
  /** "+" on a feature row's hover: New worker, on a feature in progress; undefined for the rest. */
  newWorkerFor?: (f: FeatureListItem) => (() => void) | undefined;
  /** What the list calls a chat: "epic" (decision 14), or "chat". */
  noun?: "epic" | "chat";
  /** Start a new epic: the dotted slot on top (epics-that-look-alive decision 5). No slot without it. */
  onNewEpic?: () => void;
  /** The new, still-empty epic chat is in front: the slot shows it open. */
  newEpicOpen?: boolean;
  /** An epic's "3 shipped": All features on Shipped, narrowed to it (epics-hold-their-own-work decision 5). */
  onShipped?: (chatId: string) => void;
  /** An epic's "N more in All features": the page on Backlog, narrowed to it (decision 3). */
  onMoreParked?: (chatId: string) => void;
  /** Now, for the slim rows' times; the clock when left out. */
  now?: number;
}

/**
 * The list of epics, ending in "All N epics": the dotted New epic slot on top,
 * then a card for each epic with something in motion and a slim row for each
 * at rest (epics-that-look-alive decisions 4–5). No label of its own: the
 * cards say what they are. No fold and no lanes: the nesting says what belongs
 * to what, and the yellow-first order keeps the next step on top (decision 8).
 */
export function SidebarEpics({
  epics,
  other = [],
  total,
  currentChat,
  currentFeature,
  onOpenEpic,
  onSelectFeature,
  onAllEpics,
  epicActions,
  featureActions,
  workersFor,
  newWorkerFor,
  noun = "epic",
  onNewEpic,
  newEpicOpen = false,
  onShipped,
  onMoreParked,
  now = Date.now(),
}: SidebarEpicsProps) {
  const groups = orderEpicList(epics, other);
  const slim = groups.map((g) => g.kind === "epic" && epicIsIdle(g.epic));
  const many = noun === "epic" ? "Epics" : "Chats";
  const list = (foldId: string, label: string, items: EpicFeatureItem[]) => (
    <EpicFeatureList
      foldId={foldId}
      label={label}
      items={items}
      currentFeature={currentFeature}
      onSelect={onSelectFeature}
      featureActions={featureActions}
      workersFor={workersFor}
      newWorkerFor={newWorkerFor}
    />
  );
  // A busy card's body: what needs you, the open drawer, then the tray (decisions 3–4).
  const cardBody = (epic: Epic) =>
    epic.features.length === 0 &&
    !epic.parked?.length &&
    !epic.shipped ? undefined : (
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
      />
    );
  return (
    <section aria-label={many} className="flex flex-col gap-2.5">
      {onNewEpic && <NewEpicSlot open={newEpicOpen} onClick={onNewEpic} />}
      <ul className="m-0 flex list-none flex-col p-0">
        {groups.map((g, i) => (
          <li
            key={g.kind === "epic" ? g.epic.chat.id : "other"}
            // Slim rows run together as a list; a card keeps its air on both sides.
            className={cx(
              "flex animate-rise-in flex-col",
              i > 0 && (slim[i] && slim[i - 1] ? "mt-1.5" : "mt-2.5"),
            )}
            style={{ animationDelay: `${Math.min(i, 6) * 40}ms` }}
          >
            {g.kind === "epic" && slim[i] ? (
              <SidebarEpicSlimRow
                chat={g.epic.chat}
                ago={relTime(g.epic.chat.updatedAt, now)}
                shipped={g.epic.shipped ?? 0}
                parked={g.epic.parked ?? []}
                active={g.epic.chat.id === currentChat}
                onOpen={onOpenEpic}
                actions={epicActions?.(g.epic.chat) ?? []}
                color={g.epic.color}
                icon={g.epic.icon}
                currentFeature={currentFeature}
                onSelectFeature={onSelectFeature}
                featureActions={featureActions}
                onShipped={onShipped && (() => onShipped(g.epic.chat.id))}
                onMoreParked={
                  onMoreParked && (() => onMoreParked(g.epic.chat.id))
                }
              />
            ) : g.kind === "epic" ? (
              <SidebarEpicCard
                chat={g.epic.chat}
                active={g.epic.chat.id === currentChat}
                onOpen={onOpenEpic}
                actions={epicActions?.(g.epic.chat) ?? []}
                color={g.epic.color}
                icon={g.epic.icon}
                waiting={needCount(g.epic.features)}
              >
                {cardBody(g.epic)}
              </SidebarEpicCard>
            ) : (
              <OtherFeaturesCard label="Other features">
                {list(
                  "other",
                  "Other features",
                  g.features.map((feature) => ({ feature })),
                )}
              </OtherFeaturesCard>
            )}
          </li>
        ))}
      </ul>
      {total > 0 && (
        <ThreadListMore
          label={`All ${total} ${many.toLowerCase()}`}
          icon={<IconArrowRight size={12} />}
          onClick={onAllEpics}
        />
      )}
    </section>
  );
}
