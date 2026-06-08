# Fob Architecture

Fob is a Node.js CLI and local dashboard.

## Main Pieces

- `src/cli.js`: command entrypoint and license gate.
- `src/commands/serve.js`: local dashboard and API.
- `src/memory.js`: local memory, decisions, handoffs, pins, and context selection.
- `src/agents.js`: Claude/Codex routing and synthesis.
- `src/approvals.js`: approval queue and patch status.
- `src/git-actions.js`: diff, commit, and push helpers.
- `src/license.js`: Polar license activation, validation, cache, and logout.
- `site/`: local dashboard UI.

## Data Model

Fob keeps project memory in a local compatibility folder inside each project. The folder contains memory, decisions, preferences, pins, handoffs, sessions, approvals, and scan summaries.

## Runtime

`fob try` scans the current project, starts the local dashboard, and opens the browser. The server binds to localhost and serves both static UI assets and JSON endpoints.

## Packaging

`npm run package:mac` creates a Mac ZIP with a `fob` command, install script, local dashboard assets, source files, and first-run instructions.
