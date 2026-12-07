## Purpose

The human is about to market runcastle in public and wants a set of short demo clips ready for launch. "A recorder for demo clips" builds the recorder, its skill and the first clip (answering questions while the agent keeps working). This feature records the rest with that recorder, after the human has settled its look.

## Must not swallow

- Changes to the recorder's look (cursor, zoom, tall layout). That was settled with the human in the recorder feature. If a clip needs something the recorder cannot do, say so and ask.
- Changes to the app to make it film better.
- Posting anything anywhere. Bundles are files on the human's machine.
- Voice-over, music or sound.

## Decided with the human

- **The cut:** "One clip first, five after". These are the five after.
- **Where it lives:** bundles go in `marketing/posts/<slug>/`, which is kept out of git ("Tool in the repo, bundles untracked"). Anything the clips need that is code (seeded pages, storyboards) is committed beside the recorder.
- **Who sees it:** the human, who posts the clips.

## From the brief the human brought (not yet decided)

The five clips an agent proposed; the human has not gone through them one by one:
- `02-test-drive-scenarios`: watching the review package, then clicking a scenario such as "0 credits left" to test-drive that exact state.
- `03-involve-me-in`: changing the "Involve me in" level (Everything, Result only, Nothing) and the "Decided without you" list.
- `04-design-mode`: iterating on a screen in the real frontend dev server without starting the backend.
- `05-ctrl-j-triage`: pressing Ctrl+J to jot a bug with a screenshot, then the orchestrator sorting notes into features and epics.
- `06-phone-tailscale`: pairing a phone with the QR code and approving a design or answering a question from it.

## Understood

- Read the recorder feature's brief and its skill first (`docs/features/a-recorder-for-demo-clips/`): they hold the look the human approved and how a clip is made.
- The phone clip is the riskiest: it needs the phone screens filmed at a phone's size, and the pairing shown without a real device. Say early if the recorder cannot do it.
- Check what each screen really does on your branch before storyboarding it. The list above was written from memory.

## Open

- Whether all five are wanted, and in what order. Ask the human before recording.

## Ordering

Starts by itself when "A recorder for demo clips" merges.

Involve me in: Designs and result
