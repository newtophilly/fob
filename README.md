# Fob

**A local-first workspace that bridges the gap between your project files and your AI agents.**

Fob isn't an IDE or another model wrapper — it's a *continuity layer*. It lets you run multi-model debates, pin key technical decisions, and build clean context packets right on your machine. Keep your token costs down and prevent context drift across tools like Claude, Codex, and ChatGPT. It also includes **CLOAK**: a free, open-source tool to redact proprietary code before it leaves your laptop.

Free and open source. Built by [Nathan Haring](https://nathanharing.com).

---

## Install

Requires **Node.js 18+**. macOS, Windows, and Linux.

**macOS / Linux**
```sh
unzip fob-0.1.0-mac-arm64.zip   # or -linux.zip
cd fob-0.1.0-mac-arm64
./install.sh
```

**Windows (PowerShell)**
```powershell
Expand-Archive fob-0.1.0-windows.zip
cd fob-0.1.0-windows
powershell -ExecutionPolicy Bypass -File install.ps1
```

Or run from source:
```sh
git clone https://github.com/newtophilly/fob
cd fob
node bin/fob.js help
```

No license, no key, no account — just run it.

## Quick start

```sh
cd /path/to/your-project
fob scan       # build local project memory
fob try        # open the local dashboard at http://127.0.0.1:8787
fob start      # one-terminal room: @claude, @codex, @both, @debate
```

Save and recall context:
```sh
fob push --decision "Use Postgres over Mongo for the billing database"
fob pull "billing database"   # prints a context packet for any AI
```

## Commands

| Command | What it does |
|---|---|
| `fob init` | Set up local Fob memory in a folder |
| `fob scan` | Scan/import an existing project |
| `fob try` | Scan + open the local browser dashboard |
| `fob start` | One-terminal room (`@claude`, `@codex`, `@both`, `@debate`, `/decide`, `/handover`, …) |
| `fob push <note>` | Save context (`--decision`, `--pin`, `--preference`, `--conflict`) |
| `fob pull <question>` | Print a context packet for another AI |
| `fob status` / `fob doctor` | Project status, health, context pressure |
| `fob serve` / `fob daemon` | Local API + dashboard |
| `fob mcp` | MCP stdio server for Claude Code and compatible clients |

See [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md), [`docs/MCP_SETUP.md`](docs/MCP_SETUP.md), and [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Privacy

Fob runs entirely on your machine, against your files and your own AI CLIs. It does not send your code, prompts, AI answers, or project memory anywhere.

## Support

Fob is free. If it saves you time, you can [sponsor the project](https://github.com/sponsors/newtophilly) — and check out my other work at [nathanharing.com](https://nathanharing.com).

## License

[Apache-2.0](LICENSE)
