# Runcastle

An opinionated programming system layered on coding-agent CLIs (Claude Code, Codex) — the IDE to their text editor. It makes feature work concrete: every feature has a lead agent that holds its whole context, the work it hands out runs as **workers** the human can step into at any time, and the human makes every decision about what they get.

**The core loop:** you and a feature's lead settle what it should be → the lead builds it, itself or with workers → a review sized to the change checks it → you test-drive and merge. The human decides as much as the feature's level asks; agents build. Many features run this loop in parallel, and the orchestrator cuts the project's work into features and follows them.

## Lineage

- **Matt Pocock's skills** (`~/.claude/skills`) — the methodology source: grilling, to-spec, implement, tdd, code-review, wayfinder, handoff. We fork and adapt, not depend.

## Locked decisions

1. **Audience: dogfood-first, product bones.** Dogfooded on real daily work. Core abstractions (thread store, workers, skill packs) are designed so a public product can grow out of it. No auth/onboarding until it survives real use.

2. **Form factor: local web app.** A Bun server on the user's machine owns the agent threads, workers, and the project's records; the browser UI at localhost is the IDE surface, on a phone too. Tauri-wrappable later.

3. **Agent conversations are runcastle's own.** Every conversation — the orchestrator, a feature's lead, a worker — is an ACP session the server owns, running the human's installed CLI through its official adapter, and runcastle renders it (ADR-0015). Processes are lazy: they start when the human begins typing in a chat, or on a prompt, and stop when idle (`the-agent-is-ready-when-you-send`, 2026-12-23). Terminals remain only for program output (dev servers, the design server, settings flows).

4. **Context injection toolkit**, passed through the adapter's session options:
   - `--settings` → per-session hooks and guards without touching user config. The PreToolUse guards and the UserPromptSubmit status line remain; liveness and turn state come from ACP, not hooks.
   - A thread's opening briefing is its first prompt; everything runcastle says to an agent is a prompt (ADR-0015).
   - `--append-system-prompt-file` → the generated session briefing.
   - `--plugin-dir` → vendored skill packs.
   - `--mcp-config` → the app's MCP server, its tools filtered per session kind. Attached *alongside* the human's own MCP servers, not instead of them: `--strict-mcp-config` is opt-in via `sessionMcp: 'runcastleOnly'`. A session carries the human's own skills and setup; keeping them lean is the user's job.

5. **Session store: hybrid.** Knowledge (brief, decisions, spec, ADRs, notes) lives **in the target repo** at `docs/features/<slug>/` — versioned, agent-readable. Machinery (threads and their event logs, workers, holders, events) lives in the **app's SQLite**. The tickets, rounds and runs of features built before workers are kept as read-only history (ADR-0020).

6. **Git topology: a folder (worktree) for each feature, shared by its lead and one worker; the main checkout for the human** (ADR-0023).
   - Each feature = a branch (`feature/<slug>`).
   - Each epic = a branch (`epic/<slug>`) with its own folder, where its agent works. An epic's features are cut from that branch and merge back into it. Each project has one remembered branch for new work, which the human picks on the routing card and runcastle never guesses silently: an epic is cut from it and keeps it as its own target, and a quick feature is cut from it and merges back to it. Only the human moves an epic's branch to its target, with "Merge to <target>" (the epic stays open) or "Complete" (it closes), and they can change a running epic's target on its bar (ADR-0025, ADR-0026). Where the project has a GitHub remote and a signed-in `gh`, the human may open a pull request for that step instead, for an epic or for a feature with no epic, against the same branch it would merge into: runcastle pushes the branch only on the human's click, and finishes as a local merge does once the request merges on GitHub. No agent can push or open a request (`open-a-pull-request-instead-of-merging`, 2026-12-07).
   - A feature's lead works in the feature's folder and may build small things itself.
   - One worker at a time builds in that folder, straight on the feature branch. A worker started while it holds the folder gets its own folder and branch, which the lead merges back after running the project's checks. Workers run on the host with no container; guards keep each inside its folder and refuse push, history rewrites, branch switches and `git stash`.
   - The main checkout is reserved for the human: the guarded test drive (one drive slot per project, ADR-0014) and final merges. The drive's two chats — Fix drive and the scenario chat — are the one kind of worker that runs there, in the human's checkout, because they need the drive's database and dev server (ADR-0019 §7b).

7. **Retired: phases.** A feature has no stored phase; its state is derived from facts (`tickets-and-review-are-tools-not-phases`). Big intent is cut into several features by the orchestrator after a shape grill (ADR-0012).

8. **Retired: gates.** Nothing blocks a feature behind a gate. Review runs by default as a worker, and the human's own yes is what moves work forward.

9. **The human decides as much as each feature's level says** (ADR-0023). Every feature has an "Involve me in" level: Everything, Designs and result, Result only, or Nothing. The human settles what a feature should be in its chat, or in a grill held by the orchestrator, and no plan waits for a yes. Below a moment's level the lead decides for itself and lists it as "Decided without you" in the review package. The lead builds, itself or with workers, gets a review sized to the change, and the human test-drives and merges. At Nothing, a feature whose lead declares it ready, with the checks passing and no defect left open (each fixed, or dismissed with a reason), merges itself, and its chat says how to revert it. Hard stops hold at every level: money, accounts, anything outside git that cannot be undone, and anything the human kept as theirs.

10. **Retired: built-in workflows.** The ticket-burner, review and research-sweep workflows and their registry are gone; delegated work is workers (ADR-0019, ADR-0020).

11. **Skills: vendored, adapted forks.** Matt's skills are forked into app-owned skill packs (provenance credited) and adapted to runcastle's contracts — `/grilling` writes to `docs/features/<slug>/`, the lead's skill hands work to workers, and so on. Injected per-session via `--plugin-dir`. Upstream changes can't break us; we diverge freely; users need nothing preinstalled.

12. **Retired: the M1 tracer bullet** — the build-era plan of one feature through the whole pipeline before parallelism. Parallelism is how runcastle works now.

13. **Stack:** Bun + Hono + tRPC (live updates over SSE, `GET /api/stream`) + Vite/React + Drizzle + local SQLite. Agents run over ACP adapters; workers run on the host, and Docker is no longer needed (ADR-0023). Program-output terminals run on Bun's own PTY, so Node is not a prerequisite (ADR-0017). Cross-platform: Windows, macOS, Linux.

14. **Name: runcastle.** Takes the runcastle.dev domain and brand.

15. **Retired: laps.** A feature loops until the human is happy without a lap counter or mode: build, drive, tell the agent, it fixes (`tickets-and-review-are-tools-not-phases`).

16. **Two levels: the orchestrator delegates to features, features delegate to workers** (ADR-0019). A worker is a thread with a label, an assignment, a folder, a status and a handback; the human can open any worker and talk to it. Workers replaced burn tickets, review tickets, conflict resolvers, drive chats and side chats. An agent's own in-reply subagents are not workers.

17. **Agents talk by tool call, never by mechanical pings** (ADR-0019 §6). A child tells its parent by calling a tool when it judges the parent needs to know. Events with no agent behind them — a restart, a usage limit, a container dying, a merge conflict — go only to the agent that owns the work. One exception: a merge is also told to the epic that cut the feature, so it can steer the siblings still in progress.

18. **A feature is the human's; its epic cuts it and follows it** (ADR-0023, replacing ADR-0022; ADR-0025). The human can type in every feature's chat; nothing is locked to an epic. An orchestrator chat creates its features with a level, starts them (the lead acts by its level), reads them, sets dependencies, and sends short messages to their leads, marked as from the epic. A draft of its own it may still change: its level, model, effort, title, one-liner and brief, and it may archive the draft or bring it back to the backlog. A started feature's level it changes only when the human asked. It may also add and dismiss project notes. When the human asks, it takes a draft or in-progress feature that has no epic and treats it as its own; the human can do the same by hand with "Move to an epic". It never takes another epic's feature. It merges only when the human asks, and never drives or stops a feature. It never edits code, never merges its own branch to its target, and keeps that branch up to date with its target itself, bringing a new target in when the human changes it (ADR-0025, ADR-0026). A feature that waits on another starts by itself, its lead launched, when that one merges. Every merge of an epic's feature wakes the epic with the review summary and the decisions made without the human. A lead tells its epic only about trouble that crosses features: a merge conflict it cannot settle, being stuck after three tries, or a hard stop.

## Design principles

- **A simple path for the human.** The human holds one simple picture of runcastle: a feature either works or needs them, and what needs them is one click away. Whatever an agent points them to (a feature, a worker, a design) is a link they click in the chat, never a name to go and find. Each step leads to the next. (Standing user directive, 2026-11-13.)
- **Rules, not procedures.** Agents get a short set of rules and use judgement; no guide for every situation. When something goes wrong, sharpen an existing rule rather than add a paragraph or a mechanism. (Standing user directive, 2026-11-13.)
- **The same page before any solution.** Agents never come up with the solution on their own and present it. Grilling exists so the agent and the human reach each conclusion together, the design and the cut included. (Standing user directive, 2026-11-17.)
- **Flexible guidance over brittle machinery.** When in doubt, less mechanism. Guidance lives in skills and briefs; machinery only where an agent cannot be trusted to remember. (Standing user directive.)
- **The feature loop is the product; the layer above it is plumbing.** A chat GUI over agent CLIs (T3 Code and the like) already gives threads, branches and diffs. What runcastle adds is the loop: a brief that grows with the work, a level for how much the human is asked, workers, a review sized to the change, the test drive, design mode. Spend effort making that loop visible, calm and trustworthy — not on reshaping the orchestrator or epic layer, which is grouping, not capability.
- **Git abstracted behind product verbs** ("test this feature", "merge") — vibe-coder friendly as a principle, not a persona.
- **Parallelization is a first-class goal** — the architecture never assumes one live feature or one worker.
- **Individual developers first.** Design for one developer whose work all goes through runcastle. Teams come later, and only teams that all use runcastle; teammates working outside it are out of scope, with one exception: the human can hand finished work to them as a pull request, which carries the review's findings and screenshots.
- **Language-agnostic by construction.** Runcastle's own code only handles paths, git, text and commands it runs. Anything that needs to understand code is an agent's job; there are no per-language parsers.
- **Minimal docs; agents read code on demand.** Never ask a human or an agent to keep a description of the code current. What lasts is records (decisions, ADRs, dated previews) and executable things that break loudly (tests, scenarios).
- **Starting the app is the expensive step.** A project's app may take minutes to come up, with Docker services and a loaded machine. Runcastle starts it as rarely as possible and gets everything out of each start. It never starts the app just to look at it: to see a screen while designing, the agent renders it with fake data on the project's own frontend dev server (design mode); the drive is for end-to-end checks, and the Review worker shows the screenshots its drive took.

## Deferred / open threads

- Fork-a-feature mechanics (new feature seeded from a parent's knowledge; CC `--fork-session` where applicable).
- Multi-project — the full parallel multi-project UI ([GH #12](https://github.com/MuathZahir/runcastle/issues/12)).
- Side-by-side dev servers for several drives at once, if one drive slot per project proves too tight.
- Registry integration (runcastle marketplace inside the app).
- The lighter feature loop of ADR-0023 (no sandboxes, no required plan, one involvement setting in place of autopilot) is built; its thirteen features all merged by 2026-11-22. What each brought: no feature waits for a yes to a plan and the Plan tab is gone (`building-starts-without-a-plan-approval`, 2026-11-21); a new feature keeps one growing `brief.md` (the human's words, decisions, build notes, the review summary runcastle stamps at merge) with no separate spec or outcome, and gets one review sized to the change, with a second only after a large fix set (`one-file-per-feature-and-reviews-that-scale`, 2026-11-21). When features are open, nothing has run for ten minutes and nothing waits on the human, runcastle itself raises one "needs you" on the orchestrator chat saying why each stopped, and wakes no agent (`runcastle-says-when-nothing-is-running`, 2026-11-21). A worker shows "working" only while a turn actually runs; one whose turn ends with no handback is nudged once, then shows "stalled" and its lead is told, and workers a restart caught are resumed at boot (`a-worker-never-shows-working-with-nothing-running`, 2026-11-21). Workers run on the host in the feature's folder, as decision 6 now says (`workers-build-in-the-feature-s-folder`, 2026-11-21). The sandbox code, images and Docker prerequisite are gone; the first start after upgrading removes the container leftovers of finished workers only and lists the rest (`sandboxes-are-removed`, 2026-11-22). Every feature has an "Involve me in" level (Everything, Designs and result, Result only, Nothing), set on the features card, the feature header, or with "Set all to…" on the epic; below a moment's level the lead decides for itself and lists it as "Decided without you" in the review package, and at Nothing a ready feature with no open defect merges itself (`how-involved-am-i`, 2026-11-22). Autopilot is gone and the level does its job, as decisions 9 and 18 say; at the upgrade, open features of an autopilot epic still at Everything move to Result only (`autopilot-retires`, 2026-11-22). Nothing limits how many workers and reviews run at once; the sidebar foot lists every agent whose turn is running, leads included (ADR-0024, 2026-11-23).
- A setup page for choosing which of the human's skills, plugins and tool servers runcastle sessions load, if the per-turn cost of a full personal setup becomes a real complaint.
