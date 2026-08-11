# Fob User Guide

## Install

```sh
npx @nharing/fob try          # no install
npm install -g @nharing/fob   # or install the command
```

Fob is free and open source. There is no licence key and no account.

## First Run

```sh
cd /path/to/your-project
fob try
```

Fob scans the project, starts a local dashboard, and opens `http://127.0.0.1:8787`.

## Daily Flow

1. Ask Fob from the dashboard or terminal room.
2. Choose Claude, Codex, Both, Debate, Resolve, or Other AI packet.
3. Save the useful result as a decision, preference, pin, or memory.
4. Attach approved file context when an AI needs specific project files.
5. Review diffs before committing or pushing.

## Import A Prior Answer

Use the dashboard import drawer when you already have a useful answer from another AI. Fob stores the important part locally so the next prompt can continue from it.

## Build A Context Packet

```sh
fob pull "What should another AI answer?"
```

This prints selected saved context for another AI tool without calling a model.

## Save Context From Any Shell

```sh
fob push --decision "Use a separate live mode instead of replacing the stable map."
fob push --preference "Keep release notes concise."
fob push --pin "Review packaging before sharing the download link."
```

## Git And Patch Safety

The dashboard can review diffs, request implementation review, create commits, and push clean work. Patch apply, commit, and push actions require typed confirmation.

## MCP

Run the local MCP server inside the project:

```sh
fob mcp
```

Use `docs/MCP_SETUP.md` for client setup.
