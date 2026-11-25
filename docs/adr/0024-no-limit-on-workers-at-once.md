# ADR-0024: No limit on how many workers run at once

- **Status:** accepted (2026-11-23); in force since `no-worker-limit-and-the-foot-shows-everyone-working` merged the same day.
- **Deciders:** Muath + the orchestrator, in the epic "Pre-Launch Polish"
- **Amends:** ADR-0023 decision 16 (the one visible number)

## Context

ADR-0023 decision 16 gave runcastle one number, "Workers and reviews at once", with a
queue behind it. Leads and epics never queued. The number was meant to protect the
machine's memory when workers did the building.

Since then leads build most things themselves and workers are used sparingly. The
human saw "1 of 3 working" in the sidebar while five leads were editing files and
running commands, and asked: "What's the point of the limit if it will only limit
workers (which are sparingly used anyway)". A limit on the smaller share of the heavy
work protects little, and its queue was machinery that had to be kept correct across
restarts.

## Decision

1. **There is no limit and no queue.** The setting is gone. A worker or a review starts
   when its lead starts it.
2. **The sidebar's foot shows every agent whose turn is running now**: leads, epics,
   workers and reviews, on every project on the machine.
3. **A rule replaces the mechanism.** A lead starts only as many workers at once as the
   work needs, and usually one.
4. **Two other waits stay**, because they are not this limit: a worker held by a usage
   limit on its account, and a review waiting for the project's one drive (ADR-0014).

## Considered and not chosen

- **Show everyone but still limit only workers.** Rejected by the human as inconsistent.
- **Count leads against the number too.** With several leads busy, no worker would
  start until the human raised the number.

## Consequences

Nothing stops several features from starting workers and reviews at the same moment on
a small machine, each running the test suite. This was not measured. If memory runs
out in real use, the answer is a limit that counts every agent, added with that
evidence in hand.
