const { handleRequest } = require("../mcp-server");

function request(root, id, method, params = {}) {
  const response = handleRequest(root, {
    jsonrpc: "2.0",
    id,
    method,
    params
  });
  if (!response || response.error) {
    throw new Error(response && response.error ? response.error.message : `No response for ${method}.`);
  }
  return response.result;
}

function callTool(root, id, name, args = {}) {
  const result = request(root, id, "tools/call", {
    name,
    arguments: args
  });
  if (result.isError) {
    const text = result.content && result.content[0] ? result.content[0].text : "Tool failed.";
    throw new Error(text);
  }
  return result;
}

async function mcpTestCommand(root, argv = []) {
  const question = argv.join(" ").trim() || "what should another AI know before it answers?";
  const init = request(root, 1, "initialize", { protocolVersion: "2025-11-25" });
  const tools = request(root, 2, "tools/list");
  const status = callTool(root, 3, "agent_bridge_status");
  const context = callTool(root, 4, "agent_bridge_pull_context", { question, maxItems: 5 });

  console.log("Fob MCP self-test");
  console.log("");
  console.log(`Server: ${init.serverInfo.name} ${init.serverInfo.version}`);
  console.log(`Protocol: ${init.protocolVersion}`);
  console.log(`Tools: ${tools.tools.map((tool) => tool.name).join(", ")}`);
  console.log("");
  console.log("Status tool: ok");
  console.log(`Context tool: ok (${(context.structuredContent.items || []).length} item(s) selected)`);
  console.log("");
  console.log("Next: add this MCP server to Claude Code, Claude Desktop, Cline, or another MCP client:");
  console.log(`fob mcp --project ${root}`);
  console.log("");
  console.log("This self-test does not edit files, push git, install packages, or call Claude/Codex.");
  return { init, tools, status, context };
}

module.exports = { mcpTestCommand };
