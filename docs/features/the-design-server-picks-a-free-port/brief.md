## Purpose

A project note from the human: "The design server didn't start. The design server exited. Its output ended: error when starting dev server: Error: Port 32076 is already in use". It came from another project's feature (a Vite frontend, on Windows). The design server is the project's own frontend dev server that runcastle starts so an agent can render a screen with fake data. Every runcastle user can hit this, so it needs fixing before publishing.

## Must not swallow

- How the test drive's dev server gets its port.
- Anything else about design mode.

## Decided with the human

The human agreed to fix this as a small feature at the "Result only" level (2026-11-23, "Go for it" to the cut).

## Understood

- Not verified at the code level. Start by finding how the design server's port is chosen and why a taken port was handed out: a port still held by an earlier design server that was not stopped, two features given the same port, or a race between picking and binding. Fix the cause you find, and make a taken port never be fatal.

## Open

- Whether leftover design servers from stopped features are the real cause; if so, stopping them belongs here.

## Ordering

Nothing waits on it and it waits on nothing.

Involve me in: Result only
