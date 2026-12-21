## Purpose

In an audit of a real epic (the "Targeted Ads" epic in the qisuite project), the Claude Code login hit its time limit at 16:40 and nothing ran until the human typed "Continue" at 07:06 the next day: 867 of the epic's 1,390 minutes. Runcastle already raises one "needs you" when a project has open features and nothing has run for ten minutes (`docs/features/runcastle-says-when-nothing-is-running/brief.md`). During a login failure that alert stays silent. This feature closes that gap and nothing more.

## Must not swallow

The human answered "Keep as is" on login expiry, then "Fix the gap" on this one point. So:
- no setting for a long-lived token, and nothing that reads `CLAUDE_CODE_OAUTH_TOKEN` or `~/.runcastle/.env`;
- no new alert, no immediate ping, no timed retry or wake-up;
- no fallback to another runtime or login;
- the rule that a held queue lifts when the human next writes stays.

## Decided with the human

- "Fix the gap": held workers no longer count as running, so the existing alert fires after ten minutes and says the login failed. Nothing else changes.

## Understood

- The alert lives in `packages/server/src/services/quiet-watch.ts` and `packages/core/src/quiet.ts`. A queued worker counts as running (about `quiet-watch.ts:103`), so workers held after an account error suppress the alert. The reasons it can state today have none for a login failure or a held queue.
- The error text from the audit was: "Failed to authenticate: this login reached its time limit and cannot be renewed. Run claude auth login … or use claude setup-token and set CLAUDE_CODE_OAUTH_TOKEN for unattended jobs". The classifier (`classifyAgentError` in `packages/server/src/services/agent-errors.ts`) matches `authentication` but not "authenticate", so this text is likely classed as fatal, or as transient when it carries an "API Error" prefix, and the queue is not held at all. Recognise it as the account class so the alert can name it.
- A lead whose login fails has no classifier: its error turn is recorded in `packages/server/src/threads/host.ts` and it goes idle. The alert must be able to say "the login failed" for that case too, since in the audit the lead failed 15 seconds after the worker.
- The hold is `holdQueue` in `packages/server/src/workers/service.ts` with `services/account-holds.ts`; the sidebar already reads "held".
- Done when: a simulated login failure with nobody present, for a worker and for a lead, produces the existing alert after its ten minutes, and its text says the login failed and how to sign in again.

## Open

- The alert's exact wording for this reason. Decide and list under "Decided without you".

## Ordering

Waits on nothing; nothing waits on it. It changes server machinery, so live chats only get it after the next publish and reinstall.

Involve me in: Result only

## Decisions

### 1. Fix the gap
**Decision:** Held workers no longer count as running, so the existing alert fires after ten minutes and says the login failed. Nothing else changes.
**Why:** The human's answer, "Fix the gap".

### 2. The alert's words for a login failure
**Decision:** The feature's part of the alert reads `the login failed; sign in again with "claude auth login", then write in its chat` (`"codex login"` for a Codex chat). A whole alert: "Nothing is running: 1 feature stopped. Targeted Ads: the login failed; sign in again with "claude auth login", then write in its chat."
**Why:** It says what stopped and the two moves that restart it: the sign-in, and the message that lifts the hold and wakes the lead. Chosen over quoting the CLI's own error, which also pushes `setup-token` and the long-lived token the human said no to.
**Decided without you.**

### 3. Other account errors get named too
**Decision:** A hold for an account error that is not a login (no credit, a CLI too old for the model) also stops counting as running, and the alert reads `stopped on an account error: <the error's first words>`.
**Why:** Decision 1 makes every held worker not running, so these stops raise the alert too; saying "stopped after its last turn" for them would hide the cause. Chosen over keeping only login holds out of "running", which would leave the same silent gap for the other account errors.
**Decided without you.**

### 4. A login failure is never "your move"
**Decision:** A lead whose last turn failed on the login raises the alert even when that turn answered the human's own message.
**Why:** The human may have written and walked away, and the failed reply is not something they will see. Chosen over the usual rule that a reply to the human leaves the next move with them; the usage-limit stop already works this way.
**Decided without you.**

## Build notes

The alert's rule (`packages/core/src/quiet.ts`) gains one reason, an account stop, that carries whether it was a login and which runtime. The watcher (`quiet-watch.ts`) stops counting a queued worker as running when its runtime is on hold. It gives the feature the account reason when a held worker of it waits, or when the lead's newest turn ended in an error the classifier calls account. The classifier learns the "Failed to authenticate … login reached its time limit" wording, and a small helper tells a login error from the other account errors. The usage-limit reason still comes first.

Tests sit at the existing seams: the classifier's table test, the core rule's wording test, and the watcher test, which gains a worker held after a login failure and a lead whose turn failed on one, each raising the alert after the quiet spell. No screen changes, so no design and no scenario: the alert is a "needs you" line on the orchestrator chat, which a drive would need a real expired login to reach.

Built by the lead alone; one gates review at the end.

## Review summary

- Shipped: 2026-12-21
- 3 commits · 8 files

### Review · gates review

- Outcome: dropped

- No findings
