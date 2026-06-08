const { loadContext } = require("../memory");

function recentLines(text, maxLines = 35) {
  const lines = String(text || "")
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim());
  return lines.slice(Math.max(0, lines.length - maxLines)).join("\n");
}

function printSection(title, body) {
  console.log(`# ${title}`);
  console.log(body.trim() || "Nothing saved yet.");
  console.log("");
}

async function logCommand(root) {
  const context = loadContext(root);

  printSection("Current Focus", context.state.activeTask || "No active task saved.");
  printSection("Recent Decisions", recentLines(context.decisions, 30));
  printSection("Recent Conflict Resolutions", recentLines(context.conflicts, 30));
  printSection("Recent Pinned Notes", recentLines(context.pins, 20));
  printSection("Context Summary", recentLines(context.contextSummary, 28));
}

module.exports = { logCommand };
