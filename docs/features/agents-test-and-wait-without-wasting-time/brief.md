## Purpose

The human asked why features take so long. The orchestrator measured the 92 features merged across five projects in the 14 days to 2026-12-17, from runcastle's own records (the events table and each chat's `thread.jsonl`).

Agents worked 72 hours in total. Of that time:

- 20% (14.1 h) was running test suites. Agents ran a test command a median of 8 times per feature, and up to 66. On runcastle a full run takes about 6.6 minutes; there were 48 full runs in 33 features, and 6 hit the 10-minute command limit.
- 19% (13.6 h) was commands that sleep and then look: `sleep 590; git log`, `until grep -q ... ; do sleep 10; done`. Only 1.9 h of it was waiting for a worker. The rest waited for the agent's own dev servers, recordings and background test runs. A fixed sleep runs its whole length after the thing has finished, and a lead asleep in a command cannot hear its worker hand back until the sleep ends.

Today the lead's guidance (`packages/skills/packs/runcastle/skills/feature/SKILL.md`, rule 8) only says to get the checks green before ready. Nothing says how often to run them, or how to wait.

This feature puts two rules into the guidance that leads and workers read, so both hold for every project runcastle is used on.

## Decided with the human

1. **The rule for tests**, in these words, agreed on 2026-12-17 ("go with your recommendation"):
   "While building, run the typecheck and only the tests for what you changed. Run the project's full checks once, before the review, and again only after a fix that changed code."
2. **The rule for waiting**, in these words, agreed on 2026-12-17 ("go with your recommendation"):
   "Never sleep for a fixed time. Wait with a command that returns the moment the thing finishes, checking every few seconds, with a time limit. When you wait for a worker, end your turn: its hand-back wakes you."
3. **Who it reaches:** leads and workers, on every project.
4. **One feature for both rules, started now**, at Result only: the human sees the finished text before it merges.

## Understood

- The human settled the tests rule once before, for the retired ticket agents, in `docs/features/tickets-stop-repeating-checks-and-tests-earn-their-place/brief.md`: "Ticket agents check only what they touched", with the full checks run once at the end. It was lost when workers replaced tickets. This restores it.
- The project's standing principle is "Rules, not procedures": sharpen an existing rule before adding a paragraph or a mechanism. The lead's rules 7 and 8 and `references/workers.md` are the likely homes. The wording above is the human's agreed meaning; fit it to the surrounding text without changing what it says.
- A worker reads its own guidance, not the lead's skill. Find where a worker's standing instructions come from and make sure both rules reach it.
- The Review worker runs the project's checks itself, and "Reviews skip repeat work" already lets it skip them when the lead passed them. Leave that as it is.

## Must not swallow

- No new machinery: no tool, no timer, no guard that blocks a sleep or counts test runs. This is guidance text only.
- Not making runcastle's own test suite faster. That is a separate piece of work.
- Not the time features spend waiting for the human (designs, ready-to-test). That was measured too and is a separate question.
- Not the review's own checks or its drive.

## Open

- Whether a worker in its own folder still runs the full checks before the lead lands it (`references/workers.md`, "Landing and dropping"), or whether the lead's one full run before the review covers it. Decide it, and list it under "Decided without you".

## Ordering

Nothing must merge before it, and nothing waits on it.

Involve me in: Result only
