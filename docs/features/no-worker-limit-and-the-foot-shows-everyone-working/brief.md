## Purpose

The sidebar's foot says "1 of 3 working" while five leads are also working, editing files and running commands. The number counts only workers and reviews, against a limit that only holds those back. Since leads build most things themselves and workers are used sparingly, the limit protects little and its display misleads. This feature removes the limit and its queue, and makes the foot tell the truth about who is working.

## Must not swallow

- A new limit that counts leads too. Considered and not built; it comes back only with evidence that memory runs out.
- How a usage limit on the model account is handled (its own feature owns that).
- The one drive slot per project (ADR-0014).
- Any other part of the sidebar ("Epics hold their own work" merges first; build on what it leaves).

## Decided with the human

The human's own words (2026-11-23): "the queue only shows the workers that are running (1 of 3). I don't get the point of this, I currently have like 5 agents running (they're all leads), they can edit files, they can do anything. Why are we only counting workers?" And, when offered a foot that shows everyone while still limiting only workers: "But this is inconsistent. Do we really need this limit anyway? Because the leads are all changing files, etc.. What's the point of the limit if it will only limit workers (which are sparingly used anyway)".

They agreed ("Alright") to:

- Remove the number from Settings ("Workers and reviews at once"), and the queue with it. A worker starts when its lead starts it.
- The sidebar foot shows how many agents are working, leads and workers together, and lists them.
- One rule for the lead in place of the mechanism: start only as many workers at once as the work needs, and usually one.

The human was told the risk: on a small machine, several features could each start workers and reviews at the same moment, each running the test suite, and memory could run out with nothing to stop it. This was not measured. If it happens, the fix is a limit that counts everything, added only with evidence.

## Understood

- The limit was built by `one-number-for-how-many-build-at-once` (docs on disk at `docs/features/one-number-for-how-many-build-at-once/`); read its decisions to find everything to take out: the setting, the scheduler and queue, the foot's popover, and the "waiting for its slot" state that restart handling knows about (`a-restart-wakes-the-chats-it-cut-off` touched it).
- Work that is waiting in the queue when the upgrade lands must start, not be lost.
- The charter's "Deferred / open threads" mentions the number; the orchestrator updates the charter after this merges, not the lead.
- Per the charter, the lead's rule goes in the feature skill as one short line, not a procedure.

## Open

- What the foot lists for each agent (its feature, how long it has run), and what it shows when nothing is working.

## Ordering

Waits on "Epics hold their own work" and starts by itself when that merges.

Involve me in: Result only
