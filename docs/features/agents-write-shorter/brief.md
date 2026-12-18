## Purpose

The human finds what runcastle's agents write too long and hard to read, and misses what matters in it. They said: "This might be due to the verbosity of AI and how unreadable what it says can be. I have used Gemini Neon recently, and it's been amazing when it comes to this, since it speaks in a very understandable way and is usually a lot more concise. I would like to somehow make Runcastle also this concise."

This feature sharpens the writing rules every runcastle agent gets, for every runcastle user.

## Decided with the human

- **Soft rules, no hard cap.** Offered a hard line cap like Gemini's tool, caveman style, or sharper wording of today's rules, they answered: "Keep soft rules." So: only sharpen the wording.
- **Sources they pointed at:** popular skills on the internet and their own, "Bro and One Line".
- **Who it is for:** the human reading any runcastle agent: the orchestrator, a feature's lead, a worker.
- **They approve the exact wording.** This changes how every agent talks to them, so the level is Everything.

## Understood

- The rules live in two places today: the "How to talk to the human" section every session gets (`renderSessionPrompt` in `packages/server/src/launcher/artifacts.ts`), and rule 4 of the lead's and the orchestrator's skills in `packages/skills/packs/runcastle/skills/`. They say "Condense" and "plain words" with nothing concrete behind them.
- The human's own rules file (`~/.claude/rules/plain-speech.md`) and their Bro skill (`~/.claude/skills/bro/SKILL.md`) are concrete: start with the answer, say each thing once, no label-and-colon openers, say what a thing does before its name, keep exact names and numbers, shorter than the first try. Their One Line skill: say the answer itself, not a description of the answer. These are their personal files; other runcastle users do not have them, so what works must live in runcastle.
- Gemini's command-line tool is open source. Its instructions: no opening or closing filler, do not repeat yourself after a final synthesis, no summary after a change unless asked. Its "fewer than 3 lines" cap is the part the human turned down.
- Tests of the popular caveman skill found a six-line rule did as well as the full skill, and dropping articles added little over a plain "be concise". Long rule files get ignored, and style rules fade in long sessions.
- An earlier feature, `skills-become-short-rules`, cut the skills to about ten short rules each and kept "plain words" as one of the most important. Keep the rules short; sharpen, do not add a page.

## Decisions

- **The wording** (approved 2026-12-18, "Yes, use this wording"): the nine-line "How to write" section now in `writingSection()` in `packages/server/src/launcher/artifacts.ts`.
- **Every agent gets it** (2026-12-18): orchestrator, lead, Q&A, workers and review, through one copy in every session's briefing.
- **Rules only for now** (2026-12-18): nothing repeats the rules late in a long chat; add a reminder later only if replies drift.

## Build notes

- One copy: `renderSessionPrompt` ends every session's briefing with the writing section. The lead's and orchestrator's rule 4 drop "Condense … conclusion first" and point at it, keeping their own lines (terms, playback).
- Workers keep their senior-advisor section; its "Condense" bullet goes, since the writing section covers it; "Give the conclusion, not the search" stays, as it says more than the writing rules do.

## Must not swallow

- The finished-feature summary and how decisions are marked and shown. That is the sibling feature "A finished feature tells you what matters in one summary".
- A hard length cap, or caveman-style broken grammar.
- Editing the human's personal rules or skills.
- Changes to screens.

## Ordering

Nothing must merge before it. The sibling runs beside it and edits the same skill pack: it owns the rules about decisions and the finished-feature summary; this feature owns the general writing rules.

Involve me in: Everything

## Review summary

- Shipped: 2026-12-18
- 3 commits · 5 files

### Review · gates review

- Outcome: handed-back

- **Orchestrator lost "say what a thing does for them, not its name"; the new rule invites code names** (defect, low) — fixed: bf843b9f restores "Say what a thing does for them, not its name" in the orchestrator's rule 4.
- **Workers still carry the "conclusion" bullet the build notes say was removed** (observation, low) — open
