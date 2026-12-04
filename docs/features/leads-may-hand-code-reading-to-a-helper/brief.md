## Purpose

The Efficiency Audit epic (2026-12-04) found feature leads are ~60% of all spend. They run hundreds of turns, filling from ~27k to ~168k context, compacting, and filling again. Measured in 15 recent leads just before compaction: ~38% of the context is the lead reading source files through the shell (`cat`, `sed -n`, about 100 shell calls per session) and writing files through it; no single item is large. The lead skill itself asks for no big reads. Every turn re-reads all of it, so each file a lead reads itself costs again on every later turn until the next compaction.

## Decided with the human

- "Leads should use subagents to efficiently manage context. But don't make it a requirement. Just suggest it."
- So: a short suggestion in the lead's skill (`packages/skills/packs/runcastle/skills/feature/SKILL.md`, or the reference page where reading code fits) that long code reading — exploring unfamiliar areas, sweeping many files — can go to a cheaper subagent (Claude Code: Agent tool with `model: "sonnet"`; Codex: `spawn_agent` with a smaller model), keeping only its conclusions. The orchestrator skill already has a similar rule ("Guard your context") to borrow wording from.

## Must not swallow

- Not a rule or a requirement; no machinery, no counting, no hooks. A lead that needs to see code itself still reads it.
- Don't change how leads hand work to workers or build small things themselves.
- Keep the skill within its size budget (see recent commit "keep both skills within their size budget"): sharpen or replace an existing line rather than add a paragraph, per the charter's "Rules, not procedures".

## Understood

- Builders are a separate feature ("Workers compact like leads"); this one is only the lead's guidance.

## Open

- Nothing for the human.

## Ordering

Nothing before it. Sibling "Reviews skip repeat work" edits the Review worker's assignments under `packages/skills/review/`, not the lead's skill.

Involve me in: Result only

## Build notes

- Rule 7 keeps its old firm clause (screenshot loops and drives go to subagents on a model the human's notes fit) and adds "long code reading may go to a cheaper one, keeping just its conclusions". Bytes were found by tightening wording in rules 1, 4, 9, 10, the link line and the Pages intro; SKILL.md is exactly 6,000 bytes. Run the size test with RUNCASTLE_* env unset, or it reads the installed skill.

## Review summary

- Shipped: 2026-12-04
- 3 commits · 2 files

### Review · gates review

- Outcome: dropped

- **Rule 7 also makes screenshot loops and drives optional to delegate, not just code reading** (defect, medium) — fixed: 163ffc02 restores the firm clause; only long code reading is "may".
- **Rule 7 drops "each on a model the human's notes fit", replacing it with "cheaper"** (defect, medium) — fixed: 163ffc02 restores "each on a model the human's notes fit".
- **Rule 7 drops "commits" from "trust the commits and diff over its summary"** (defect, low) — fixed: 163ffc02 restores "trust the commits and diff".
- **Lead skill is at 5,997 of its 6,000-byte budget, and omits the tool hints the orchestrator rule has** (observation, low) — open
