const { bridgePaths } = require("../paths");
const { exists, readJson, readText } = require("../fs-utils");
const { buildDiagnostics } = require("../diagnostics");

function firstLines(text, count) {
  return text
    .split("\n")
    .filter((line) => line.trim())
    .slice(0, count)
    .join("\n");
}

async function statusCommand(root) {
  const paths = bridgePaths(root);

  if (!exists(paths.project)) {
    console.log("Fob is not initialized in this folder.");
    console.log("Run: fob init");
    return;
  }

  const project = readJson(paths.project, {});
  const permissions = readJson(paths.permissions, {});
  const state = readJson(paths.state, {});
  const stack = readText(paths.stack, "");
  const diagnostics = buildDiagnostics(root);

  console.log("Fob status");
  console.log("");
  console.log(`Project: ${project.name || "Untitled Project"}`);
  console.log(`Mode: ${project.mode || "mixed"}`);
  console.log(`Active task: ${state.activeTask || "none"}`);
  console.log(`Git policy: ${permissions.git || "not set"}`);
  console.log(`File edits: ${permissions.fileEdits || "not set"}`);
  if (diagnostics.freshness) {
    console.log(`Scan: ${diagnostics.freshness.stale ? "stale" : "current"} (${diagnostics.freshness.message})`);
  }
  if (diagnostics.git.present) {
    console.log(`Git nudge: ${diagnostics.git.nudge.message}`);
  }
  console.log("");

  if (stack.trim()) {
    console.log(firstLines(stack, 14));
  } else {
    console.log("No scan data yet. Run: fob scan");
  }
}

module.exports = { statusCommand };
