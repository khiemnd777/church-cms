# Church CMS

Church management software built with React, TypeScript, Vite, Tailwind CSS, Bun,
MongoDB replica sets, and Redis.

## Start or update local development

Install Git, the Bun version pinned in [package.json](package.json) (currently
`1.3.1`), Docker with Compose v2, and OpenSSL. Start Docker on a local Unix
socket. Clone the repository, select a branch with an upstream, and open a
terminal at the repository root. The first run needs access to the upstream,
the package registry, and the container registry if images are missing locally.

```sh
bun run local:update
```

Use the same command on a fresh clone and for routine updates. It fast-forwards
the current branch, prepares local configuration and TLS, runs isolated CI,
builds the app, backs up an existing dev database, applies and checks its
migrations, and starts the matching build. It prints the verified login URL,
revision and log path. Use synthetic data in local development.

The sync command requires a clean checkout. To apply edits and new files from
your working tree to the dev server, run:

```sh
bun run local:update --local
```

This mode snapshots the current files, including untracked files that Git does
not ignore, while keeping the branch, index and working files intact. It
typechecks and builds the snapshot, then uses the same dev database and
restart checks. A build failure leaves the previous server running. The ready
message identifies the working-tree build separately from its base commit.

Use `bun run ci` for the full checks on the current checkout. GitHub Actions
runs those same checks.
Use the [local runbook](docs/engineering/P1.1-local-runbook.md#local-update-and-recovery)
for configuration, interrupted updates and recovery. Update logs are in
`.local/logs/local-update/`, and server logs are in `.local/logs/dev-server/`.

Interactive terminals color stage messages and show a `[RUN]` line before key
commands. A final `RUN SUMMARY` table lists each executed step, its result, and
its duration. The footer shows the app URL and build revision on success, or
the last reported development state on failure. The log files and redirected
output use plain text. To disable colors in an interactive terminal, run
`NO_COLOR=1 bun run local:update --local`.

After a terminal interruption, rerun the same update command. It recovers a
stale update lock once the previous processes are gone. If database maintenance
was interrupted, follow the [recovery procedure](docs/engineering/P1.1-local-runbook.md#local-update-and-recovery)
before retrying.

On a fresh database that needs an Owner sign-in, run the Owner command printed
by the workflow in a separate interactive terminal. The temporary password is
displayed once. Trust the generated local CA in the intended dev browser or
test profile if it is not already trusted.

## Manage the local dev server

Run these commands from the checkout where `local:update` started the Bun server.

| Command | What it does |
| --- | --- |
| `bun run local:status` | Reports `READY`, `NOT READY`, or `STOPPED`. Shows the PID, URL and revision for a running server. |
| `bun run local:logs` | Prints the latest 80 lines and follows the current server log. Press `Ctrl+C` to close the viewer and keep the server running. |
| `bun run local:stop` | Gracefully stops the managed Bun server and leaves the MongoDB and Redis containers as they are. It succeeds if the server is already stopped. |

If an update is running, let it finish before retrying `local:stop`. Use
`bun run local:update --local` to build and start the server from your current
files. Closed server logs remain under `.local/logs/dev-server/`.

## Project references

- [Linux deployment rehearsal and recovery](docs/engineering/P8-deployment-rehearsal.md)
- [Local runbook](docs/engineering/P1.1-local-runbook.md) and [sign-in terminology](docs/glossary.md)
- [Project state](docs/project-state.md) and [P1 task scope](docs/tasks/CHURCH-P1.md)
- [UI system](docs/ui-system.md) and [foundation design](docs/engineering/P0-FOUNDATION.md)
- [Repository instructions](AGENTS.md) and [Agent Kit installation](docs/agent-kit-installation.md)

Run individual checks when diagnosing a failure, including `bun run lint`,
`bun run typecheck`, `bun run ui:check`, and `bun run test:browser`. Run
`bun run build:ui` for the separate UI reference build. Git publication and
deployment require their own authorization.
