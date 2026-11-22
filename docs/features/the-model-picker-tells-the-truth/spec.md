# The model picker tells the truth

## Problem

The model picker in a chat's message box can name a model that is not the one
answering. An orchestrator chat showed "Opus 5.5" while 2,106 recent replies
came from Fable 5.2. The labels under each reply are drawn from the same place,
so they were wrong too. A pick the agent refuses fails silently. The human can
trust neither the picker nor the labels in any chat.

## Approach

**From the human's side.** The picker shows the model the agent's replies
actually come from, in every chat, across leaving, restarts and idle stops
(decisions 1–3). When the agent lands on another model with nobody picking,
the chat's existing "Now on …" divider marks the spot (5). When a pick does
not take, one line says so, once per pick (6). Fast mode follows the same rule;
effort shows the agent's reported setting (7). Codex chats follow Codex's
reroute reports (8). Old chats fix themselves on their next reply (9). The
picker's look and model list do not change.

**Why it drifts today.** The picker and the reply labels show the last `model`
entry in the chat's log (`thread.jsonl`). Runcastle writes that entry only from
what the adapter *claims* (its config options at start, its
`config_option_update`, or the pick itself), never from what replies come from.
Known lying paths found in the survey:

- The Claude adapter decides the `currentModelId` it reports from
  `ANTHROPIC_MODEL`, `settings.model`, or a resumed transcript's last model; it
  does not look at the `options.model` runcastle passes at spawn, which the CLI
  does run on. Its claim and the CLI's real model can differ.
- A pick of a model the adapter does not list is logged as the pick (catalog
  label) before anything runs it.
- A refused `set_config_option` throws, logs nothing, and the web swallows the
  error.

(The survey also suspected that `config_option_update`s sent while a session
starts are lost. They are not: the latest options are kept and logged once it
runs.)

The fix does not rely on closing each path; it adds the one signal that cannot
drift. It also closes the two paths the build confirmed by reading the code:

- **Restart on a pick.** A restarted thread launched its agent on the row's
  model (its first model, or Settings'), then switched to the human's last pick
  only if the adapter reported something else. claude-agent-acp reports a
  resumed conversation's last model, or `default` standing for the pick, so it
  often *claims* the pick while the CLI runs the launch's model, and no switch
  is sent. The agent now launches on the pick whenever the pick names another
  model than the row (compared through the catalog, so `sonnet` and
  `claude-sonnet-5` are one model).
- **The stopped picker.** A chat whose agent was not running showed its last
  *pick*, whatever its replies came from. It now shows the model its replies
  last came from, when that is the newest model logged (`lastAnsweredModel`).
  Idle-stopped orchestrator chats hit this every time.

**Observed model.** The Claude adapter (claude-agent-acp 0.97.0) puts the model
of the main agent's latest reply on every `usage_update`, as
`_meta["_claude/model"]` (subagent messages are excluded by the adapter). The
ACP mapping reads it. The host compares it with the chat's current folded model
(normalising the id: a reply from `claude-opus-5-5` matches a picked
`claude-opus-5-5[1m]`, keeping the 1M entry). On a mismatch it appends a
`model` entry marked `observed: true`, with the catalog's label for the id and
the effort and fast mode currently folded. The existing fold then moves the
picker and draws the "Now on …" divider; no web change is needed for that.
The picker's list gains that model when it offers no entry for it (a reroute,
a model the catalog has not learned), so the picker never names another model
in its place.

**Reply labels.** A turn's label is stamped from the folded model when the turn
starts, before its first `usage_update`. The fold re-stamps the turn that an
`observed` entry arrives in, so the label under a reply is its real model.

**Not-taken notice.** The host remembers the latest pick per thread until the
next reply settles it. When the first reply after a pick is observed on another
model, or `set_config_option` is refused, the host appends one `notice` entry
("You picked Opus 5.5, but the agent is still answering on Fable 5.2.", plus
the agent's reason on a refusal) and clears the pending pick, so a pick
produces at most one notice. A refused pick also stops throwing silently: the
picker shows the agent's model, which it already does once nothing false is
logged.

**Restarts.** `observed` entries are the agent's report, not a pick:
`lastPickedModel` and the restart's intended config skip them, so a restart
still re-asks for the human's last pick and never adopts a drift as a pick.
Before the first reply after a (re)start the picker shows the adapter's start
claim, as today; the first reply corrects it.

**Fast mode and effort.** The Claude adapter reports fast-mode changes through
`config_option_update` (with a disabled reason). Those are logged even while
starting, after the thread's choice is applied; a fast-mode pick the adapter
turns off right away gets the same one-line notice. Effort is shown as the
adapter reports it; there is no per-reply effort.

**Codex.** Codex (codex-acp 2.3.0) sends no per-reply model. Its reroute
arrives as a session notice ("Model rerouted", "Switched from X to Y") or, for
clients without notices, a thought chunk "Model rerouted from X to Y (reason)".
The mapping turns the reroute into an `observed` model entry for Y.

**Schema.** One optional field on the `model` entry:

```ts
// packages/core thread entry, `type: 'model'`
observed: z.boolean().optional(), // what the agent's own replies showed; never a pick
```

No new entry kinds; the notice uses the existing `notice` entry.

## Seams

- **The thread host against the fake ACP agent** (existing: the thread-controls
  and agent-host tests drive it): make
  the fake send `usage_update`s whose `_claude/model` differs from its claimed
  model, refuse a `set_config_option`, resume on another model, report a
  reroute. Observe the log the picker folds: the folded model, the divider,
  exactly one notice per pick, the reply's label, and that a restart re-asks
  for the last pick.
- **The thread fold** (existing, core's thread tests): `observed` entries
  move the model and re-stamp the current turn; `lastPickedModel` skips them.
- **The ACP mapping** (existing, the acp-map tests): `_claude/model` and
  the Codex reroute come out as observed model entries.

## Out of scope

- The model list, Settings → Models, and model discovery (the brief).
- Forcing the agent back onto the pick (the human chose against it).
- Per-reply effort, which no agent reports.
- Rewriting old chats' history (decision 9).

## Open questions

- The helix chat lives on another machine, so its drift was not replayed
  there. The restart and stopped-picker paths above match it (an Opus pick, a
  Fable row, an idle-stopped orchestrator chat); the observed-model fix covers
  it whatever the cause.
