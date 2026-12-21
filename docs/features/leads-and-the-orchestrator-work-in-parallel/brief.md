## Purpose

An audit of a real epic (the "Targeted Ads" epic in the qisuite project, 2026-12-20/21) found work running one piece after another when it could overlap: two or more features were active for about 10% of the day. Most of it traces to guidance, not machinery. This feature changes that guidance, in the lead's skill and the orchestrator's skill, and hands leads and workers two project settings they are not shown today.

## Must not swallow

- No new machinery for starting work: nothing starts a parked draft by itself, and no chain view is built. The human chose guidance only.
- Merging, levels and the order of what needs the human stay exactly as they are. The human said: "keep these as they are. Don't change the ordering and don't make it 'keeps itself up to date..'."
- No free-text list of lessons about a project. The human rejected it: "I feel like this list will be filled with garbage as time goes."
- The compaction ceiling is the sibling feature "Chats compact later, by kind".
- Keep to the charter's "Rules, not procedures": sharpen existing rules; do not add a paragraph where a line will do.

## Decided with the human

1. **Building while a design waits: "Only the screens wait."** Today `feature/references/planning-alone.md` says that while any design waits, write no other code and start no worker or review. Change it so the lead builds what no design can change (database, backend, tests) and holds every waiting screen, judging what a design could change. In the audit a feature waited 82 minutes with nothing built, and the first work afterwards was migrations and money functions.
2. **Workers side by side: "One per independent piece."** Today `feature/references/workers.md` says "Start only as many workers at once as the work needs, usually one." Change it to: when pieces touch different files and neither needs the other's result, start them together. Project setup (`project/references/preparation.md`) also teaches that the setup command must copy local env files, so a second worker's folder is ready to run; `workers.md` should stop describing that folder as bare when a setup command is set.
3. **Order and size of a cut: "The four guidance lines"**, added to the orchestrator's rules (`project/SKILL.md`), as guidance with no machinery:
   - A feature waits on another only for a code reason, which the orchestrator states. Colliding file numbers (database migrations) are settled when merging, never by waiting.
   - When it proposes a cut it says the longest chain, so the human sees how serial the plan is.
   - A feature of an agreed cut that waits on nothing starts with the others, unless the human said to park it.
   - A small fix found while building goes into the feature that found it. Today rule 14 sends every such find to the backlog as its own feature; the lead's skill needs the matching line.
4. **Project knowledge: "Show settings, one guidance line."** A project's test commands (`verifyCommands`) and its list of tests known to fail (`knownFailures`) reach only the Review worker today. Show both to leads and build workers (their opening briefing or the feature's context), so nobody hunts for the commands or chases a known failure. One guidance line tells a lead that a lasting lesson about the project's environment goes in the project's own `CLAUDE.md`, on the feature's branch, where the human sees it in the diff at merge.

## Understood

- Assignments: runcastle adds no reading list to a worker's assignment; the lead writes it. In the audit, leads told workers to read whole documents "in full" (about 220 KB), which filled the worker's context before any code. Add to the worker guidance that an assignment points at the sections a worker needs, not whole documents. This is mine, agreed by the human as part of the cut.
- Two leftover texts contradict the shipped rule that full checks run once before the review (`docs/features/agents-test-and-wait-without-wasting-time/brief.md`): the land-a-worker message at `packages/server/src/workers/service.ts` (about line 1008, "run the project's checks in <folder>") and the tool description at `packages/server/src/mcp/server.ts` (about line 3749). Bring both in line with that rule.
- The skills live under `packages/skills/packs/runcastle/skills/`. The line "usually one" was added on purpose by `docs/features/no-worker-limit-and-the-foot-shows-everyone-working/brief.md`; read why before rewording it.

## Open

- Exact wording of each line, and where the two settings are shown (briefing or context). Decide and list under "Decided without you".

## Ordering

Waits on nothing; nothing waits on it. The sibling "Small defects from the audit" also edits tool descriptions in `packages/server/src/mcp/server.ts`, at other tools; expect at most a small merge conflict.

Involve me in: Result only

## Decisions

### 1. Building while a design waits: "Only the screens wait."
**Decision:** The lead builds what no design can change (database, backend, tests) and holds every waiting screen, judging what a design could change.
**Why:** In the audit a feature waited 82 minutes with nothing built.

### 2. Workers side by side: "One per independent piece."
**Decision:** When pieces touch different files and neither needs the other's result, the lead starts their workers together. Project setup teaches that the setup command copies local env files, so a second worker's folder is ready to run.
**Why:** Workers ran one after another when they could overlap.

### 3. Order and size of a cut: "The four guidance lines"
**Decision:** The orchestrator makes a feature wait only for a stated code reason (colliding migration numbers settle at merge), names the longest chain when it proposes a cut, starts every feature of an agreed cut that waits on nothing unless told to park it, and puts a small fix found while building into the feature that found it. The lead's skill gets the matching small-fix line.
**Why:** Guidance only, with no new machinery.

### 4. Project knowledge: "Show settings, one guidance line."
**Decision:** Leads and build workers see the project's test commands and known failures. A lasting lesson about the project's environment goes in the project's own `CLAUDE.md`, on the feature's branch.
**Why:** Only the Review worker saw them; nobody should hunt for the commands or chase a known failure.

### 5. The two settings show in the opening briefing
**Decision:** A section "This project's checks" in the lead's and each build worker's opening briefing lists the test commands (secrets masked) and the known failures. It is left out when the project records neither. The worker's version says the lead runs the commands whole.
**Why:** The briefing is read once at the start and costs no tool call; the feature's context answer is re-read on every call and would repeat it.
**Decided without you.** Alternative: show them in `get_feature_context`.

### 6. Exact wording, fitted into the skills' size limits
**Decision:** Each line is worded as short as the skill pages' size limits allow. To make room in the orchestrator's skill, a few lines lost detail: the example of how to send reading to a cheaper subagent (Claude Code's `model: "sonnet"`, Codex's `spawn_agent`), "Say what a thing does for them, not its name" (the briefing's "How to write" already says it), and "Watch for features that collide". In the lead's skill, "who has not read what you read" went.
**Why:** Both pages sit at their tested size limits; the charter says sharpen rules, not add paragraphs.
**Decided without you.** Alternative: raise the size limits.
**Worth knowing:** the orchestrator no longer carries the per-runtime example of sending reading to a cheaper subagent.

## Build notes

Skill text: the lead's main page (rule 10 now keeps small fixes and points lasting environment lessons at `CLAUDE.md`), its workers page (one worker per independent piece, assignments point at sections, setup-prepared folders), its planning-alone page (only screens wait), the orchestrator's main page (rules 7 and 14) and its preparation page (the setup command copies local env files).

Server: one helper builds the checks section, used by the lead's briefing and the build worker's briefing; the worker's own-folder line says the setup command prepared it when one is set. The land-a-worker message and the `land_worker` tool text now say the typecheck and the tests for what it changed, with the full checks once before the review. Tested in a new briefing test plus the existing skill-size and launch tests.

The "usually one" line came from removing the worker limit; its stated risk (memory on a small machine) still stands, and a limit returns only with evidence.

## Review summary

- Shipped: 2026-12-21
- 2 commits · 13 files

### Review · gates review

- Outcome: dropped

- **Skill rules 3, 4, 9, 11 reworded beyond the four decisions** (observation, low) — open
