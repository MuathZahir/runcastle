## Purpose

Taken into the epic "Pre-Launch Polish" on 2026-11-29 at the human's word, from the draft `a-lead-s-message-wakes-an-idle-worker`, which belongs to no epic. Its brief, unchanged:

Seen in a-faster-web-app on 2026-11-16. The "Lag-free typing" worker asked a question (allow a Chrome install, or hand back without numbers) and went idle. The lead answered with message_worker. The answer showed in the worker's chat as a "Runcastle" note, but the worker did not start a new turn. It sat idle until the human typed "Why are you stuck?" into the worker's chat, which woke it.

Expected: a lead's message to an idle worker (especially one marked "needs you") starts its next turn, the same as a human's message does.

Not verified at the code level; start by reading how message_worker delivers to an idle worker versus a working one.

## Since then

Workers changed a great deal after 2026-11-16 (they run on the host in the feature's folder; a worker whose turn ends with no handback is nudged once, then shows "stalled"). First check whether the bug still happens. If a later feature already fixed it, add a test that pins it and say so.

## Must not swallow

Anything else about worker lifecycles. When a worker wakes is a rule the human cares about: fix only the case above, and if the fix needs a wider change to wake rules, stop and ask them.

Involve me in: Result only
