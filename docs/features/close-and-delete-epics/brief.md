## Purpose

An epic can only be renamed, recoloured or exported today. It has no finished state and cannot be removed, which is why the human has about 90 of them. This feature lets the human say "I'm finished with this" and clean up.

## Must not swallow

- How the sidebar nests an epic's work and the "All features" page ("Epics hold their own work" builds those first).
- Routing new work to epics ("New work finds its own home"). This feature only makes sure a closed epic can be told apart, so that one can skip it.
- Archiving or deleting features, which already exist.

## Decided with the human

The human's own words (2026-11-22): "I feel like I should have a way to delete, set as complete, etc.. the epics themselves.."

They agreed ("all five", of which these three are this feature's) to:

- One "Close" state. A closed epic leaves the sidebar and stops being a target for new work. It stays reachable from the full list, and writing in it reopens it. When an epic's last feature merges, its chat offers to close it. No separate "complete" and "archive": for the human they mean the same thing.
- Delete, with a rule for its features. Delete is refused while one of the epic's features is being built. Otherwise it asks once, saying how many parked drafts go with it. Shipped features stay in the project's history, with no epic. The chat itself is gone for good, and the confirmation says so.
- Select several epics at once on the "All epics" page, for close and delete. It is mostly for the one-time cleanup of 90 epics.

## Understood

- An epic is a `sessions` row with `kind='project'`; it has no state column, and the thread router has no delete or close mutation (`packages/server/src/trpc/routers/thread.ts`). A feature points at its epic through `chatId`.
- Every service function that mutates emits an event (CLAUDE.md).
- Deleting a chat cannot be undone, so the confirmation is required at every level.
- Whether never-used empty chats count among the 90 was not verified. If they do, say so to the human and offer to leave them out or clean them up.

## Open

- What a closed epic looks like in the full list, and how reopening reads.
- What happens to a closed epic's parked drafts (the human was not asked; ask).

## Ordering

Waits on "Epics hold their own work" and starts by itself when that merges. "New work finds its own home" also waits on that one and touches the sidebar; if both are in progress together, keep to the epic's menu and the "All epics" page.

Involve me in: Designs and result
