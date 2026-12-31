<p align="center">
  <img src="site/assets/readme-banner.png" alt="runcastle. Stop babysitting your coding agents. An opinionated, local-first workspace for Claude Code and Codex. Under it, a feature's chat where the agent keeps working while its questions wait in a sheet in place of the message box." width="100%" />
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/runcastle"><img alt="npm version" src="https://img.shields.io/npm/v/runcastle?color=4f8ef7&labelColor=0a0c11&logo=npm&logoColor=white" /></a>
  <a href="LICENSE"><img alt="License: FSL-1.1-ALv2" src="https://img.shields.io/badge/license-FSL--1.1--ALv2-4f8ef7?labelColor=0a0c11" /></a>
  <img alt="Platforms: macOS, Windows, Linux" src="https://img.shields.io/badge/macOS%20%7C%20Windows%20%7C%20Linux-0a0c11?labelColor=0a0c11&color=262b36" />
  <img alt="Runs on Claude Code or Codex" src="https://img.shields.io/badge/runs%20on-Claude%20Code%20%7C%20Codex-4f8ef7?labelColor=0a0c11" />
</p>

<p align="center">
  <b>An opinionated, local-first workspace for Claude Code and Codex that ends agent babysitting.</b>
</p>

<p align="center">
  <a href="https://runcastle.dev">Website</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#install">Install</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#on-your-phone">On your phone</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#claude-code-or-codex">Claude Code or Codex</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#contributing">Contributing</a>
  &nbsp;&nbsp;·&nbsp;&nbsp;
  <a href="#troubleshooting">Troubleshooting</a>
</p>

---

Talk a feature through with its agent once. It builds it, reviews it and test
drives it while you work on something else; you try the branch and merge.

**300+ features of runcastle were built with runcastle.** Each one's brief and
decisions are in [`docs/features/`](docs/features/).

No runcastle account and no hosted backend: it runs on your machine and uses
the Claude Code or Codex login you already have.

Source-available under [FSL-1.1-ALv2](LICENSE): use it for anything except
offering it, or something like it, as a commercial product. Each version
becomes Apache 2.0 two years after its release.

Made by Muath Zahir, [@ZaherMuath](https://x.com/ZaherMuath) on X.

---

## What you get

### Answer questions while it works

The agent asks in a sheet where your message box was, and keeps working while
you answer, skip, or come back later.

<p align="center">
  <img src="site/assets/screens/questions.png" alt="A feature's chat: the agent is still reading and editing files while its three questions wait in a sheet in place of the message box, the first answered and the second open with numbered choices" width="100%" />
</p>

### Choose how involved you are

Set each feature to **Everything**, **Designs and result**, **Result only** or
**Nothing**; it lists what it decided without you, and still stops for money,
accounts and anything that cannot be undone.

<p align="center">
  <img src="site/assets/screens/involve.png" alt="A feature page with its Involve me in menu open: Everything, Designs and result, Result only and Nothing, each with one line on what you still do" width="100%" />
</p>

### Get back a recording and a ready test drive

Before you look, the agent drives what it built and records it, and its
scenarios open your test drive in a named state, like "0 credits left", in one
click.

<p align="center">
  <img src="site/assets/screens/review.png" alt="A feature ready to try: the review package in its chat, with the verdict, the recorded walkthrough, what was decided without you, and the scenarios to drive" width="100%" />
</p>

### Design screens in your own frontend

The agent shapes each new screen in your project's real dev server on fake
data, with no backend running, and you approve it in the Design tab.

<p align="center">
  <img src="site/assets/screens/design.png" alt="A feature's Design tab showing a new screen of the sample app running in its own dev server, with a switcher between its states and an Approve button" width="100%" />
</p>

### Jot it anywhere, from anywhere

**Ctrl+J** (**⌘J** on a Mac) takes a note on any screen, the orchestrator sorts
your notes into features, and the whole app works from your phone over
[Tailscale](#on-your-phone).

<p align="center">
  <img src="site/assets/screens/note.png" alt="The Ctrl+J note box open over a feature page, with a note typed in" width="100%" />
</p>

---

## Install

```sh
curl -fsSL https://runcastle.dev/install.sh | bash     # macOS and Linux
```

```powershell
irm https://runcastle.dev/install.ps1 | iex            # Windows
```

It installs Bun and runcastle, then shows one list: what is already there, what
it will install (each line saying if it needs `sudo`), and what you do
afterwards. One yes installs the lot; `--yes` answers for you on a server. It
only lists what is missing, so it is safe to run again. Sign-ins always stay yours. Both scripts can be read at those addresses before you run them.
Then run `runcastle`: it opens the app in your browser (`http://localhost:4512`).
Over SSH, or with `--no-open`, it only prints the address.

By default runcastle sends an anonymous usage ping at boot. Turn it off in
Settings → General or with `DO_NOT_TRACK=1`; [the Usage signal section](#usage-signal)
has the details.

On a VPS, [the VPS guide](https://runcastle.dev/docs/vps/) goes from a fresh
login to a running, reachable runcastle.

### Install by hand

```sh
bun add -g runcastle       # install
runcastle doctor           # check prerequisites
runcastle move user@host   # move runcastle to another machine (add --dry-run to look first;
                           # --with-env, --with-claude-setup and --also carry more)
runcastle                  # boot the server and open http://localhost:4512 (--no-open to skip)
```

`runcastle --version` prints the installed version. When a newer release is
published an in-app banner names the exact `bun add -g runcastle@latest`
command.

### Prerequisites

The install handles these for you. Run `runcastle doctor` at any time: it
probes each one and prints a copy-pasteable fix for whatever is missing.

| Needed | Requirement | Why runcastle needs it |
|---|---|---|
| **To run runcastle** | **[Bun](https://bun.sh) 1.3.14+** | The runtime. `curl -fsSL https://bun.sh/install \| bash`, or `irm bun.sh/install.ps1 \| iex` on Windows. |
| **To run runcastle** | **A coding agent: [Claude Code](https://claude.com/claude-code), [Codex](https://developers.openai.com/codex), or both** | The engines runcastle drives. You need at least one, signed in. **Claude Code** needs a paid Claude plan (Pro, Max, Team, Enterprise, or Console); install it, then log in with `claude`. **Codex** installs with `curl -fsSL https://chatgpt.com/codex/install.sh \| sh`, or `powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 \| iex"` on Windows; log in with `codex login`, on a ChatGPT plan or an API key. Use these standalone installers rather than npm: an agent installed through npm or `bun add -g` is a Node script and needs Node, which runcastle itself does not. |
| **To run runcastle** | **[Git](https://git-scm.com)** | runcastle branches, worktrees, commits, and merges on your behalf. It also needs a commit identity: the first-run wizard collects one, or set it yourself. |
| **Before the first build** | **Signed-in agent** | Workers use the login your agent already has on this machine. For **Claude Code**, run `claude` and log in. For **Codex**, run `codex login`. |

Workers run on your machine. runcastle refuses edits outside the agent's own
folder and a short list of destructive commands, but a script an agent runs can
still reach outside its folder, so run runcastle only on projects you trust.

Platform baselines: macOS 13+, Windows 10 1809+ (64-bit), or a modern Linux.

You can install and talk a feature through without the last row, but nothing
gets built until it is in place. Either
way you authenticate against your own subscription; nothing routes through
runcastle. (A `CODEX_API_KEY` you put in `~/.runcastle/.env` by hand still wins
over the borrowed login, if you would rather bill an OpenAI API key.)

### First run

1. Run `runcastle`. It opens `http://localhost:4512` in your browser.
2. On a fresh machine a short **first-run wizard** appears:
   - **Welcome.** Says what runcastle is.
   - **Git identity.** The one hard step. runcastle commits docs and merges for
     you, so it writes your name and email to `git config --global`. Skipped
     automatically if you already have one.
   - **Coding agents.** Claude Code and Codex side by side: which are
     installed, which are signed in, and a button that runs the login for the
     ones that are not. One is enough.
   - **First project.** Point runcastle at a git repo.
3. **Prepare the project.** A new project opens on one button, **Start the
   project**. The orchestrator, the project's own agent, then records how your
   repo installs, verifies and runs, so no agent has to guess.
4. Bring a question, an idea or a complaint to the box at the top of the
   sidebar, "What are we building?". It opens the orchestrator's one lasting
   chat, which answers you, starts a small change as a feature right away, and
   gives big work an *epic*: a group of features with its own chat and branch.

Terms like *epic*, *worker* and *test drive* are explained in the app: the
**?** icon in the sidebar's bottom row opens the Glossary (so does Ctrl+K), and
a dotted underline on a word explains it where you first meet it.

---

## Claude Code or Codex

runcastle drives either agent, and you can mix them. You choose models, not
vendors:

- **Per kind of work.** A default model, then one each for Planning, Running a
  feature, Building parts, Reviewing and Test drives. Plan with Claude and
  build on Codex, or the other way round.
- **Per job.** Give a model a note in Settings ("use for mechanical work") and a
  feature's agent picks the model whose note fits each job it hands out.
- **Per project.** A project can pin its own model and override the machine
  default.

Both get the same skills, hooks and runcastle MCP server, and the model list
refreshes itself from each CLI, so a new model shows up without a runcastle
release.

---

## On another machine

runcastle listens on `127.0.0.1` only, and needs two ports: **4512** for the app
and **4514** for designs (the server port plus two). To use a runcastle running
on a VPS or another computer, forward both over SSH:

```sh
ssh -L 4512:localhost:4512 -L 4514:localhost:4514 user@host
```

then open `http://localhost:4512` on your own machine. Without 4514 the app
loads but the Design view stays empty. Or reach it over Tailscale: the phone
link below serves both ports for you. [The VPS guide](https://runcastle.dev/docs/vps/)
goes from a fresh login to a running, reachable runcastle.

## On your phone

runcastle works from a phone, over a private Tailscale link: nothing is exposed
to the internet.

1. Install [Tailscale](https://tailscale.com/download) on the machine running
   runcastle and on your phone, and sign in to the same account on both.
2. In runcastle open Settings → General → **On your phone**, or use the help
   menu's **Use runcastle on your phone** (or Ctrl+K). Turn the link on.
3. On a tailnet that is new, Tailscale needs HTTPS turned on once. runcastle
   says so and links you to the page; then press Try again.
4. Scan the QR code with your phone, and add the page to your home screen.

On an iPhone, notifications only work from the home-screen app.

---

## Usage signal

On boot, runcastle checks whether a newer version is published and, in the same
request, counts your install as active. That request goes to
`https://ping.runcastle.dev/ping` and carries exactly three things:

| Field | Value |
|---|---|
| `installId` | A random UUID generated on first check. Nothing derived from your machine. |
| `version` | The runcastle version you are running. |
| `platform` | `process.platform` — `darwin`, `linux`, or `win32`. |

Nothing else is sent: no project names, no repo paths, no file contents, no
usage of any feature. The ID lives in plain text at `~/.runcastle/install-id`
(`~/.runcastle-dev/install-id` for `bun run dev`) — delete it and the next boot
generates a new one. The response is the latest published version, which is what
the update banner reads.

The ping is on by default, from the first boot, and nothing asks you about it.
To opt out, turn off **Usage ping** in Settings → General, or set
`DO_NOT_TRACK` to any non-empty value other than `0` (that wins over the
switch):

```sh
export DO_NOT_TRACK=1
```

runcastle then skips the ping entirely and asks `registry.npmjs.org` for the
latest version directly — you keep your update notifications. If the endpoint is
unreachable, the check falls back to npm too, and if that fails it stays silent.

---

## Feedback

Found a bug, or something confusing? Report it in the repository's
[GitHub Issues](https://github.com/MuathZahir/runcastle/issues).

---

## Contributing

The steps above install the published command. To work on runcastle itself:

```sh
git clone https://github.com/MuathZahir/runcastle
cd runcastle
bun install            # install the workspace (never npm/pnpm/yarn)
bun run dev            # server (4512) + web dev server (4513)
```

| Command | What it does |
|---|---|
| `bun run typecheck` | `tsc --noEmit` across the typed packages. |
| `bun run test` | The Vitest suite: core contracts plus server services, git, hooks, MCP, and workers. |
| `bun run dev:tool` | Dev-only test-state surgery (see below). |

Read [`CLAUDE.md`](CLAUDE.md) for conventions and [`docs/SPEC.md`](docs/SPEC.md)
for the contracts before implementing anything. Styling `apps/web`? Read
[`apps/web/DESIGN.md`](apps/web/DESIGN.md) and
[`apps/web/STYLE.md`](apps/web/STYLE.md) first.

| Package | Name | Role |
|---|---|---|
| `packages/core` | `@runcastle/core` | IO-free contracts: zod schemas, the drizzle schema, paths, config. |
| `packages/server` | `@runcastle/server` | Hono + tRPC + services + launcher + MCP + workers. Runs TS directly with Bun, no build step. |
| `packages/skills` | `@runcastle/skills` | Vendored and forked skill packs, plus the review worker's assignments. |
| `apps/web` | `@runcastle/web` | Vite + React + tRPC client + TanStack Query. |
| `site/` | | The static landing page and docs at [runcastle.dev](https://runcastle.dev). No build step. |

`docs/features/` is runcastle's own build record: the plans and decisions for
each feature, made with runcastle.

### The dev data dir

`bun run dev` runs against **`~/.runcastle-dev/`** — its own database, config,
`.env`, logs and worktrees. An installed `runcastle` keeps using `~/.runcastle/`.
The two never see each other, so wiping projects while testing cannot touch your
real work. Both listen on 4512, so run one at a time; the boot line names the
tree it opened. Set `RUNCASTLE_DATA_DIR` to point dev at any other scratch tree.

### `bun run dev:tool`

Test-state surgery the product deliberately refuses to do — hard-delete a
project, set a feature's status, replay onboarding. It only ever touches
the dev data dir, and refuses to start if that resolves to `~/.runcastle/`.

```sh
bun run dev:tool status                        # which tree, and what is in it
bun run dev:tool project ls
bun run dev:tool project rm myapp              # by id, name, or `all` (+ --yes)
bun run dev:tool project rm all --yes --branches   # also delete feature/* branches

bun run dev:tool feature ls
bun run dev:tool feature status my-feature archived
bun run dev:tool feature rm my-feature

bun run dev:tool prep reset myapp              # re-test project preparation
bun run dev:tool onboarding reset --yes        # re-test the first-run wizard
bun run dev:tool onboarding git clear          # ...including its git step
bun run dev:tool onboarding git restore        # exact inverse of `git clear`

bun run dev:tool reset --yes                   # delete the whole dev tree
```

Two notes. `onboarding git clear` is the one command that reaches outside the
dev tree — git identity is host-wide, so there is nowhere else it can live; it
saves your values first and `restore` puts them back. And after a destructive
change, restart `bun run dev`: `bun --hot` preserves in-memory chat
state that the db no longer backs.

---

## Troubleshooting

Start with `runcastle doctor`. It names the exact failing prerequisite and the
fix. Beyond that:

<details>
<summary><b><code>bun</code> or <code>runcastle</code> not found on Windows after install</b></summary>

<br />

Add `%USERPROFILE%\.bun\bin` to your PATH.

</details>

<details>
<summary><b>Bun install fails on a fresh Linux box</b></summary>

<br />

The installer needs `unzip` (`sudo apt install unzip`). An `Illegal Instruction`
crash means your CPU lacks AVX2; use Bun's `x64-baseline` build.

</details>

<details>
<summary><b>The embedded terminal will not start, or instantly exits</b></summary>

<br />

The terminal is Bun's own, so nothing separate can be missing. When its program
cannot start, the terminal says why.

If terminals stopped working right after a Bun upgrade, go back to the last Bun
that worked: `curl -fsSL https://bun.sh/install | bash -s "bun-v1.3.14"`, or
`iex "& {$(irm https://bun.sh/install.ps1)} -Version 1.3.14"` on Windows.

</details>

<details>
<summary><b>Workers or reviews fail with an auth error</b></summary>

<br />

Workers use the login your agent has on this machine. A lapsed login is the
usual cause: run `claude` or `codex login` again. Doctor checks for both.

</details>

---

## License

[FSL-1.1-ALv2](LICENSE) © Muath Zahir

Runcastle is source-available under the [Functional Source License](https://fsl.software):
free to use, copy, modify, and redistribute for any purpose except offering a
competing commercial product or service. Each release automatically becomes
[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) two years after publication.

Built with runcastle.
