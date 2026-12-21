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
