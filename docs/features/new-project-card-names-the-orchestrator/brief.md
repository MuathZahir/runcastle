## Purpose

Last wording left over from "One lasting orchestrator chat" (`docs/features/one-lasting-orchestrator-chat/brief.md`, ADR-0027). A new user's first screen names the wrong agent.

## Decided with the human

Asked on 2026-12-31 whether to start a small feature for the first two fixes below and let it merge itself into the epic, the human answered: "Yes, and let it merge itself".

- **The card a new project opens on** says "The first epic reads the repo, …", and for an empty repo "The first epic starts by asking …". The orchestrator does this now, so both name the orchestrator.
- **On the phone, the line about a picked branch is cut off** ("You picked dev f…"). It should be readable in full.
- **Who:** every runcastle user.

The human was then told, before answering, that the same feature would fix the glossary: one entry for the lasting orchestrator and one for epics.

## Understood (from reading the code)

- The card is `apps/web/src/components/project/StartTheProject.tsx`, about lines 80-86. The word is wrapped in `<Term id="orchestrator">`.
- `apps/web/src/lib/glossary.ts:131` has the id `orchestrator` with the term "Epic" and an epic's explanation. It is the glossary's only definition of an epic. Give epics their own entry, checked against how they work now (charter decisions 6 and 18), and rewrite the orchestrator's for the one lasting chat (charter decision 16).
- `apps/web/test/glossary.test.ts:17` and `apps/web/test/glossary-dialog.test.tsx:37` pin the old entry.
- The branch line shares its row in the chat with "What the agent read", which is why it is cut short.

## Must not swallow

- Any redesign of the card, the glossary or the chat's rows.
- The README, the site and the charter.

## Testing

Drives of runcastle start from the installed version; hand-start this branch's server on a scratch data folder to see it. The scenario `orchestrator/branch-not-picked` reaches the branch line.

## Ordering

Waits on nothing, and nothing waits on it.

Involve me in: Nothing
