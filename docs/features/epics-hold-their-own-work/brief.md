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
