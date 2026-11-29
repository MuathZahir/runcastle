## Purpose

On 2026-11-28 the orchestrator of the runcastle project received a message from a session named "names-and-documents", working in another project (credits, organizations, a `master` branch). It listed terms to add to "CONTEXT.md" and said it would merge master "once you tell me these are committed". Nothing was committed; the orchestrator told it it had the wrong project, and that session was left waiting on an answer that cannot come.

## What is known

- The message arrived as `<cross-session-message from="uds:/tmp/cc-socks/3377542.sock" from-name="names-and-documents-d4" from-mode="bypass">`. That is Claude Code's own session-to-session messaging (its `SendMessage` and `ListAgents` tools, which list every Claude session on the machine), not a runcastle tool. So the sender picked a session from that list, most likely by a name that looked like "the orchestrator", and it was another project's.
- Runcastle's own way for a lead to reach its epic is a tool call on runcastle's MCP server (CONTEXT.md decision 17), which cannot cross projects.
- Not verified: which kind of session the sender was (a lead or a worker), and why it did not use runcastle's tool. Find the session and read its transcript before deciding the fix.

## Decided with the human (2026-11-29)

The human said to create this fix and complete it. The outcome they want: a runcastle agent's message never lands in another project's chat.

The epic's recommendation, yours to check against the code: runcastle sessions do not get the CLI's cross-session tools at all (denied in the per-session settings runcastle already writes, `packages/server/src/launcher/artifacts.ts`), since everything a runcastle agent may say to another agent goes through runcastle's tools. If denying them breaks something an agent needs (its own in-reply subagents must keep working), deny only the cross-session reach, and add one line to the skills saying how to reach the epic.

## What done looks like

- A lead and a worker cannot list or message Claude sessions outside their own conversation's subagents.
- Whatever the sender was trying to do (ask the orchestrator to write CONTEXT.md, which only the orchestrator may) has a working road in runcastle's own tools; if it does not, say so in the review package rather than build a new one here.
- Tests pin the settings a session is launched with.

## Must not swallow

- New agent-to-agent machinery.

Involve me in: Result only
