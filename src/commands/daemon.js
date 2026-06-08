const { serveCommand } = require("./serve");

async function daemonCommand(root, argv = []) {
  await serveCommand(root, argv, { mode: "daemon" });
}

module.exports = { daemonCommand };
