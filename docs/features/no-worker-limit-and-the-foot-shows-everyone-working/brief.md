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

## Decisions

Check first: 5, 7

### 1. The limit and its queue are removed
**Decision:** The "Workers and reviews at once" number leaves Settings, and the queue goes with it. A worker or review starts when its lead starts it.
**Why:** Agreed with the human (2026-11-23): leads already edit files and run commands with no limit, so a limit on workers alone protects little.

### 2. The foot counts and lists every agent that is working
**Decision:** The sidebar's foot shows how many agents are working, leads and workers together, and opens a list of them.
**Why:** Agreed with the human (2026-11-23): "1 of 3 working" while five leads worked did not tell the truth.

### 3. The lead's rule replaces the mechanism
**Decision:** The feature skill tells the lead, in one short line, to start only as many workers at once as the work needs, usually one.
**Why:** Agreed with the human (2026-11-23), with the risk named: on a small machine several features could start workers and reviews at once and run out of memory, with nothing to stop it. A limit that counts everything comes back only with evidence.

### 4. "Working" means a turn is running now, on any project
**Decision:** An agent counts while its turn runs, or its background work does: the same fact that puts a spinner on its row in the sidebar. That covers feature leads' chats, the orchestrator's and epics' chats, workers and reviews, on every project on this machine. A chat waiting for you, or idle between turns, does not count.
**Why:** The foot then agrees with the rows above it, and counts what uses the machine. Counted across projects because the machine is shared, as the old line was.
**Decided without you.** Alternative: count every agent whose process is open, idle ones included.

### 5. What each agent's row says
**Decision:** Each row has a spinner, its name (the feature's title for a lead, the chat's name for the orchestrator or an epic, the label for a worker or review), how long its current turn has run, and a second line saying what it is and where: "Lead", "Orchestrator", "Worker · <feature>", "Review · <feature>", with the project's name added when it is another project's. The longest-running is first. Clicking a row opens that agent's chat. The old footer ("Limit: 2 at once · Change in Settings") is gone.
**Why:** The brief left open what each row lists. Name, kind and age answer "who is busy, on what, for how long" in one glance, and opening the chat is what you do next.
**Decided without you.** Alternative: show how long the agent has existed, not how long its current turn has run.

### 6. With nothing working, the line hides
**Decision:** When no agent is working, the foot shows no line at all, only its usual icons.
**Why:** As the old line did, and as the design rules ask ("remove before adding"). The rows above already say when everything is waiting on you.
**Decided without you.** Alternative: a quiet "Nothing working" line that never moves.

### 7. The usage-limit hold and the drive wait stay
**Decision:** Two waits that are not the limit stay as they are: a worker on an account that hit its usage limit still waits and says "held: <why>" until you next write, and a drive review still waits for the project's one drive. Neither is in the foot's list, since neither is working. The "2nd in line" place goes, since there is no line.
**Why:** The brief leaves usage limits to their own feature and keeps the one drive slot. Only the count is removed.
**Decided without you.** Alternative: list held and drive-waiting workers in the foot too, under "Waiting".

## Build notes

The server's shared gate for worker turns keeps only the account hold: no count, no order, no line-up snapshot. The machine-wide "worker queue" read is replaced by one that lists every working agent across projects, built from the agent host's running chats filtered by the same "is a turn running" check the sidebar rows use, joined to each chat's feature, project and kind; its age is the time of the chat's last turn start. It is pushed live on the same signal the old queue used, plus whenever a turn starts or ends.

The setting leaves the config schema, the settings service, the env var map, the move/unpack list and the Settings page. A value someone saved in a config file or the environment is ignored without error (the config schema drops unknown keys). Work that was in the in-memory queue when the upgrade lands needs nothing new: no queue survives a restart, and the boot already resends each cut-off turn, which now starts at once. A test proves it.

The foot keeps its place and its button-and-popover shape, redrawn from the existing work-queue component; its design page is now `apps/web/preview/working-now.html`. Tests at the existing seams: the gate's unit tests, the server's queue tests rewritten for the new read, the restart tests, and the foot's component tests.

The feature skill gains its one line on starting workers, in its workers page (read before a worker starts), since the skill's main page is at its size limit. The MCP tool text that says a worker "queues past the agent limit" is corrected. The charter's mention of the number is left for the orchestrator after merge.

Built by the lead alone; one review in `drive` mode at the end.

## Review summary

- Shipped: 2026-11-23
- 6 commits · 61 files

### Review · drive review

- Outcome: handed-back

- **The foot's list freezes each agent's age while it stays open** (defect, low) — fixed: d3b031a9: while the list is open (and no fixed clock is given), it re-reads the clock every second, so each age keeps counting; a fake-timer test opens the list and sees 12s become 37s.
- **The workers scenario still seeds a queued worker with no hold, a state that can no longer happen** (observation, low) — open
- **Worker, review and orchestrator rows in the foot were not driven live; tests cover them** (observation, low) — open
