## Purpose

On the human's Windows 11 machine (runcastle 1.9.4, agent-browser 0.27.0, ffmpeg 9.0.2), 22 leftover browsers were found: about 240 Chrome processes and 5 GB of RAM, the oldest a week old. Eleven came from named sessions such as `ch1`-`ch4`, which feature agents' scripts opened and never closed. Four came from reviews (`review-<workerId>`). Seven had no helper left.

When a review or a feature chat ends, everything it started through agent-browser must be gone, even when agent-browser hangs.

## Decided with the human (their report, 2026-12-28)

Done when: after a recorded review and a feature chat both end on Windows, no agent-browser, ffmpeg or Chrome process they started remains, including when `record stop` hangs.

They asked for:
1. A rewritten `reapRecorder()`. It runs for every host review, video or not. It reads the helper PID from `~/.agent-browser/<session>.pid` before `close`. `record stop` and `close` each get their own time limit. Success means the helper and its children are gone, not that the video file opens. Otherwise it kills the process tree and logs what it killed. Before killing, it checks the PID is an agent-browser program whose start time fits the session, because PIDs get reused.
2. A known session prefix for every feature chat and worker. When one ends, is stopped or is archived, every session with its prefix is closed the same way. Work still running in the background is not killed.
3. `AGENT_BROWSER_IDLE_TIMEOUT_MS` (they suggest 900000) for every agent.
4. A start-up clean of leftover sessions that runcastle created and whose chat or worker has ended.
5. Skill text telling feature agents to close each session even when a script fails (`trap ... EXIT`).

Tests they listed:
- Helper never answers: its whole tree is killed and that is logged.
- Video opens `r+` but the helper is alive: not treated as success.
- Review with no video: its session is still closed.
- Stale PID now owned by another program: nothing is killed.
- Feature chat ends with two sessions open: both are closed.
- Another agent's session and the person's own Chrome survive all of these.

## Must not swallow

- Never touch sessions runcastle did not create or the person's own Chrome, and never use `close --all`.
- No code for the seven browsers Windows may have reopened after a restart, unless that is proven.
- No changes to agent-browser itself.

## Understood (the orchestrator's reading of the code and releases; nothing was run on Windows)

- **The clean-up faults are still on main**, in `packages/server/src/services/recorder-reap.ts`. Command results are ignored, `handleReleased` only tries opening the file, it returns early with no video, and nothing is ever killed. `give()` in `packages/server/src/workers/review.ts` calls it.
- **Likely cause of the hang.** In agent-browser 0.27.0's `recording.rs`, ffmpeg's error output goes to a pipe nobody reads until the recording ends. ffmpeg writes progress there constantly, so the pipe can fill and block ffmpeg, and `record stop` then waits for it with no limit. That fits the videos going quiet minutes before the stop.
- **Newer versions address it.** In 0.45.1 (latest), ffmpeg logs errors only, and waits on it are limited to 2 seconds. 0.33.1 added a default idle shutdown of 1 hour. 0.37.1 fixed cleaning up Chrome's process tree on Windows. 0.39.0 made the helper answer `close` while another command is running. A stuck page can still hang a session (their open issue #1713), so the kill step is still needed.
- **Setting an idle timeout broke reviews before.** See the comment on `hostReviewEnv` in `workers/review.ts` (commit 15c6cbc4, 2026-11-08). Set only on the agent's side, it made agent-browser relaunch the session, so screenshots were blank and the walkthrough was cut short.
- Reuse the existing tree-kill code in `packages/server/src/pty/kill-tree.ts`.
- The doctor and the drive check run `agent-browser --version` but never compare it with a minimum. The doctor already does that for the agent CLIs (`isOlderVersion`).
- `agent-browser` appears in the lead's skill in `references/planning-alone.md` and `references/feature-file.md`, and in `packages/skills/review/review-drive.md`.
- Earlier related work: `orphaned-review-recorders-lock-the-review-dir` and `session-process-trees-die-with-their-session-on-windows`.

## Open (settle with the human first)

- **Warn about an old agent-browser?** Not in their list. Recommended: yes, the doctor asks for an update below a minimum version, since the update removes most of the problem.
- **Idle timeout (their item 3).** Recommended: leave it out and rely on agent-browser's own 1 hour, because of the earlier breakage. If they want 15 minutes, runcastle's own calls must set the same value.
- **Start-up clean (their item 4).** Recommended: leave it out if the minimum version is agreed, since leftovers then close after an hour. The gap is a helper that hangs while runcastle is down.
- **How far the prefix goes (their item 2).** Agents pick their own session names, so a prefix works only if they follow it. Settle how it is given to them and what counts as a chat having ended, since a chat's process also stops when merely idle.

## Ordering

Waits on nothing. The open epic Parallel Test Drives may later change the same review-drive code.

## Decisions

### 1. Each chat, worker and review has its own agent-browser folder
**Decision:** Runcastle points agent-browser at a private folder per chat, worker and review (`AGENT_BROWSER_SOCKET_DIR`), and clean-up closes whatever is in that folder.
**Why:** It catches every session whatever the agent names it, and your own sessions are never in it. Chosen over the name prefix first asked for, which misses sessions an agent names itself. `agent-browser session list` in your own terminal no longer shows the agents' sessions.

### 2. Browsers close whenever the agent's process stops
**Decision:** That covers a chat or worker that ends, is stopped or is archived, and also the quiet stop after 30 idle minutes. A turn merely ending, or a subagent still at work, closes nothing.
**Why:** The stop already ends everything else the agent ran, and a feature chat can stay open for days. An agent woken later opens its page again.

### 3. No idle timeout
**Decision:** Runcastle does not set `AGENT_BROWSER_IDLE_TIMEOUT_MS`.
**Why:** Set on one side only, it broke reviews before (blank screenshots, short videos). The clean-up and agent-browser's own 1 hour (0.33.1 and newer) cover it.

### 4. The health check warns below agent-browser 0.41.1
**Decision:** A warning with the installed version and the update command. It blocks nothing.
**Why:** 0.41.1 has the fixes for the likely cause of the hang; people on older versions would otherwise never learn why their videos end early.

### 5. A clean at start
**Decision:** When runcastle starts, it closes browsers left in the folders of chats and workers that are not running.
**Why:** Asked for in the report. It covers a crash or a restart of runcastle.

### 6. The Stop button leaves browsers open
**Decision:** Pressing Stop in a chat ends the agent's turn and closes no browser. They close after 30 quiet minutes, or when the chat is archived.
**Why:** People often stop an agent to correct it, and it can then carry on with the page it had open. The cost is a browser that may stay up to 30 minutes after a Stop.

## Build notes

- `services/agent-browsers.ts` replaces `recorder-reap.ts`: the folder per thread (`browsersDir`), the environment that points agent-browser at it (`agentBrowserEnv`), and the one close (`closeBrowsers`). It is called when a thread's process stops (`threads/lifecycle.ts`), when a review gives its verdict (`workers/review.ts`), and at start (`closeLeftoverBrowsers`).
- A close reads each `<session>.pid`, asks `record stop` (only when an ffmpeg is in the tree) and `close`, 10 s each, then waits for the helper and its children to go. What remains is killed with `stopProcessTree` and logged under `[agent-browsers]`. A pid counts as the helper only when its program is agent-browser and it started no later than its pid file was written.
- A folder path too long for a Unix socket moves the root to `/tmp/runcastle-browsers-<hash>`.
- The default session name is the thread's id, because agent-browser before 0.40 on Windows can mix two same-named sessions in different folders. Agents that name their own sessions the same in two chats can still hit that there; the health check's warning is the answer.
- A helper that died earlier leaves its Chrome running. On Windows that Chrome keeps the dead parent's pid; on Linux and macOS it carries the thread's folder in its environment.
- Proven with real Chromes and a running recording, on Linux (agent-browser 0.41.1) and on a GitHub Windows machine (0.27.0 and the newest): a normal close takes 1-2 s, a frozen helper's whole tree is killed after about 24 s, a dead helper's Chrome is killed, and the clean at start works. Another chat's session and a person's own Chrome survived every time. macOS was not tried with a real browser.
- Not covered: browsers opened before this version, which sit in agent-browser's shared folder and cannot be told from the human's own.

## Review summary

- Shipped: 2026-12-28
- 8 commits · 29 files

### Review · drive review

- Outcome: dropped

- **Pressing Stop leaves the stopped chat's browser running (up to 30 idle minutes)** (defect, low) — accepted, not fixed: Intended: the human chose to leave browsers open on Stop (brief decision 6). They close after 30 quiet minutes or on archive.
- **Not driven: Windows, the clean at start, and the old-version notice on screen** (observation, low) — open
