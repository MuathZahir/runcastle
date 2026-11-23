# Creating a feature starts it or parks it

## Purpose

When an orchestrator creates a feature without `draft: true`, runcastle cuts the branch and marks the feature active, but its lead does not launch. It waits for a Start press, which comes from `a-new-feature-waits-for-start`, meant for features the human clicks open. The orchestrator must call `start_feature` as a second step, and it forgets. On 2026-11-23 the orchestrator created `the-agent-s-progress-updates-stay-in-view` after the human's yes, and the human found it sitting there with no lead. The same probably happened in another chat after "Sounds good. Go for it. (Not two at a time, create them all)".

Two pieces of wording push the orchestrator wrong:
- The tool `create_feature` (`packages/server/src/mcp/server.ts`, around line 3010) says it creates a feature "started or parked (`draft: true`). Opens no terminal". "Started" reads as if the lead runs.
- The orchestrator skill's rule 7 (`packages/skills/packs/runcastle/skills/project/SKILL.md`) says "creating a feature sets nothing working". It is meant to stop "plan these" from becoming "build them", but it also nudges the orchestrator to stop after creating.

## Decided with the human

- **Creating either starts or parks, and nothing in between.** A non-draft `create_feature` from an orchestrator launches the feature's lead, as `start_feature` does today. The lead then acts by its level, so at Everything it asks the human first. Anything not meant to start yet is created as a draft (up next or backlog), and nothing launches.
- **The choice comes from the cut the human agreed.** Each feature in a proposed cut is "start now", "up next" or "backlog", and the human's yes to the cut covers it. When the human's words are unclear (for example "create these"), the orchestrator asks "start them now, or park them?" before creating anything.
- The human accepted the cost that "create them all" starts all those leads at once.
- Fix the wording to match: the tool description and the skill's rule 7 (keep its point that "plan these" is not "build them", which drafts now serve).
- Level: Result only.

## Understood

- `a-new-feature-waits-for-start` stays for the human's own path. A feature the human creates in the app still waits for their Start press. This changes only the orchestrator's create.
- `start_feature` stays for starting a draft, or relaunching a started feature whose lead is not running.
- A started feature should launch only once the orchestrator's commits can land, as `start_feature` already ensures. Keep its refusals (an unmerged dependency, commits that cannot land) visible in the create result.

## Open

- Whether feature sessions, which may only park drafts, need any change (probably not).
- Whether the create result should report that the lead launched (for example its session id, as `start_feature` returns).

## Must not swallow

- No change to how drafts start by themselves when their dependency merges.
- No change to the human's Start button.

## Ordering

Nothing must merge first, and nothing waits on it. It edits the orchestrator skill. The running feature `the-agent-s-progress-updates-stay-in-view` should not touch that file, so they should not collide.

Involve me in: Result only

## Decisions

### 1. Creating either starts or parks
**Decision:** A non-draft `create_feature` from an orchestrator launches the feature's lead, as `start_feature` does, and the lead acts by its level. Anything not meant to start yet is created as a draft (up next or backlog). The human accepted that "create them all" starts all those leads at once.
**Why:** A feature that is active with nobody on it is the bug; the orchestrator forgets the second step.

### 2. The cut says start now, up next or backlog
**Decision:** Each feature in a proposed cut is "start now", "up next" or "backlog", and the human's yes to the cut covers it. When their words are unclear ("create these"), the orchestrator asks "start them now, or park them?" before creating anything. The tool description and the orchestrator skill's rule 7 are reworded to match; rule 7 keeps "plan these is not build them", which drafts now serve.
**Why:** The human's choice, from the brief.

### 3. Feature chats need no change
**Decision:** Feature chats and workers still may only park drafts; nothing about them changes.
**Why:** They never reach the non-draft path, so there is nothing to fix there. Considered: letting them start features, which would make a grill an orchestrator.
**Decided without you.**

### 4. The create result says the lead launched
**Decision:** A non-draft create answers with the lead's chat id and whether it asks first or plans alone, the same two fields `start_feature` returns.
**Why:** The orchestrator can then tell the human the lead is on it, and link its chat. Considered: returning only the feature, which leaves the orchestrator guessing.
**Decided without you.**

### 5. Commits that cannot land refuse the whole create
**Decision:** Before cutting the branch, the create lands the orchestrator's own commits on the base branch, as `start_feature` does. If they cannot land (your checkout is on another branch, or they conflict), nothing is created and the refusal gives the reason, suggesting `draft: true` to park it meanwhile. If the lead itself fails to launch after the feature is made, the error says the feature exists and `start_feature` relaunches it.
**Why:** No half-made feature: it is either started with a lead or not there at all. Considered: creating it as a draft automatically, which would quietly turn a "start now" into a park.
**Decided without you.**

## Build notes

The orchestrator's create (`toolCreateFeature`) gains the start's tail: for a project session and no `draft`, land the orchestrator's commits first, create, then launch the lead through the same helper `start_feature` and the up-next start use. It runs as the orchestrator, so every event keeps that actor. The launch takes the same test option as `start_feature` so tests do not spawn a terminal.

The human's own create in the app, the Start button, drafts that start by themselves, and feature chats' parking are untouched. `start_feature` stays for drafts and for relaunching a started feature whose lead is not running.

Tests live in the server's MCP tool tests: the existing "launches nothing" create test flips to "launches the lead", plus a landing-refusal case that leaves no feature behind. Other tests that create non-draft features pass the no-spawn option.

Wording: the create tool's description, the orchestrator skill's rules 6 and 7, and the code comments that said creating launches nothing.

Left out: the stale refusal message that lists the orchestrator's tools and says "tell the human to open its terminal" (offered as backlog, not fixed here).

## Review summary

- Shipped: 2026-11-23
- 6 commits · 7 files

### Review · gates review

- Outcome: dropped

- **Orchestrator skill rule 3 still says a yes to a cut covers nothing inside it, contradicting decision 2** (defect, low) — fixed: Rule 3 now says a yes to a cut or message covers nothing inside it but each feature's start (db6f13fe, after 4976f045).
- **Create's land-and-launch tail copies start_feature instead of sharing it** (observation, low) — open
- **No test covers "created but the lead failed to launch", whose message tells the orchestrator not to re-create** (observation, low) — open
- **A non-draft create lands the orchestrator's commits before checking its input** (observation, low) — open
- **The size-budget trim cut unrelated skill guidance: level ids and the "never guess a link" warning** (observation, low) — open
