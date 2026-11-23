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
