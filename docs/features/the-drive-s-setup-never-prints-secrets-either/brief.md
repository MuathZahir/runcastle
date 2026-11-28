## Purpose

"Worker folder setup works on Windows and never prints secrets" (merged 2026-11-28, merge commit 6f6f5683) stopped a worker's failed setup from printing the setup command, which can hold API keys. Its review left one finding open, medium: the test drive's own setup still prints its command text on failure. That is the same leak by another road.

## Decided with the human (2026-11-28)

The human agreed, for the worker's setup: a failed setup never prints secrets, on any system. The command's text is left out of the error; the tail of its output is kept, with anything that looks like `KEY=value` or a token masked. This feature applies the same rule to the drive's setup.

- Reuse what that feature built (the masking and the message shape); do not write a second version.
- Check every place the drive's failure text goes: the event, the drive panel, an agent's tool result, the logs.
- While there, look for any other place that prints a project's configured command on failure (dev server start, scenario scripts, checks) and treat it the same. List what you found and changed in the review package.

## Must not swallow

- How the drive starts or what its setup does.
- The Windows shell choice, already shipped.

Involve me in: Result only
