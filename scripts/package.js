// Cross-platform packager for Fob.
// Builds distributable zips for macOS, Windows, and Linux from a single source
// tree. Fob is pure Node, so all targets share the same JS; only the installer
// and launcher shim differ per platform.
//
// Usage:
//   node scripts/package.js            # builds all targets
//   node scripts/package.js windows    # builds a single target
//   node scripts/package.js mac linux  # builds a subset

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const pkg = require(path.join(root, "package.json"));
const version = pkg.version || "0.0.0";
const dist = path.join(root, "dist");

const TARGETS = {
  mac: { label: "macOS (Apple silicon / Intel)", archive: `fob-${version}-mac-arm64`, installer: "sh" },
  linux: { label: "Linux", archive: `fob-${version}-linux`, installer: "sh" },
  windows: { label: "Windows", archive: `fob-${version}-windows`, installer: "ps1" }
};

function remove(target) {
  fs.rmSync(target, { recursive: true, force: true });
}

function copyInto(stage, src, dest) {
  fs.cpSync(path.join(root, src), path.join(stage, dest || src), {
    recursive: true,
    filter: (source) => {
      const rel = path.relative(root, source);
      if (!rel) return true;
      if (rel.startsWith(".git")) return false;
      if (rel.startsWith(".agent-bridge")) return false;
      if (rel.startsWith("dist")) return false;
      if (rel.includes("fob-portfolio-handoff")) return false;
      return true;
    }
  });
}

function write(stage, file, value, mode) {
  const target = path.join(stage, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, value, mode ? { mode } : undefined);
}

function run(command, args, cwd = dist) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit" });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed`);
  }
}

const BIN_JS = `#!/usr/bin/env node

const { main } = require("../src/cli");

main(process.argv).catch((error) => {
  console.error(\`Fob error: \${error.message}\`);
  if (process.env.FOB_DEBUG) {
    console.error(error.stack);
  }
  process.exitCode = 1;
});
`;

const PACKAGE_JSON = `${JSON.stringify({
  name: "fob",
  version,
  description: "Fob is your local base for AI-assisted work, project context, decisions, and handoffs.",
  license: "Commercial",
  author: "Nathan Haring (@newtophilly)",
  bin: { fob: "./bin/fob.js" },
  engines: { node: ">=18" }
}, null, 2)}\n`;

// POSIX installer for macOS and Linux: copy into ~/.fob/app, symlink into ~/.local/bin.
const INSTALL_SH = `#!/bin/sh
set -eu

INSTALL_DIR="$HOME/.fob/app"
BIN_DIR="$HOME/.local/bin"

if ! command -v node >/dev/null 2>&1; then
  echo "Fob needs Node.js 18+ on your PATH. Install it from https://nodejs.org then re-run ./install.sh"
  exit 1
fi

mkdir -p "$INSTALL_DIR" "$BIN_DIR"
cp -R "$(dirname "$0")"/bin "$INSTALL_DIR"/
cp -R "$(dirname "$0")"/src "$INSTALL_DIR"/
cp -R "$(dirname "$0")"/site "$INSTALL_DIR"/
cp "$(dirname "$0")"/package.json "$INSTALL_DIR"/
ln -sf "$INSTALL_DIR/bin/fob.js" "$BIN_DIR/fob"
chmod +x "$INSTALL_DIR/bin/fob.js"

echo "Fob installed."
echo ""
echo "Add this to your shell profile if needed:"
echo "  export PATH=\\"$BIN_DIR:\\$PATH\\""
echo ""
echo "Next:"
echo "  cd /path/to/your-project"
echo "  fob try"
`;

// Windows launcher shim. Placed in %LOCALAPPDATA%\\Fob\\bin and resolves the app
// relative to its own location, so it works wherever Fob is installed.
const FOB_CMD = `@echo off\r\nnode "%~dp0..\\app\\bin\\fob.js" %*\r\n`;

// PowerShell installer for Windows: copy into %LOCALAPPDATA%\\Fob\\app, drop the
// shim in %LOCALAPPDATA%\\Fob\\bin, and add that bin dir to the user PATH.
const INSTALL_PS1 = `$ErrorActionPreference = "Stop"

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "Fob needs Node.js 18+ on your PATH. Install it from https://nodejs.org then re-run install.ps1"
  exit 1
}

$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppDir = Join-Path $env:LOCALAPPDATA "Fob\\app"
$BinDir = Join-Path $env:LOCALAPPDATA "Fob\\bin"

New-Item -ItemType Directory -Force -Path $AppDir | Out-Null
New-Item -ItemType Directory -Force -Path $BinDir | Out-Null

foreach ($item in @("bin", "src", "site")) {
  $dest = Join-Path $AppDir $item
  if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
  Copy-Item -Recurse -Force (Join-Path $Here $item) $dest
}
Copy-Item -Force (Join-Path $Here "package.json") $AppDir
Copy-Item -Force (Join-Path $Here "fob.cmd") $BinDir

$UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
if ($UserPath -notlike "*$BinDir*") {
  [Environment]::SetEnvironmentVariable("Path", "$UserPath;$BinDir", "User")
  Write-Host "Added $BinDir to your user PATH. Open a new terminal for it to take effect."
}

Write-Host ""
Write-Host "Fob installed."
Write-Host ""
Write-Host "Next (in a NEW terminal):"
Write-Host "  cd C:\\path\\to\\your-project"
Write-Host "  fob try"
`;

function readmeFor(target) {
  const t = TARGETS[target];
  if (target === "windows") {
    return `Fob ${version} for Windows

Install (PowerShell):

  Expand-Archive ${t.archive}.zip
  cd ${t.archive}
  powershell -ExecutionPolicy Bypass -File install.ps1

Open a NEW terminal, then use inside a project:

  cd C:\\path\\to\\your-project
  fob try

Requires Node.js 18+ (https://nodejs.org).

Privacy:

Fob runs locally. License checks do not send code, screenshots, prompts, AI answers, or local Fob project memory.
`;
  }
  return `Fob ${version} for ${t.label}

Install:

  unzip ${t.archive}.zip
  cd ${t.archive}
  ./install.sh

If your shell cannot find fob, add this to your shell profile:

  export PATH="$HOME/.local/bin:$PATH"

Use inside a project:

  cd /path/to/your-project
  fob try

Requires Node.js 18+ (https://nodejs.org).

Privacy:

Fob runs locally. License checks do not send code, screenshots, prompts, AI answers, or local Fob project memory.
`;
}

function build(target) {
  const t = TARGETS[target];
  if (!t) throw new Error(`Unknown target: ${target}`);
  const stage = path.join(dist, t.archive);
  const archive = path.join(dist, `${t.archive}.zip`);

  remove(stage);
  remove(archive);
  fs.mkdirSync(stage, { recursive: true });

  ["src", "site", "LICENSE", "SECURITY.md"].forEach((item) => copyInto(stage, item));
  write(stage, "bin/fob.js", BIN_JS, 0o755);
  write(stage, "package.json", PACKAGE_JSON);

  if (t.installer === "ps1") {
    write(stage, "fob.cmd", FOB_CMD);
    write(stage, "install.ps1", INSTALL_PS1);
  } else {
    write(stage, "install.sh", INSTALL_SH, 0o755);
  }
  write(stage, "README_FIRST.txt", readmeFor(target));

  // Zip portably: `zip` on macOS/Linux, PowerShell Compress-Archive on Windows.
  if (process.platform === "win32") {
    run("powershell", ["-NoProfile", "-Command",
      `Compress-Archive -Path '${t.archive}' -DestinationPath '${t.archive}.zip' -Force`]);
  } else {
    run("zip", ["-r", `${t.archive}.zip`, t.archive]);
  }
  console.log(`Created ${archive}`);
}

const requested = process.argv.slice(2);
const targets = requested.length ? requested : Object.keys(TARGETS);
fs.mkdirSync(dist, { recursive: true });
targets.forEach(build);
console.log("\nDone.");
