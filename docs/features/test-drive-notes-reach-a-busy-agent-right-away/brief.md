## Purpose

Taken into the epic "Pre-Launch Polish" on 2026-11-29 at the human's word, from the draft `test-drive-notes-reach-a-busy-agent-at-once`, which belongs to no epic. Its brief, unchanged:

Parked from epic-messages-reach-a-busy-agent-at-once (its decision 3). Drive notes are the human's own words, but they reach the lead through the same lead-delivery path as runcastle's notices and so queue behind a running turn. That feature added a `steer` flag to lead delivery that only the epic's send_to_feature sets; this one would decide whether test-drive notes set it too. Check first whether queueing them is deliberate (for example, notes batched for the drive's end).

## Not decided

Whether a note should interrupt a running turn is the human's call, and nobody has asked them. Find out how notes are delivered today, then ask them one plain question with your recommendation: each note at once, or all of a drive's notes together. They often jot several notes in a row during one drive.

## Must not swallow

How runcastle's own notices (handbacks, news, restarts) are delivered.

Involve me in: Everything

## Decisions

### 1. "Send to agent" puts the drive notes into the agent's running turn right away
**Decision:** When the human clicks "Send to agent" (or "Stop and send") while the agent is mid-turn, the batch of notes goes into that running turn, as the human's typing in the chat does, and the chat shows the "Sent into the running turn" line under it. Notes still travel only when the human clicks, as one batch per click (`the-feature-lead-runs-rounds` decision 18, unchanged). Runcastle's own notices keep waiting for the turn to end.
**Why:** The click already chooses when the notes go; making them wait again for the turn's end only leaves them unseen, sometimes for many minutes. Queueing them was never decided, only left out of `epic-messages-reach-a-busy-agent-at-once`. Chosen over keeping them queued to the turn's end.

## Build notes

The notes send already goes through the one lead-delivery path; it now sets the same steer flag the epic's messages use. Like a typed message, it still waits out a compaction and the usage limit, and a runtime that cannot steer queues it as before. The chat's plain runcastle line gains the existing "Sent into the running turn" label when its prompt was steered. Tested at the lead-delivery seam with the fake agent: a send during a running turn reaches that turn, a runcastle notice in the same turn still waits.

## Review summary

- Shipped: 2026-11-29
- 4 commits · 7 files

### Review · drive review

- Outcome: dropped

- **A runcastle notice kept by an earlier failed delivery rides into the running turn with the steered drive notes** (observation, low) — open
