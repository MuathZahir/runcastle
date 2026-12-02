## Purpose

An epic's agent forgets features that other agents parked in it. In the App Speed epic (2026-12-01 and 12-02) this happened three times: two leads parked a follow-up feature in the epic, the epic's agent never heard, and it offered Complete with three features unbuilt. Later it offered to create a feature that a lead had already parked. The human says they have seen this in other epics too.

## Decided with the human (2026-12-02)

- What: the epic's agent is given its parked (draft) features at the moments it acts on them. The human asked why the agent forgot, heard the three gaps below, and said "yes, create the feature".
- Where: the messages and tool answers runcastle gives an epic's agent. No screen changes.
- Who: every epic's agent, for every runcastle user.
- The three changes agreed:
  1. The merge news an epic receives lists the epic's parked features as well as the ones in progress.
  2. The offer to Complete (`offer_close_epic`) tells the agent which of the epic's features are not built yet, so it sees them at that moment.
  3. The epic is told when a lead parks a feature in it.

## Understood (read from the code — verify)

- Merge news is built in `describeMerge` (`packages/server/src/services/orchestrator-notify.ts:120-150`). It lists `merge.siblings` under "In progress in this epic:", and says "Nothing of this epic is in progress, so there is nothing to check." (`NOTHING_TO_CHECK`, line 81) when that list is empty. Drafts are not in it, so the message reads as "all done" while drafts remain.
- `offerCloseEpic` (`packages/server/src/services/epic-close.ts:~221`) refuses only while the epic is completed or a feature is in progress (`offerBlocked`). It says nothing about drafts. The tool is registered in `packages/server/src/mcp/orchestrator-tools.ts:~395`.
- A lead creates a parked feature with its own `create_feature`; the result lands in the lead's epic. Nothing is sent to the epic's agent then.
- `get_project_context` already marks such features "this epic's" in its feature index, so the fact exists; the agent just is not handed it when it matters.
- Charter rule 17: agents talk by tool call, never by mechanical pings, with one exception (a merge is told to the epic). Change 3 adds a message with no agent's judgement behind it, so it needs care.

## Open (the lead decides, and lists it under "Decided without you")

- For change 2: whether the offer is refused while drafts exist, or allowed with the drafts named in the answer. The human may truly want to complete an epic and leave a draft behind, so a hard refusal may be wrong. The orchestrator's lean: allow, and name them.
- For change 3: a separate message to the epic when a feature is parked in it, or only the list in the next merge news and in the Complete offer. If 1 and 2 already close the gap, 3 may be dropped to respect charter rule 17; say so if you drop it.
- Whether the orchestrator's skill needs a line about this. Prefer none if the machinery covers it.

## Must not swallow

- Any change to what Complete or "Merge to main" does for the human.
- The Complete card's look or wording on screen.
- Moving a draft between epics, or what happens to drafts when an epic closes.

## Ordering

Independent. It was created by the App Speed epic's agent, so it belongs to that epic, though it is not speed work.

Involve me in: Result only
