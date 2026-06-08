const path = require("path");
const { appendText, readJson, writeJson, writeText } = require("./fs-utils");
const { bridgePaths } = require("./paths");
const { ensureBridgeFiles } = require("./project");

function createSession(root) {
  const paths = ensureBridgeFiles(root);
  const id = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(paths.sessionsDir, `${id}.md`);
  writeText(
    file,
    `# Fob Session

Started: ${new Date().toISOString()}

`
  );

  const state = readJson(paths.state, {});
  state.lastSessionId = id;
  state.updatedAt = new Date().toISOString();
  writeJson(paths.state, state);

  return { id, file };
}

function logSession(session, speaker, text) {
  appendText(
    session.file,
    `\n## ${speaker}\n\n${String(text || "").trim() || "(empty)"}\n`
  );
}

module.exports = {
  createSession,
  logSession
};

