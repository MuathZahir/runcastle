## Purpose

The sidebar mixes two levels. Backlog, Shipped and Archived sit beside the epics but hold features of every epic, and an epic's own parked drafts do not show under it at all. This feature makes the sidebar a list of epics, each holding its own work.

## Must not swallow

- Closing, deleting or multi-selecting epics. "Close and delete epics" owns those and waits on this feature.
- Features with no epic shown as their own rows, and how new work is routed. "New work finds its own home" owns those and waits on this feature. Keep today's "Other features" group working until then.
- The feature top bar and the New screen (siblings own them).
- The leftover ticket progress ring (the draft `drop-the-ticket-progress-ring`).

## Decided with the human

The human's own words (2026-11-22): "Now that we have epics, I feel like the sidebar cut doesn't make much sense. The backlog contains features (not epics) even though it's at the same level as the epic."

They agreed ("all five", of which these two are this feature's) to:

- Each epic holds its own work. Opening an epic in the sidebar shows its features in progress and its parked drafts. Its shipped count opens the list of what it shipped.
- The three shelves become one row. Backlog, Shipped and Archived are replaced by a single "All features" row that opens a page with those three as filters. Drafts that belong to no epic show there.

The human was told the cost: they lose the at-a-glance Backlog count and gain a sidebar that only holds work in motion. They accepted it.

## Understood

- The shelves are built in `apps/web/src/components/Sidebar.tsx` from lanes by status; an epic nests only its in-motion and up-next features (`EPIC_LANES` in `apps/web/src/lib/feature-ui/epics.ts`).
- The human has about 90 epics, 245 shipped features, 6 drafts and 5 archived. The page must stay usable at that size.
- Read `apps/web/STYLE.md` first. Show the human designs of the sidebar and the page before building.

## Open

- How an epic with many parked drafts looks when opened, so the sidebar stays calm.
- Whether the "All features" page reuses the existing "All epics" page's layout.

## Ordering

Nothing must merge before it. "Close and delete epics" and "New work finds its own home" both wait on it and start by themselves when it merges.

Involve me in: Designs and result

## Decisions

Check first: 3, 4, 5, 6

### 1. Each epic holds its own work
**Decision:** Opening an epic in the sidebar shows its features in progress and its parked drafts. Its shipped count opens the list of what it shipped.
**Why:** The human's own call (2026-11-22): the sidebar mixed epics with shelves that hold every epic's features.

### 2. The three shelves become one "All features" row
**Decision:** Backlog, Shipped and Archived leave the sidebar. One "All features" row opens a page with those three as filters. Drafts that belong to no epic show there.
**Why:** The human's own call, knowing they lose the at-a-glance Backlog count.

### 3. An epic card ends in a tray of what it holds
**Decision:** Every busy epic card ends in one tray line of tokens, each a mark and a count: "◌ 2 working +1", "⋯ 9 parked" (a dotted ring), and at the far end "⑂ 30 shipped" (the merge mark, in the epic's colour). Pressing "working" or "parked" opens that drawer above the tray, one at a time, remembered per epic; the rows inside wear the same mark as their token. The parked drawer lists up to five drafts, then "N more in All features". What needs you stays on top, always open, as today. This replaces the old "3 working · 1 idle" fold line. At the default sidebar width the tokens keep only mark and count.
**Why:** The human found the first design (a "2 parked · 3 shipped" foot under the fold line) a weird way to do it. One vocabulary of marks and counts reads at a glance, costs no extra line per card, and makes parked drafts look different from work in motion.
**Decided without you.** Alternative: three stacked lines per card (working, parked, shipped), each a row like the old fold line.

### 4. An idle epic's row carries the same tokens, counts only
**Decision:** An idle epic's slim row shows "⋯ 2  ⑂ 45" before its time. The parked token opens the drafts under the row, in the same card; the shipped token opens All features. At the default width the time gives way to the tokens.
**Why:** The same marks as the busy cards, small enough for the slim row.
**Decided without you.** Alternative: the counts live only on the epic's chat page.

### 5. "3 shipped" opens All features, narrowed to that epic
**Decision:** Clicking an epic's shipped count opens the All features page on Shipped, narrowed to that epic. The narrowing shows as a chip with the epic's glyph and name, with an × to clear it.
**Why:** One page for every list of features, instead of a second page per epic.
**Decided without you.** Alternative: the shipped list unfolds inside the sidebar under the epic.

### 6. Parked drafts do not change which epics are listed or how they look
**Decision:** An epic whose only work is parked drafts stays an idle slim row, listed by today's rules. Drafts of an epic the sidebar does not list are reached from All features.
**Why:** Keeps the sidebar for work in motion, as the human accepted. Chosen over turning every epic with drafts into a full card.
**Decided without you.** Alternative: an epic with parked drafts always shows as a card.

### 7. The All features page reuses the All epics page's layout
**Decision:** Same ledger as the All epics page: a header with a title filter, a Backlog · Shipped · Archived switch with counts, rows grouped by when they last moved with the dates in a left rail on wide screens. Each row shows its title, its epic's glyph and name ("No epic" for loose drafts) and when it moved, and keeps the "…" menu the shelf rows had (archive, restore, delete). It opens on Backlog. The filter also matches epic names.
**Why:** The human has 245 shipped features; the ledger already handles about 90 epics with a filter and date groups. Chosen over a new sortable table.
**Decided without you.** Alternative: group Backlog by epic instead of by date.

### 8. The "All features" row sits where the shelves were
**Decision:** One row under the epic list, below "All N epics", with the old shelf look (icon, name, arrow) and no count.
**Why:** The human accepted losing the count; the row stays where they are used to finding finished work.
**Decided without you.** Alternative: a quiet "All features" line beside "All N epics".

### 9. "Other features" keeps only work in motion
**Decision:** The Other features group keeps showing only features in motion with no epic. Drafts with no epic show only on the All features page.
**Why:** The brief keeps loose features' rows to "New work finds its own home"; this only keeps today's group working.
**Decided without you.** Alternative: a "N parked" line in Other features too.

## Build notes

The designed pieces are the real components: the epic card's foot line and parked list, the slim row's counts, the "All features" row, and the All features page. They wait uncommitted for the human's yes; the build wires them and never restyles them. Each design page's states are the states the build must reach.

Wiring: an epic's parked drafts come from the same feature list the sidebar already polls, so no server change. The page gets its own address in the app's route list (`/p/<id>/features`, with the filter and the epic in the address so Back and a reload keep them), and the sidebar opens it the way it opens All epics. The page's rows keep the shelf rows' menu (archive, restore, delete). The Backlog, Shipped and Archived shelves and the remembered "Archived open" setting go.

Seams to test: the pure sidebar grouping (which drafts an epic holds, which go only to the page), the route round trip, and tier-2 render tests of the sidebar and the page. The shelf tests change to match. The "Epics in all states" scenario gains parked drafts, a loose draft and archived features, so a drive reaches every state.

Left out, as the brief says: closing or deleting epics, loose features as their own rows, how new work is routed, the top bar, the New screen, and the ticket progress ring.

Who builds: the lead alone, as the wiring is small once the designs are approved; then one review that drives the app.

## Review summary

- Shipped: 2026-11-23
- 12 commits · 28 files

### Review · drive review

- Outcome: dropped

- **All features' Backlog also lists up-next drafts, which the sidebar already shows as work in motion** (defect, low) — fixed: d38b6fe7: shelfOf() puts a draft on Backlog only when isParked(), the parked drawer's rule. The page test gains an up-next draft and fails without the fix.
- **No scenario reaches an epic with more than five parked drafts** (observation, low) — open
