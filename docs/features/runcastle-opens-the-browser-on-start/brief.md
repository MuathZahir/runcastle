## Purpose

The human is about to market runcastle in public. A new user who runs `runcastle` for the first time today has to read the address it prints and open it themselves. Opening the app for them removes that step.

## Must not swallow

- Any other change to startup, the setup wizard, or onboarding inside the app.
- A stored setting for this. The flag is the only switch.
- The README beyond the lines that say what `runcastle` does when started (today: "Then run `runcastle` and open the address it prints", the comment beside `runcastle` under "Install by hand", and step 1 of the first-run list). Another feature of this epic is rewriting the rest of the README at the same time, so keep your edit to those lines.

## Decided with the human

- **What they get:** when `runcastle` starts, it opens the app's address (`http://localhost:<port>`, the port the server actually listens on) in the default browser.
- **When:** "Every start", not only the first time on a machine.
- **When not:** over SSH (`SSH_CONNECTION` or `SSH_TTY` is set), in CI, when it runs as a background service (`runcastle serve`, which is the form spelled out for scripts and services, and the Linux service that `runcastle service install` sets up), and when `--no-open` is passed.
- **How:** the platform's own opener (Windows `start`, macOS `open`, Linux `xdg-open`). A failure to open is silent: the address is still printed and the server keeps running.
- **Where it lives:** the startup of the `runcastle` command in `packages/server` (`src/bin/runcastle.ts` and what it boots), its tests, the `--help` text (list `--no-open`), and the README lines named above.
- **Who sees it:** every user who starts runcastle at their own machine.
- "Start now, Nothing": no questions to the human; it merges itself when ready.

## Understood

- Open only once the server is listening, so the tab does not load an error page.
- "A terminal a person is sitting at" is the test: if standard output is not a terminal (piped, started by another program, a restart runcastle does to itself), do not open. Check how runcastle restarts itself (for example the restart without `bunfig.toml`, and any restart after an upgrade) so one start by the human opens exactly one tab, never two.
- `runcastle` in development (`bun run dev`, ports 4512 and 4513) is not the published command; leave it as it is.
- The human starts runcastle on a remote Linux server over SSH daily, so the SSH check must hold: nothing may try to open a browser there.
- Keep the decision (open or not) a pure function of the flags and environment, so it is tested without launching anything.

## Ordering

Nothing waits on it and it waits on nothing.

Involve me in: Nothing
