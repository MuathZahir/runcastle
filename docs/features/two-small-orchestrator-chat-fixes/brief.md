## Purpose

Two small defects left over from "One lasting orchestrator chat" (`docs/features/one-lasting-orchestrator-chat/brief.md`).

## Decided with the human

The orchestrator listed these as left over and offered to fix them together; the human said "Do them" (2026-12-31).

- **On the phone, tapping a note in the orchestrator's Overview does nothing.** It should open that note, the way tapping a note does elsewhere in the app. Triage already works there.
- **A branch picked in the orchestrator's top bar is reported twice in its chat.** It should be reported once.
- **Who:** every runcastle user.

## Must not swallow

- "Branch into a new chat from here" on an epic's message: left as it is.
- Any redesign of the Overview, the top bar or notes.
- A pick in the top bar must still let work that was waiting for a branch start.

## Open

What each fix takes in the code. If notes have no way to open on the phone at all, use the closest thing the app already has and say so in the result.

## Testing

Drives of runcastle start from the installed version. Try this by hand-starting this branch's server on a scratch data folder. The `orchestrator/` scenarios reach a chat with a branch not picked.

## Ordering

Waits on nothing. "The README and landing page describe the orchestrator chat" runs beside it and touches different files.

Involve me in: Result only

## Decisions

### 1. Tapping a note in the phone's Overview opens the note
**Decision:** It opens, the way tapping a note does elsewhere in the app.
**Why:** The human said "Do them" to the orchestrator's list of leftovers.

### 2. A branch picked in the top bar is reported once
**Decision:** The chat reports the pick once, and work waiting for a branch still starts.
**Why:** The human said "Do them" to the orchestrator's list of leftovers.

### 3. On the phone a note opens in the Notes list, full screen
**Decision:** Tapping a note fills the phone with the project's Notes list, the one a computer shows beside the chat. Back returns to the Overview, and Triage there returns to the chat.
**Why:** Notes have no page of their own anywhere in the app: on a computer the tap opens this same list. Chosen over a new page for a single note.
**Decided without you.**

### 4. The line kept is "You picked dev for new work"
**Decision:** The other line, that the branch question was dropped, is no longer shown when this one is.
**Why:** The kept line says what happened, and it also shows when there was no question to drop.
**Decided without you.**

### 5. A note's buttons always show on a touch screen
**Decision:** Edit, Dismiss and Delete stand in place of the note's age on touch screens. With a mouse they still appear on hover.
**Why:** They showed only under a mouse pointer, so on the phone they would be invisible yet still react to a tap.
**Decided without you.**

## Build notes

- The phone's Notes is one more step of the full-screen list the Overview already uses, kept in the browser's history. Triage steps off every such list at once; the Overview's own Triage used to leave the Overview over the chat.
- Taking the question back carries a `quiet` mark in the chat's log when the pick's own line follows. Chats from before keep their two lines.
- Tested at the app level at a phone's width, in the log's folding, and through the top bar's own call.
- Scenarios reused: `orchestrator/chat-under-way` and `orchestrator/branch-not-picked`.

## Review summary

- Shipped: 2026-12-31
- 2 commits · 10 files

### Review · drive review

- Outcome: handed-back

- **On a phone the one line reporting the pick is cut off at "You picked dev f…"** (observation, low) — open
