const { initProject } = require("./commands/init");
const { doctorCommand } = require("./commands/doctor");
const { scanCommand } = require("./commands/scan");
const { statusCommand } = require("./commands/status");
const { conflictsCommand } = require("./commands/conflicts");
const { daemonCommand } = require("./commands/daemon");
const { logCommand } = require("./commands/log");
const { mcpCommand } = require("./commands/mcp");
const { mcpTestCommand } = require("./commands/mcp-test");
const { pullCommand } = require("./commands/pull");
const { pushCommand } = require("./commands/push");
const { serveCommand } = require("./commands/serve");
const { tryCommand } = require("./commands/try");
const { startRoom } = require("./room");
const { printMemory } = require("./memory");

function printHelp() {
  console.log(`Fob

Usage:
  fob init                       Set up local Fob memory in this folder
  fob try                        Scan this project and open the local browser control panel
  fob scan                       Scan/import an existing project
  fob rescan                     Same as scan
  fob status                     Show project status
  fob doctor                     Check tools, project health, and context pressure
  fob memory                     Show saved memory and decisions
  fob start                      Open the one-terminal room
  fob serve                      Serve the local website on localhost
  fob daemon                     Run the local API/dashboard as a headless daemon
  fob pull <question>            Print a context packet for another AI
  fob push <note>                Save context; supports --decision, --pin, --preference, --conflict
  fob log                        Show recent continuity memory
  fob conflicts                  Show saved conflict resolutions
  fob mcp                        Run the MCP stdio server for this project
  fob mcp-test                   Verify MCP tools locally before client setup

Inside start:
  @claude <message>              Route to Claude
  @codex <message>               Route to Codex
  @both <message>                Ask both, then synthesize
  @debate <question>             Structured two-agent debate
  /remember <note>               Save stable project memory
  /preference <note>             Save a user/workflow preference
  /decide <decision>             Save a dated project decision
  /focus                         Show active focus
  /checkpoint [note]             Save a session checkpoint
  /handover [note]               Write CURRENT_STATE.md for future you
  /timeline                      Rebuild project timeline
  /why <topic>                   Show reasoning trail for a topic
  /packet <question>             Print a context packet for another AI
  /conflicts                     Show saved conflict resolutions
  /summary                       Show current session summary
  /help                          Show room commands
  /exit                          Leave the room
`);
}

async function main(argv) {
  const command = argv[2] || "help";
  const root = process.cwd();

  if (command === "help" || command === "--help" || command === "-h") {
    printHelp();
    return;
  }

  if (command === "init") {
    await initProject(root);
    return;
  }

  if (command === "try") {
    await tryCommand(root, argv.slice(3));
    return;
  }

  if (command === "scan" || command === "rescan" || command === "import") {
    await scanCommand(root);
    return;
  }

  if (command === "status") {
    await statusCommand(root);
    return;
  }

  if (command === "doctor") {
    await doctorCommand(root);
    return;
  }

  if (command === "memory") {
    await printMemory(root);
    return;
  }

  if (command === "pull") {
    await pullCommand(root, argv.slice(3));
    return;
  }

  if (command === "push") {
    await pushCommand(root, argv.slice(3));
    return;
  }

  if (command === "log") {
    await logCommand(root);
    return;
  }

  if (command === "conflicts") {
    await conflictsCommand(root);
    return;
  }

  if (command === "mcp") {
    await mcpCommand(root, argv.slice(3));
    return;
  }

  if (command === "mcp-test") {
    await mcpTestCommand(root, argv.slice(3));
    return;
  }

  if (command === "start") {
    await startRoom(root);
    return;
  }

  if (command === "serve") {
    await serveCommand(root, argv.slice(3));
    return;
  }

  if (command === "daemon") {
    await daemonCommand(root, argv.slice(3));
    return;
  }

  console.error(`Unknown command: ${command}`);
  printHelp();
  process.exitCode = 1;
}

module.exports = { main };
