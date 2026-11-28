## Purpose

Two features stopped failed setups and drives from printing a project's configured commands, which can hold API keys ("Worker folder setup works on Windows and never prints secrets", merge commit 6f6f5683; "The drive's setup never prints secrets either", merge commit eb05e88d). The second one's review left two findings open, and they are the last places the same leak remains:

- Saving a command setting writes its full text, keys and all, into the event log (medium).
- Events written by drives before that change still carry command text (low).

## Decided with the human (2026-11-28)

The rule the human agreed for this whole thread: a project's command text, and anything that looks like a key in it, is never printed where an agent, the UI or an export can read it. A command is named by its setting, never by its text.

- A settings-change event says which setting changed, not its value, for every setting that holds a command. Check what the settings page and any history view show from these events and keep them useful (for example "Setup command changed").
- One step at upgrade masks the command text in events already stored, with the masking those features built. It changes old events in place and cannot be undone; say so, with the count, in the review package. Do not delete events.
- Reuse the shared masking. Do not write another.
- Finish by searching once more for any remaining writer of command text (events, logs, tool results, exports), and list what you checked.

## Must not swallow

- How settings are stored. The setting itself keeps its real value; only what is written about it changes.

Involve me in: Result only
