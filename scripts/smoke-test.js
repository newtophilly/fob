const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const { buildDiagnostics } = require("../src/diagnostics");
const { commitChanges, getGitDiff } = require("../src/git-actions");
const { appendDecision, selectRelevantContext } = require("../src/memory");
const { handleRequest } = require("../src/mcp-server");
const { updateScan } = require("../src/project");

function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function git(root, args) {
  return spawnSync("git", args, { cwd: root, encoding: "utf8" });
}

function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "agent-bridge-smoke-"));
  write(path.join(root, "package.json"), JSON.stringify({ name: "smoke-project", scripts: { test: "node test.js" } }, null, 2));
  write(path.join(root, "src", "index.js"), "console.log('hello');\n");

  const { scan } = updateScan(root);
  assert.ok(scan.tests.includes("test script"));
  let diagnostics = buildDiagnostics(root);
  assert.equal(diagnostics.initialized, true);
  assert.equal(diagnostics.freshness.stale, false);

  const future = new Date(Date.now() + 5000);
  write(path.join(root, "src", "changed.js"), "console.log('changed');\n");
  fs.utimesSync(path.join(root, "src", "changed.js"), future, future);
  diagnostics = buildDiagnostics(root);
  assert.equal(diagnostics.freshness.stale, true);
  assert.ok(diagnostics.freshness.changedFiles.some((file) => file.path === "src/changed.js"));

  appendDecision(root, "[smoke] Headless mode keeps context reusable.");
  const selected = selectRelevantContext(root, "headless context", 5);
  assert.ok(selected.text.includes("Headless mode keeps context reusable"));

  const initialize = handleRequest(root, {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-11-25" }
  });
  assert.equal(initialize.result.capabilities.tools.listChanged, false);

  const tools = handleRequest(root, {
    jsonrpc: "2.0",
    id: 2,
    method: "tools/list"
  });
  assert.ok(tools.result.tools.some((tool) => tool.name === "agent_bridge_pull_context"));

  const toolCall = handleRequest(root, {
    jsonrpc: "2.0",
    id: 3,
    method: "tools/call",
    params: {
      name: "agent_bridge_pull_context",
      arguments: { question: "headless context" }
    }
  });
  assert.equal(toolCall.result.isError, false);
  assert.ok(toolCall.result.content[0].text.includes("Headless mode keeps context reusable"));

  const approval = handleRequest(root, {
    jsonrpc: "2.0",
    id: 4,
    method: "tools/call",
    params: {
      name: "agent_bridge_create_approval",
      arguments: {
        intent: "Test a safe edit approval path.",
        files: "src/index.js",
        risk: "low"
      }
    }
  });
  assert.equal(approval.result.isError, false);
  assert.ok(approval.result.structuredContent.id);

  const patch = handleRequest(root, {
    jsonrpc: "2.0",
    id: 5,
    method: "tools/call",
    params: {
      name: "agent_bridge_attach_patch",
      arguments: {
        id: approval.result.structuredContent.id,
        patch: "diff --git a/src/index.js b/src/index.js\n--- a/src/index.js\n+++ b/src/index.js\n@@ -1 +1 @@\n-console.log('hello');\n+console.log('hello smoke');\n"
      }
    }
  });
  assert.equal(patch.result.isError, false);
  assert.equal(patch.result.structuredContent.patchStatus, "proposed");

  assert.equal(git(root, ["init"]).status, 0);
  assert.equal(git(root, ["config", "user.email", "smoke@example.com"]).status, 0);
  assert.equal(git(root, ["config", "user.name", "Fob Smoke"]).status, 0);
  write(path.join(root, ".agent-bridge", "private.txt"), "do not commit\n");
  const diff = getGitDiff(root);
  assert.equal(diff.ok, true);
  const commit = commitChanges(root, { message: "smoke commit", confirm: "COMMIT" });
  assert.equal(commit.ok, true);
  const privateFiles = git(root, ["ls-files", ".agent-bridge"]).stdout.trim();
  assert.equal(privateFiles, "");

  console.log("Smoke tests passed.");
}

main();
