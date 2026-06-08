const path = require("path");
const { startMcpServer } = require("../mcp-server");

function parseProjectRoot(root, argv = []) {
  const index = argv.findIndex((item) => item === "--project" || item === "--cwd");
  if (index >= 0 && argv[index + 1]) {
    return path.resolve(argv[index + 1]);
  }
  return root;
}

async function mcpCommand(root, argv = []) {
  startMcpServer(parseProjectRoot(root, argv));
}

module.exports = { mcpCommand };
