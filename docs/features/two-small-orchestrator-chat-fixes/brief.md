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
