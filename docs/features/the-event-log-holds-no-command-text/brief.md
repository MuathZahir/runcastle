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

## Decisions

### 1. The command rule holds for this whole thread
**Decision:** A project's command text, and anything that looks like a key in it, is never printed where an agent, the UI or an export can read it. A command is named by its setting, never by its text.
**Why:** The human's rule, from the brief.

### 2. A command setting's change event names the setting, not the value
**Decision:** Saving any setting that holds a command (Setup, Verify, Dev server, Before a test drive, After a test drive, Scenario runner, Reset dev database) writes an event like `the "Setup" command changed` or `the "Setup" command cleared`, with the setting's key and scope but no value. Other settings keep writing their value.
**Why:** The brief asks for "Setup command changed"-style lines. Nothing in the app shows these project-level events today (the settings page reads the stored values, the Activity feed is per feature), so nothing loses information. Named the way the drive's events already name its commands.
**Decided without you.**

### 3. Old events: the command text becomes `***`, and keys in their output are masked
**Decision:** One step at upgrade rewrites stored events that carry command text: the command text becomes `***`, key-looking parts of the output they kept are masked, and the rest of each event stays. Old settings-change events for command settings are rewritten to the new wording from decision 2. No event is deleted. It cannot be undone, and the review package gives the count.
**Why:** The masking the two earlier features built does exactly this. Alternative: rewrite each old drive event into today's wording (`running the "Before a test drive" command`); nicer to read, but needs one rewrite per old format, and these are old lines nobody acts on.
**Decided without you.**

### 4. The same step also masks the old worker setup failures
**Decision:** Workers whose folder setup failed before the worker fix kept the same failure text, command included, on the worker's own record, which the app shows. The upgrade step masks that text too, the same way. Old chat transcripts are left as they are.
**Why:** Same leak, same text, same masking, one line more. Transcripts are Claude Code's own files, not runcastle's, and rewriting them could break a resumed chat. Alternative: events only, as the brief names.
**Decided without you.**

### 5. Two more writers found by the final search are masked
**Decision:** The scenario worker's brief shows the scenario runner with its keys masked (it needs the command's shape to run scenarios). The machine-move report masks the commands it lists. Tool results that echo back a command the agent itself just sent are left as they are.
**Why:** The brief asks for a final search for any remaining writer. An agent echoing its own input leaks nothing new.
**Decided without you.**

## Build notes

The settings service builds the change event from a small table of command settings and their labels, matching the settings page's labels. The upgrade step is a new boot step beside the other once-per-install ones: it runs at server start before anything reads events, never on a copied database, and writes a marker file with its counts so it runs once. It collects the command texts it must mask from the events themselves (their command fields, and the old message formats), from the worker failure lines, and from every project's current settings; then, for the event types that carried commands, it runs the shared masking over the message and every string in the data, and updates only rows that changed. It prints the count in the server's terminal.

Tested at the service seam: settings tests check the new events carry no value; a new test seeds every old event shape and checks the step masks each, leaves other events alone, and runs once. Before the review, the step runs on a copy of this install's database to get the real count for the review package.

Who builds what: the lead alone (small feature), then one review reading the diff (`gates`): nothing a user meets changes on screen.

**What the upgrade step will change on this install.** A dry run on a copy of this install's database (126,311 events) changed **3,097 events** and **2 failed workers' failure lines** (only old folder-setup failures; every other failure line, such as one naming the branch where a worker's commits are, is left as it is). The live database changes once, at the first start of a server with this change, and that cannot be undone; the server's terminal prints the count, and the marker file `command-text-masked` in the data folder keeps it. The event types it rewrites: settings changes of command settings, the drive's setup and teardown lines, the dev server and design server lines, the dev database drift line, worker setup failures, the retired burn engine's setup and "could not run verification" lines, and preparation's setup and "established" lines (the dry run and the review found these also quoted commands).

**Places checked for any remaining writer of command text.**
- Settings-change events: fixed (decision 2).
- Drive, dev pane, design server, db drift and worker setup events: already clean since the two earlier features; old rows masked by the upgrade step.
- Old burn and preparation events: no longer written; old rows masked by the upgrade step.
- Worker failure line on the worker's record: old rows masked (decision 4).
- Scenario worker's brief: now masks keys in the runner (decision 5).
- Fix drive brief: already masked.
- Review worker's brief: now masks keys in the verify commands it gives the reviewer to run (found by the review).
- Machine-move report (terminal and file): now masks the commands it lists (decision 5).
- Machine-move pack: copies the database whole, so it carries whatever the event log holds; clean once the step has run.
- Tool results of `set_scenario_runner` and `start_design_server`: echo the command the agent itself sent; left.
- Onboarding's setup runner log: runs runcastle's own install commands, not a project's; left.
- Agents' own words and tool calls in the event log (chat relays, burn-era tool calls, findings, ticket notes): they sometimes quote a command, as prose. Left as they are: they are the agents' own text, and masking every mention of `bun install` there would wreck it. Old chat transcripts are left too (decision 4).

## Review summary

- Shipped: 2026-11-28
- 6 commits · 13 files

### Review · gates review

- Outcome: dropped

- **The upgrade step skips old "could not run verification" events, which still quote the project's verify command** (defect, low) — fixed: 65ea75f8: ticket.gate_unrunnable is now masked (message, data.command, data.error), with a test. All 23 on this install mask in the dry run.
- **No test covers the new key masking in the scenario worker's brief or the machine-move report** (observation, low) — open
- **The upgrade step permanently masks failure lines that hold no command, including the branch where a container-era worker's commits are** (defect, medium) — fixed: 65ea75f8: only failure lines that are old folder-setup failures (quote `the setup command \`…\``) are masked, on the worker row and in worker.failed events; all others stay as they are. Test seeds the branch-name line and checks it survives. Dry run on this install: 2 worker lines change, none loses a branch name.
- **The final search missed the Review worker's brief, which still prints the verify commands in full** (defect, low) — fixed: 65ea75f8: the Review worker's checks block masks keys in the verify commands with the shared maskCommand (shape kept so the reviewer can still run them), with a test. Added to the brief's places-checked list.
- **origin/main is 227 commits behind local main, so the assignment's three-dot diff shows far more than this feature** (observation, low) — open
