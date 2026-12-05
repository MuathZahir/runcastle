## Purpose
The human changed a feature's "Involve me in" level to Nothing. The notice row showed in the lead's chat, but the lead said later it had never been told and was still working at Everything.

A screenshot of the problem is at .runcastle-attachments/pnote_H9gBJQ9UFoxv.png in your workspace — Read it before starting.

## The human's words (note)
"Agent not informed that the feature \"Involve me\" level changed even though I see the notification in the chat.."

## Understood
- The level change writes the notice and then sends the lead a line marked as news, in the background (`packages/server/src/services/involvement.ts`, `tellLead`). The notice is written even when the line never reaches the agent.

- What happened (the larger-print-in-the-doctor-pdf chat, 2026-12-04): the lead was mid-turn, building. The level line is news, and news is held for the lead's next prompt and never enters a running turn. The lead worked about two more minutes at Everything, asked the human a question and waited. The held line reached it only stuck ahead of the human's reply, so "this message is the first notice" was true. The line was late, not lost.
- An idle lead is not hurt by the hold: it does nothing until its next prompt, and the line rides that prompt. A lead already waiting on an answer or on a test drive is woken today (the two special cases in `tellLead`).
- Holding runcastle's own lines out of a running turn was a decision of `epic-messages-reach-a-busy-agent-at-once` (its decision 3: only the epic's messages are steered into a running turn).

## Decisions
- **A level change goes straight into a busy lead's running turn** (human, 2026-12-05: "Yes"). A runtime that cannot take a line mid-turn gets it as soon as the turn ends. An idle lead still gets it with its next prompt. Every other runcastle line still waits for the turn's end, so this narrows `epic-messages-reach-a-busy-agent-at-once` decision 3 for this one line.

## Review summary

- Shipped: 2026-12-05
- 5 commits · 7 files

### Review · gates review

- Outcome: dropped

- **The activity event still records a steered level line as "held"** (observation, low) — open
