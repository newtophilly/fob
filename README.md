# Fob

**A local-first workspace that bridges the gap between your project files and your AI agents.**

Fob isn't an IDE or another model wrapper — it's a *continuity layer*. It lets you run multi-model debates, pin key technical decisions, and build clean context packets right on your machine. Keep your token costs down and prevent context drift across tools like Claude, Codex, and ChatGPT. Pairs with **CLOAK**, a separate tool that redacts proprietary code before it leaves your laptop.

Free and open source. Built by [Nathan Haring](https://nathanharing.com).

---

## Install

Requires **Node.js 18+**. macOS, Windows, and Linux — same command everywhere.

```sh
# try it in a project without installing anything
npx @nharing/fob try

# or install the command permanently
npm install -g @nharing/fob
fob try
```

`fob try` reads the project you are standing in and opens a local control panel at
`http://127.0.0.1:8787`. No account, no key, nothing uploaded.

<details>
<summary>No Node? Standalone builds</summary>

Download a build from [Releases](https://github.com/newtophilly/fob/releases), unzip it and run
`./install.sh` (`install.ps1` on Windows). Note that it installs to `~/.local/bin`, which is not on
`PATH` by default on macOS — the npm route above avoids that entirely.

</details>

Or run from source:
```sh
git clone https://github.com/newtophilly/fob
cd fob
node bin/fob.js help
```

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

## CLOAK — redact before you paste

CLOAK is a **separate** tool, not bundled here. It rewrites source so you can share it with a model
without shipping the parts you care about: secrets, internal endpoints, and function bodies you would
rather keep, governed by a `.cloakpolicy` checked into your repo.

It is a Python package, so it installs from PyPI rather than npm:

```sh
pipx install cloak-cli     # or: pip install cloak-cli
cloak policy init          # scaffold a policy for this repo
```

Source: [github.com/newtophilly/cloak](https://github.com/newtophilly/cloak) · Apache-2.0 ·
requires Python 3.11+.

## Privacy

Fob runs entirely on your machine, against your files and your own AI CLIs. It does not send your code, prompts, AI answers, or project memory anywhere.

## Support

Fob is free. If it saves you time, you can [sponsor the project](https://github.com/sponsors/newtophilly) — and check out my other work at [nathanharing.com](https://nathanharing.com).

## License

[Apache-2.0](LICENSE)
