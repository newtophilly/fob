const path = require("path");
const { defaultAgentsMarkdown, defaultPermissions, defaultProjectConfig } = require("./defaults");
const { bridgePaths } = require("./paths");
const { ensureDir, exists, readJson, writeJson, writeText } = require("./fs-utils");
const { formatStackMarkdown, formatStructureMarkdown, scanProject } = require("./scanner");

function ensureBridgeFiles(root, scan = null) {
  const paths = bridgePaths(root);
  ensureDir(paths.dir);
  ensureDir(paths.sessionsDir);
  ensureDir(paths.runsDir);

  const currentScan = scan || scanProject(root);

  if (!exists(paths.project)) {
    writeJson(paths.project, defaultProjectConfig(currentScan));
  }

  if (!exists(paths.permissions)) {
    writeJson(paths.permissions, defaultPermissions(currentScan));
  }

  if (!exists(paths.agents)) {
    writeText(paths.agents, defaultAgentsMarkdown);
  }

  if (!exists(paths.memory)) {
    writeText(paths.memory, `# Fob Memory\n\nStable project context goes here.\n`);
  }

  if (!exists(paths.preferences)) {
    writeText(paths.preferences, `# Fob Preferences\n\nUser and workflow preferences go here.\n`);
  }

  if (!exists(paths.decisions)) {
    writeText(paths.decisions, `# Fob Decisions\n\n`);
  }

  if (!exists(paths.conflicts)) {
    writeText(paths.conflicts, `# Fob Conflict Resolutions\n\n`);
  }

  if (!exists(paths.pins)) {
    writeText(paths.pins, `# Fob Pinned Notes\n\n`);
  }

  if (!exists(paths.state)) {
    writeJson(paths.state, {
      activeTask: null,
      lastSessionId: null,
      updatedAt: new Date().toISOString()
    });
  }

  if (!exists(paths.sessionMeta)) {
    writeJson(paths.sessionMeta, {});
  }

  if (!exists(paths.approvals)) {
    writeJson(paths.approvals, []);
  }

  return paths;
}

function updateScan(root) {
  const paths = ensureBridgeFiles(root);
  const scan = scanProject(root);
  const project = readJson(paths.project, defaultProjectConfig(scan));
  project.name = project.name || scan.name || path.basename(root);
  project.updatedAt = new Date().toISOString();
  project.scan = scan;
  writeJson(paths.project, project);
  writeText(paths.stack, formatStackMarkdown(scan));
  writeText(paths.structure, formatStructureMarkdown(scan));
  return { paths, scan, project };
}

module.exports = {
  ensureBridgeFiles,
  updateScan
};
