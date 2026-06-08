const path = require("path");
const { bridgeDir } = require("./fs-utils");

function bridgePaths(root) {
  const dir = bridgeDir(root);
  return {
    dir,
    project: path.join(dir, "project.json"),
    permissions: path.join(dir, "permissions.json"),
    agents: path.join(dir, "agents.md"),
    memory: path.join(dir, "memory.md"),
    preferences: path.join(dir, "preferences.md"),
    decisions: path.join(dir, "decisions.md"),
    conflicts: path.join(dir, "conflicts.md"),
    pins: path.join(dir, "pins.md"),
    contextSummary: path.join(dir, "context-summary.md"),
    currentState: path.join(dir, "CURRENT_STATE.md"),
    timeline: path.join(dir, "TIMELINE.md"),
    timelineEvents: path.join(dir, "timeline-events.md"),
    stack: path.join(dir, "stack.md"),
    structure: path.join(dir, "structure.md"),
    state: path.join(dir, "state.json"),
    sessionMeta: path.join(dir, "session-meta.json"),
    approvals: path.join(dir, "approvals.json"),
    attachments: path.join(dir, "attachments.json"),
    attachmentsDir: path.join(dir, "attachments"),
    sessionsDir: path.join(dir, "sessions"),
    runsDir: path.join(dir, "runs")
  };
}

module.exports = { bridgePaths };
