const { spawnSync } = require("child_process");
const { commandExists } = require("./agents");
const { exists, readJson, readText } = require("./fs-utils");
const { scanFreshness } = require("./freshness");
const { estimateContext, loadContext } = require("./memory");
const { bridgePaths } = require("./paths");

const OPTIONAL_AI_TOOLS = [
  { key: "gemini", label: "Gemini CLI", command: "gemini" },
  { key: "aider", label: "Aider", command: "aider" },
  { key: "opencode", label: "OpenCode", command: "opencode" },
  { key: "cursor", label: "Cursor CLI", command: "cursor" },
  { key: "code", label: "VS Code CLI", command: "code" }
];

function run(command, args, cwd, options = {}) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  const trim = options.trim !== false;
  return {
    ok: result.status === 0,
    stdout: trim ? (result.stdout || "").trim() : (result.stdout || "").trimEnd(),
    stderr: (result.stderr || "").trim()
  };
}

function gitStatus(root) {
  if (!exists(`${root}/.git`)) {
    return { present: false, clean: null, branch: null };
  }

  const branch = run("git", ["branch", "--show-current"], root);
  const status = run("git", ["status", "--short"], root, { trim: false });
  const upstream = run("git", ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"], root);
  const aheadBehind = upstream.ok ? run("git", ["rev-list", "--left-right", "--count", `${upstream.stdout}...HEAD`], root) : null;
  const [behindRaw, aheadRaw] = aheadBehind && aheadBehind.ok ? aheadBehind.stdout.split(/\s+/) : [];
  const changedFiles = status.stdout
    ? status.stdout.split("\n").map((line) => line.slice(3).replace(/^"|"$/g, "")).filter(Boolean)
    : [];
  const changedItems = status.stdout
    ? status.stdout.split("\n").filter(Boolean).map((line) => ({
      status: line.slice(0, 2).trim() || "changed",
      path: line.slice(3).replace(/^"|"$/g, "")
    }))
    : [];
  const clean = status.ok ? status.stdout.length === 0 : null;
  const ahead = Number(aheadRaw || 0);
  const behind = Number(behindRaw || 0);
  const nudge = gitNudge(clean, changedFiles.length, ahead, behind);

  return {
    present: true,
    clean,
    branch: branch.stdout || null,
    short: status.stdout,
    changedCount: changedFiles.length,
    changedFiles: changedItems.slice(0, 30),
    ahead,
    behind,
    upstream: upstream.ok ? upstream.stdout : null,
    nudge
  };
}

function gitNudge(clean, changedCount, ahead, behind) {
  if (clean === null) {
    return { level: "unknown", message: "Git status could not be read." };
  }

  if (!clean) {
    return {
      level: changedCount >= 8 ? "danger" : "warn",
      message: `${changedCount} changed item(s). Commit before the session gets harder to explain.`
    };
  }

  if (ahead > 0) {
    return {
      level: "push",
      message: `${ahead} local commit(s) are not pushed.`
    };
  }

  if (behind > 0) {
    return {
      level: "pull",
      message: `${behind} upstream commit(s) are not local. Pull before major edits.`
    };
  }

  return { level: "ok", message: "Git is clean." };
}

function buildDiagnostics(root) {
  const paths = bridgePaths(root);
  const initialized = exists(paths.project);
  const context = initialized ? loadContext(root) : null;
  const estimate = initialized ? estimateContext(root) : null;
  const project = initialized ? readJson(paths.project, {}) : {};
  const decisions = initialized ? readText(paths.decisions, "") : "";
  const conflicts = initialized ? readText(paths.conflicts, "") : "";
  const memory = initialized ? readText(paths.memory, "") : "";
  const currentState = initialized ? readText(paths.currentState, "") : "";

  const contextWarnings = [];
  if (estimate) {
    for (const section of estimate.sections) {
      if (section.truncated) {
        contextWarnings.push(`${section.name} is larger than the current ${estimate.profile.label} send limit.`);
      }
    }
  }

  return {
    initialized,
    project: {
      name: project.name || null,
      mode: project.mode || null,
      root
    },
    tools: {
      node: process.version,
      claude: commandExists("claude"),
      codex: commandExists("codex"),
      gh: commandExists("gh"),
      optional: OPTIONAL_AI_TOOLS.map((tool) => ({
        ...tool,
        found: commandExists(tool.command)
      }))
    },
    git: gitStatus(root),
    freshness: initialized ? scanFreshness(root, project) : null,
    memory: {
      decisionsChars: decisions.length,
      conflictsChars: conflicts.length,
      memoryChars: memory.length,
      hasCurrentState: currentState.trim().length > 0
    },
    context: estimate
      ? {
        performance: estimate.profile.label,
        claudeApproxTokens: estimate.packets.claudeApproxTokens,
        codexApproxTokens: estimate.packets.codexApproxTokens,
        warnings: contextWarnings
      }
      : null,
    state: context ? context.state : null
  };
}

function printDiagnostics(root) {
  const diagnostics = buildDiagnostics(root);
  console.log("Fob doctor");
  console.log("");
  console.log(`Initialized: ${diagnostics.initialized ? "yes" : "no"}`);
  console.log(`Project: ${diagnostics.project.name || "not initialized"}`);
  console.log(`Mode: ${diagnostics.project.mode || "not set"}`);
  console.log("");
  console.log("Tools:");
  console.log(`- Node: ${diagnostics.tools.node}`);
  console.log(`- Claude CLI: ${diagnostics.tools.claude ? "found" : "missing"}`);
  console.log(`- Codex CLI: ${diagnostics.tools.codex ? "found" : "missing"}`);
  console.log(`- GitHub CLI: ${diagnostics.tools.gh ? "found" : "missing"}`);
  console.log("- Optional AI tools:");
  diagnostics.tools.optional.forEach((tool) => {
    console.log(`  - ${tool.label}: ${tool.found ? "found" : "missing"}`);
  });
  console.log("");
  console.log("Git:");
  console.log(`- Present: ${diagnostics.git.present ? "yes" : "no"}`);
  if (diagnostics.git.present) {
    console.log(`- Branch: ${diagnostics.git.branch || "unknown"}`);
    console.log(`- Clean: ${diagnostics.git.clean ? "yes" : "no"}`);
    console.log(`- Nudge: ${diagnostics.git.nudge.message}`);
  }
  if (diagnostics.freshness) {
    console.log("");
    console.log("Scan:");
    console.log(`- Stale: ${diagnostics.freshness.stale ? "yes" : "no"}`);
    console.log(`- Last scan: ${diagnostics.freshness.scannedAt || "never"}`);
    console.log(`- Message: ${diagnostics.freshness.message}`);
  }
  console.log("");
  if (diagnostics.context) {
    console.log("Context:");
    console.log(`- Performance: ${diagnostics.context.performance}`);
    console.log(`- Claude packet estimate: ${diagnostics.context.claudeApproxTokens} tokens`);
    console.log(`- Codex packet estimate: ${diagnostics.context.codexApproxTokens} tokens`);
    if (diagnostics.context.warnings.length) {
      console.log("- Warnings:");
      diagnostics.context.warnings.forEach((warning) => console.log(`  - ${warning}`));
    } else {
      console.log("- Warnings: none");
    }
  }
}

module.exports = {
  buildDiagnostics,
  printDiagnostics
};
