const { loadContext } = require("../memory");

async function conflictsCommand(root) {
  const context = loadContext(root);
  console.log("# Conflict Resolutions");
  console.log(context.conflicts.trim() || "No conflict resolutions saved.");
}

module.exports = { conflictsCommand };
