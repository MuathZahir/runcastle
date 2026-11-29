## Purpose

Taken into the epic "Pre-Launch Polish" on 2026-11-29 at the human's word ("Run the \"Yours to start\" features yourself"), from the draft `fix-tests-failing-on-main`, which belongs to no epic. Its brief, unchanged:

Found while checking the-design-server-picks-a-free-port (2026-11-23). On a clean main checkout these fail when run alone too: restart-carry-on.test.ts ("leaves a human Stop and an archive stopped by them, and wakes neither"), workers-recovery.test.ts ("a stalled turn" cases: past the ceiling; agent ignores the cancel; sometimes the silence-bound one), and apps/web chat-typing-renders.test.tsx ("redraws no message for a key...").

Find whether the code or the tests are wrong and fix that.

## Since then

About twenty features merged into main after 2026-11-23. Run the whole suite first and fix what fails on main today, which may be more or fewer than the list above. Say in the review package which were the code's fault and which the tests'.

## Must not swallow

Any behaviour change to restarts, stalled-turn recovery or chat rendering beyond what the failing tests pin. If a test fails because the code is wrong in a way that changes behaviour the human would notice, stop and say so instead of merging.

Involve me in: Nothing
