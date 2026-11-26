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

## Decisions

Check first: 6, 7, 9 (the human approved the designs without changing them)

### 1. One "Close" state
**Decision:** A closed epic leaves the sidebar and stops being a target for new work. It stays reachable from the full list, and writing in it reopens it. When an epic's last feature merges, its chat offers to close it. No separate "complete" and "archive".
**Why:** For the human they mean the same thing.

### 2. Delete, with a rule for its features
**Decision:** Delete is refused while one of the epic's features is being built. Otherwise it asks once, saying how many parked drafts go with it. Shipped features stay in the project's history, with no epic. The chat itself is gone for good, and the confirmation says so.
**Why:** Deleting a chat cannot be undone, so the confirmation is asked at every level.

### 3. Select several epics at once on the "All epics" page
**Decision:** The "All epics" page can select several epics for close and delete.
**Why:** Mostly for the one-time cleanup of about 90 epics.

### 4. Close and Delete live in the epic's "…" menu, on the sidebar and on the All epics page
**Decision:** The epic's "…" menu in the sidebar gains "Close epic" and "Delete epic…". The All epics page's rows, which have no menu today, gain the same "…" on hover (Rename, Colour and icon, Export, Close, Delete). On a closed epic, "Close epic" reads "Reopen epic".
**Why:** The menu is where Rename and Export already are. The alternative was a button in the epic chat's header, which would be a third place for the same actions.
**Decided without you.**

### 5. The All epics page gets an "Open · Closed" switch
**Decision:** The page opens on Open epics. A switch beside the title, "Open 15 · Closed 90", shows the closed ones, grouped by when they were closed and dimmed, each row saying "Closed 3d ago". The filter works on both.
**Why:** It is the same switch the All features page uses for Backlog, Shipped and Archived, so the two pages read alike, and 90 closed epics stay out of the way. The alternative was a folded "Closed (90)" group at the foot of the one list.
**Decided without you.**

### 6. A closed epic's parked drafts stay where they are
**Decision:** Closing leaves an epic's parked drafts untouched. They stay on All features → Backlog under the epic's name. Starting one of them reopens the epic, since it has work in motion again.
**Why:** Closing is undoable and drafts are ideas the human may still want; archiving them would hide them twice. The alternative was to archive an epic's drafts when it closes (and restore them when it reopens).
**Decided without you.**

### 7. Close, like Delete, waits until nothing of the epic is in progress
**Decision:** "Close epic" and "Delete epic…" are greyed out while one of the epic's features is in progress, or while the epic's own agent is working, with the reason on hover ("2 features still in progress", "Working — wait for it or stop it"). An epic that only waits on you can be closed; that clears the wait.
**Why:** A closed epic leaves the sidebar, so its features in progress would lose their place there; and a chat working away out of sight is a surprise. The alternative was to allow Close any time and move the epic's features in progress to "Other features".
**Decided without you.**

### 8. The epic's agent decides when to offer closing; runcastle draws the card
**Decision:** When the merge news shows nothing of the epic is left in progress, the epic's agent reads the conversation. If the epic looks finished, it calls a tool that shows runcastle's close card at the end of the chat: the epic's name, what it shipped and how long it ran, its last merges, a main "Close epic" button and "Not now". If the human has said more is coming, the agent offers nothing. "Not now" hides the card; it goes too when new work starts.
**Why:** The human asked (2026-11-26) whether the agent makes the offer, and chose this: the agent knows when more work is planned, so the card never nags, and the card keeps one look and one wording. The agent already wakes for the merge news, so it costs no extra turn. Close stays in the epic's "…" menu if the agent forgets.

### 9. Deleting several asks once, with the totals, and no typing
**Decision:** Delete from the selection bar opens one dialog: "Delete 12 epics?", then "Their chats are gone for good. 5 parked drafts go with them. 40 shipped features stay in the project's history." and a red "Delete 12 epics" button. Epics that cannot be closed or deleted right now (decision 7) cannot be ticked; their box is greyed with the reason on hover. A single delete uses the same dialog for one epic.
**Why:** The human said it "asks once". Deleting a feature asks you to type its name, but typing for a batch of 90 adds a step to a cleanup that is already confirmed with the totals in front of them. The alternative was a type-"delete"-to-arm field.
**Decided without you.**

### 10. A closed epic's chat says it is closed
**Decision:** Opening a closed epic shows its chat as usual, with a quiet line above the composer: "Closed 3 days ago · Writing here opens it again" and a "Reopen" button. Sending a message reopens it and the line goes.
**Why:** The human decided writing reopens it; the line tells them so before they write. The alternative was no line, the epic reopening silently.
**Decided without you.**

## Build notes

**Designs** (approved by the human 2026-11-26, committed as `design: …`): `apps/web/preview/all-epics.html` (states open, closed, cleanup, delete, delete-one, narrow) and `apps/web/preview/epic-close.html` (offer, offer-drafts, closed). They draw the real components: the reshaped All epics page (`ConversationsPage.tsx`: Open/Closed switch, row "…", Select mode, selection bar), `DeleteEpicsDialog.tsx`, and `EpicClose.tsx` (the offer card and the closed line). Shared changes: `ThreadEntry.closedAt` in core, `RuncastleMark` exported from `FeatureCards.tsx`.

**Server**
- Migration 0085 (0080–0084 were taken): `sessions.closed_at`, `sessions.close_offered_at` and `sessions.close_offer_dismissed_at` (nullable ms). `thread.list` sends `closedAt`.
- One code path for closing: a `closeEpic(id)` service (refuses while blocked, clears the epic's need, emits `thread.closed`) that the menu, the bulk bar and the offer card all call. `reopenEpic(id)` emits `thread.reopened`. Bulk is a loop over the same functions inside one transaction, one event each. Keep close a plain state: "An epic has its own branch" (parked, waits on this) will turn the offer into "Complete" and make Delete drop the epic's branch.
- Blocked (decision 7): any feature with `chatId = epic` and status `active`, or the epic's session working. One `epicBlockedReason()` the router, the web and the bulk path share.
- Reopen: in `lifecycle.humanPrompted` when the session is a closed project session, and when a draft whose `chatId` is a closed epic starts.
- Skip closed epics wherever an epic is picked or listed: `newestThread` (and its caller in `workers/drive.ts`), `activeProjectSession`, quiet-watch `targetOf`, `newEpicColor`, the epic naming pass, web `orchestratorLanding`, and the sidebar's `threadIsActive` / server `epicIsListed`.
- One definition of "open for new work" (asked by the epic after "New work finds its own home" merged; its review left the finding "the card's picker and the server disagree on which epics are open" open): an IO-free `epicIsOpen(chat, features)` in core — a project chat, not hidden, not closed, and named (by the orchestrator or the human) or holding a feature. The server's `openEpics` (services/routing.ts, so `requireHome` too) and the web's `routeEpics` (ProjectWorkspace.tsx) both call it. The review package says whether that finding is fixed, with a test that the picker's list and the server's accepted list match.
- Close offer (decision 8): a new MCP tool for project sessions, `offer_close_epic`, refused while the epic is blocked or closed. It stores `sessions.close_offered_at` and emits an event; the web shows `EpicCloseOffer` as the chat's tail while the offer is newer than `close_offer_dismissed_at`, the epic is open and not blocked. "Not now" sets the dismissal time. The project skill gets a short rule: on merge news that leaves nothing of the epic in progress, offer to close unless the human has said more is coming. The merge-news text can say "nothing of this epic is left in progress" so the agent need not work it out. Wording lives only in `EpicCloseOffer`, easy to change.
- Delete: `deleteEpics(ids)` refuses any blocked one; deletes the epic's drafts and archived features (as `deleteFeature` does), nulls `chatId` on shipped ones, ends the live session (`endSession`), clears sent memory, removes `~/.runcastle/sessions/<id>/`, drops it from the news gather map and the wake limiter, deletes its session rows. Emits `thread.deleted` per epic.

**Web**
- Sidebar epic menu: Close epic / Reopen epic and Delete epic…, greyed with the reason when blocked.
- All epics page: wire `actionsFor`, `blockedFor`, `bulk` to the new mutations; `DeleteEpicsDialog` from both the menu and the bar, totals from the feature list.
- Epic chat: `EpicCloseOffer` as the thread's `tail`; `EpicClosedLine` above the composer while closed. After the human's 2026-11-26 note ("pretty basic… Close epic should be more prominent") the offer is a wrap-up card: the epic's glyph and name, shipped / drafts / how long it ran, its last three merges and "+N more", and a primary "Close epic". It needs the epic's look, its start time and its recent merges (title, merged time) from the feature list.

**Tests**: service seams for close/reopen/delete/blocked/offer and the routing skips; extend `conversations-page.test.tsx` for the switch, select and blocked rows; extend the scenario `epics/epics-in-all-states.ts` with closed epics and an epic whose work has all merged.

**Who builds**: the server side (migration, services, router, the close-offer tool, routing skips, tests) was meant for an "on its own" worker, but its first message sat held by runcastle's usage-limit hold and it never started, so it was dropped and a subagent of the lead builds it instead. I wire the web side myself: the shared epic menu hook (`components/epic-actions.tsx`), the sidebar menu, the All epics page, and the epic chat's offer card and closed line. Shipped features carry no merge time, so the card dates each by its last activity. Then one drive review.

**As built** (2026-11-26): the offer tool ignores "working" (the epic's agent calls it mid-turn), so it is refused only while the epic is closed or a feature of it is in progress. Delete takes only parked drafts; shipped and archived features stay, with no epic (the review found archived ones going unmentioned by the dialog). The existing merge-news line "Nothing of this epic is in progress" already tells the agent when to offer, so no new line. Closing drops a standing offer. The project skill's rule 15 now says to call `offer_close_epic` instead of telling the human the epic is done.

## Review summary

- Shipped: 2026-11-26
- 22 commits · 50 files

### Review · drive review

- Outcome: dropped

- **Deleting an epic also deletes its archived features, but the delete dialog never says so** (defect, medium) — fixed: 99107d31: deleting an epic now takes only its parked drafts (what the dialog counts); archived features stay, with no epic, like shipped ones. Test updated in epic-close.test.ts.
- **For a couple of seconds after deleting the open epic, the sidebar and All epics still list it** (observation, low) — open
