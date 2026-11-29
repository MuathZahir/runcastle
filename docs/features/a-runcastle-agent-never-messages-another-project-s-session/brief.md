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

## Decisions

Check first: 2, 3

### 1. The outcome
**Decision:** A runcastle agent's message never lands in another project's chat. Every runcastle session (lead, worker, review, orchestrator, every other kind) is launched without the reach to list or message other Claude sessions on the machine.
**Why:** The human's words (2026-11-29). The sender, found and read: the "names-and-documents" feature lead of the other project. Its brief said "ask the orchestrator"; it loaded the CLI's `SendMessage`, called `ListAgents`, saw a peer session named "project-07" (runcastle's own orchestrator) and sent its CONTEXT.md terms there. It had runcastle's `hand_back` loaded at the same moment and used it correctly later.

### 2. Subagents can still be continued; other sessions cannot be messaged
**Decision:** `ListAgents` is denied outright. `SendMessage` stays, but a guard refuses it unless the address is one of this session's own subagents; a refused send tells the agent to reach its epic with runcastle's tools.
**Why:** Denying `SendMessage` outright also removes continuing a subagent (the same tool serves both, per Claude Code's docs), and leads do that: the sender itself sent its review subagent a follow-up. The guard checks the address against the session's own subagent files, so it fails closed: if Claude Code ever moves those files, continuing a subagent stops working, but no message leaves.
**Decided without you.** Alternative: deny `SendMessage` too, and accept that a lead spawns a fresh subagent instead of continuing one.

### 3. Runcastle sessions refuse messages from other sessions
**Decision:** Every runcastle session is also launched with Claude Code's `crossSessionInbound: "refuse"`, so a stray message from any session (a runcastle one on an older install, or the human's own plain Claude terminal) is dropped instead of landing in the chat.
**Why:** The incident landed in runcastle's orchestrator chat; blocking only the sending side leaves runcastle chats open to every non-runcastle sender. The cost: the human can no longer message a runcastle chat from a plain Claude terminal; they talk to it in runcastle.
**Decided without you.** Alternative: leave receiving as Claude Code decides it, and block only sending.

## Build notes

Every session's settings come from one builder (`renderSettings`), so the change sits there: `ListAgents` joins the deny list, `crossSessionInbound: "refuse"` is set, and a second `PreToolUse` entry matches `SendMessage`. Claude Code's docs confirm the deny takes the bare tool name and that `refuse` from the `--settings` file outranks user settings. Codex sessions have no such tools and are untouched. `SendToProject` is left alone: it sends work to a claude.ai Project and refuses unless the human ran `/send-to-project` in that turn.

The `SendMessage` guard runs inside the hook client itself, not on the server, so it still blocks when the server is down or slow (the server-side guards fail open by design). It allows a send only when the address names a file `agent-<to>.meta.json` in the session's own subagent folder, which sits beside the transcript (`<transcript without .jsonl>/subagents/`). Anything else is denied with a reason that names `hand_back`. It fails closed on a crash too. A hook that times out is the one way through (Claude Code then lets the tool run), so this hook gets 20 seconds instead of the usual 5. It runs only on a `SendMessage`, so the longer limit costs nothing elsewhere. One line at the end of every session's prompt (every kind, not only the lead) says the CLI's session messaging is off and names runcastle's tools as the road. It went there rather than into the feature skill, which sits exactly at its 6,000-byte budget.

Checked on the real Claude Code (2.1.332) with these settings: `ListAgents` drops out of the tool list, a `SendMessage` to "project-07" is refused with the guard's reason, and a `SendMessage` to the session's own subagent resumes it.

Tests: the settings test pins the new deny entry, the inbound setting and the second hook entry for every kind; the hook client's guard gets unit tests over a temp folder (own subagent allowed, a peer name, a `uds:` address, path tricks and a missing transcript all denied).

Left out, as the brief asks: a road for a lead to ask its epic to write CONTEXT.md. Today `hand_back` is scoped to "trouble that crosses features", and no skill names a road for a charter change. It is parked as a backlog draft and named in the review package.

## Review summary

- Shipped: 2026-11-29
- 6 commits · 5 files

### Review · gates review

- Outcome: dropped

- **The send guard fails closed on a crash, but a hook timeout or a bun that will not start likely lets the send through** (observation, low) — open
- **renderSettings' doc comment still says every hook's route event is a segment the client POSTs to; send-guard never POSTs** (defect, low) — fixed: 94701f0b: the comment now says send-guard is answered by the client and never posted.
- **Small tidy-ups: Codex prompts get a line about tools Codex lacks, and the guard's matcher, value and advice text are spread out** (observation, low) — open
- **The missing way to ask for a CONTEXT.md change must be named in the review package; nothing in the branch shows that yet** (observation, low) — open
- **origin/main is a week behind local main, so the review read the diff against local main** (observation, low) — open
