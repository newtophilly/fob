const readline = require("readline");
const { stdin: input, stdout: output } = require("process");
const { askClaude, askCodex, resolveConflict, synthesize } = require("./agents");
const { bold, colorImportantLines, cyan, dim, green, yellow } = require("./colors");
const {
  appendConflict,
  appendDecision,
  appendMemory,
  appendPreference,
  buildTimeline,
  compactContext,
  createHandover,
  estimateContext,
  explainWhy,
  loadContext,
  printMemory,
  saveCheckpoint,
  selectRelevantContext,
  setActiveTask
} = require("./memory");
const { bridgePaths } = require("./paths");
const { readJson, writeJson } = require("./fs-utils");
const { ensureBridgeFiles, updateScan } = require("./project");
const { createSession, logSession } = require("./session");

function printRoomHelp() {
  console.log(`Room commands:

Agent routing:
  @claude <message>      Ask Claude
  @codex <message>       Ask Codex
  @both <message>        Ask both, then synthesize
  @debate <question>     Structured Claude/Codex debate
  @resolve <question>    Resolve disagreement into durable conflict memory

Memory:
  /remember <note>       Save stable project memory
  /preference <note>     Save a user/workflow preference
  /decide <decision>     Save a project decision
  /memory                Show memory, preferences, decisions, conflicts, and pins
  /conflicts             Show saved conflict resolutions
  /checkpoint [note]     Save current checkpoint
  /compact [note]        Create a fast local context summary
  /context <question>    Preview relevant context selection
  /packet <question>     Print a copy-ready context packet for another AI
  /handover [note]       Write CURRENT_STATE.md for future you
  /timeline              Rebuild and show project timeline
  /why <topic>           Show the reasoning trail for a decision/topic

Project:
  /focus                 Show active task and policies
  /limits                Show context pressure and current limits
  /performance [level]   Show or set fast, balanced, or deep mode
  /scan                  Rescan/import this folder
  /summary               Show session summary
  /help                  Show this help
  /exit                  Leave the room
`);
}

function printSection(title, text) {
  console.log("");
  console.log(bold(cyan(`=== ${title} ===`)));
  console.log(colorImportantLines((text || "").trim() || "(no response)"));
}

async function askYesNo(rl, question) {
  if (!process.stdin.isTTY) return false;
  return new Promise((resolve) => {
    rl.question(`${yellow(question)} `, (answer) => {
      const normalized = answer.trim().toLowerCase();
      resolve(normalized === "y" || normalized === "yes");
    });
  });
}

function stripPrefix(line, prefix) {
  return line.slice(prefix.length).trim();
}

function printLimits(root) {
  const estimate = estimateContext(root);
  console.log("");
  console.log(bold(cyan("Context and limits")));
  console.log(`- Performance: ${estimate.profile.label}`);
  console.log(`- Claude effort: ${estimate.profile.claudeEffort}`);
  console.log(`- Command timeout: ${Math.round(estimate.profile.timeoutMs / 1000)}s`);
  console.log(`- Claude packet estimate: ${estimate.packets.claudeApproxTokens} tokens (${estimate.packets.claudeChars} chars)`);
  console.log(`- Codex packet estimate: ${estimate.packets.codexApproxTokens} tokens (${estimate.packets.codexChars} chars)`);
  console.log("");
  console.log("Local context sections:");
  for (const section of estimate.sections) {
    const status = section.truncated ? yellow("truncated") : green("ok");
    console.log(`- ${section.name}: ${section.approxTokens} est tokens, ${section.chars}/${section.limit} chars sent (${status})`);
  }
  console.log("");
  console.log("What truncated means:");
  console.log("- Nothing was deleted from disk.");
  console.log("- Fob kept the source file intact and sent only the configured slice for this agent call.");
  console.log("- Use /compact to create a shorter summary when decisions or memory get noisy.");
  console.log("");
  console.log(dim("Provider rate limits and remaining account quota are not exposed reliably by the Claude/Codex CLIs yet."));
  console.log(dim("Fob shows its own context pressure and truncation instead."));
  console.log(dim("Use /context <question> to preview which saved memories and decisions match a real prompt."));
}

function printRelevantContext(root, question) {
  if (!question) {
    console.log("Usage: /context <question>");
    return;
  }

  const selected = selectRelevantContext(root, question, 10);
  console.log("");
  console.log(bold(cyan("Relevant context preview")));
  console.log(`Question: ${question}`);
  console.log(`Keywords: ${selected.queryTokens.join(", ") || "none"}`);
  console.log("");

  if (!selected.items.length) {
    console.log("No relevant context selected.");
    return;
  }

  for (const item of selected.items) {
    const heading = item.heading ? ` / ${item.heading}` : "";
    console.log(`- ${item.source}${heading} [score ${item.score.toFixed(1)}]`);
    console.log(`  ${item.text}`);
  }
}

function printExternalPacket(root, question) {
  if (!question) {
    console.log("Usage: /packet <question>");
    return;
  }

  const selected = selectRelevantContext(root, question, 10);
  const packet = [
    "Use this project context to answer the question.",
    "",
    `Question: ${question}`,
    "",
    "Relevant saved context:",
    selected.text || "No relevant context selected.",
    "",
    "Answer requirements:",
    "- Be direct and practical.",
    "- If the saved context is not enough, say what is missing.",
    "- Do not assume access to local files unless I paste them."
  ].join("\n");

  console.log("");
  console.log(bold(cyan("Context packet for another AI")));
  console.log(packet);
}

function printConflicts(root) {
  const context = loadContext(root);
  console.log("# Conflict Resolutions");
  console.log(context.conflicts.trim() || "No conflict resolutions saved.");
}

function setPerformance(root, level) {
  const normalized = String(level || "").toLowerCase();
  const allowed = new Set(["fast", "balanced", "deep"]);
  const paths = bridgePaths(root);
  const project = readJson(paths.project, {});

  if (!normalized) {
    const current = project.performance && project.performance.profile || "balanced";
    console.log("");
    console.log(bold(cyan("Performance")));
    console.log(`Current: ${current}`);
    console.log("- fast: shorter context, lower Claude effort, shorter timeout");
    console.log("- balanced: default context and medium effort");
    console.log("- deep: larger context, higher Claude effort, longer timeout");
    console.log("Usage: /performance fast | balanced | deep");
    return;
  }

  if (!allowed.has(normalized)) {
    console.log("Usage: /performance fast | balanced | deep");
    return;
  }

  project.performance = project.performance || {};
  project.performance.profile = normalized;
  project.updatedAt = new Date().toISOString();
  writeJson(paths.project, project);
  console.log(`Performance set to ${normalized}.`);
}

async function handleSlash(root, session, line) {
  const [command, ...rest] = line.split(" ");
  const text = rest.join(" ").trim();

  if (command === "/help") {
    printRoomHelp();
    return { exit: false };
  }

  if (command === "/remember") {
    if (!text) {
      console.log("Usage: /remember <note>");
      return { exit: false };
    }
    appendMemory(root, text);
    logSession(session, "Bridge", `Saved memory: ${text}`);
    console.log("Saved to memory.");
    return { exit: false };
  }

  if (command === "/preference") {
    if (!text) {
      console.log("Usage: /preference <note>");
      return { exit: false };
    }
    appendPreference(root, text);
    logSession(session, "Bridge", `Saved preference: ${text}`);
    console.log("Saved to preferences.");
    return { exit: false };
  }

  if (command === "/decide") {
    if (!text) {
      console.log("Usage: /decide <decision>");
      return { exit: false };
    }
    appendDecision(root, text);
    logSession(session, "Bridge", `Saved decision: ${text}`);
    console.log("Saved to decisions.");
    return { exit: false };
  }

  if (command === "/memory") {
    await printMemory(root);
    return { exit: false };
  }

  if (command === "/conflicts") {
    printConflicts(root);
    return { exit: false };
  }

  if (command === "/focus") {
    const context = loadContext(root);
    console.log("");
    console.log("Current focus");
    console.log(`- Active task: ${context.state.activeTask || "none"}`);
    console.log(`- Mode: ${context.project.mode || "mixed"}`);
    console.log(`- File edits: ${context.permissions.fileEdits || "not set"}`);
    console.log(`- Git: ${context.permissions.git || "not set"}`);
    return { exit: false };
  }

  if (command === "/checkpoint") {
    const file = saveCheckpoint(root, text || "Manual checkpoint from room.", session.id);
    logSession(session, "Bridge", `Saved checkpoint: ${file}`);
    console.log(`Checkpoint saved: ${file}`);
    return { exit: false };
  }

  if (command === "/compact") {
    const file = compactContext(root, text);
    logSession(session, "Bridge", `Compacted context: ${file}`);
    console.log(`Context summary updated: ${file}`);
    console.log("Compaction was local and fast. Source memory files were not rewritten.");
    return { exit: false };
  }

  if (command === "/context") {
    printRelevantContext(root, text);
    return { exit: false };
  }

  if (command === "/packet") {
    printExternalPacket(root, text);
    logSession(session, "Bridge", `Built external AI packet for: ${text}`);
    return { exit: false };
  }

  if (command === "/handover") {
    const file = createHandover(root, text);
    logSession(session, "Bridge", `Handover updated: ${file}`);
    console.log(`Handover updated: ${file}`);
    console.log("This is the future-you file: current focus, why, decisions, open questions, and next step.");
    return { exit: false };
  }

  if (command === "/timeline") {
    const file = buildTimeline(root);
    logSession(session, "Bridge", `Timeline rebuilt: ${file}`);
    console.log(`Timeline rebuilt: ${file}`);
    const context = loadContext(root);
    console.log("");
    console.log("Recent timeline context:");
    console.log(context.decisions.split("\n").filter((item) => item.trim()).slice(-12).join("\n") || "No decisions saved.");
    return { exit: false };
  }

  if (command === "/why") {
    if (!text) {
      console.log("Usage: /why <topic>");
      return { exit: false };
    }
    const result = explainWhy(root, text);
    console.log("");
    console.log(colorImportantLines(result));
    logSession(session, "Bridge", result);
    return { exit: false };
  }

  if (command === "/scan") {
    const { scan } = updateScan(root);
    logSession(session, "Bridge", `Rescanned project: ${scan.name}`);
    console.log(`Scan updated. Framework: ${scan.framework || "not detected"}, confidence: ${scan.confidence}`);
    return { exit: false };
  }

  if (command === "/limits") {
    printLimits(root);
    return { exit: false };
  }

  if (command === "/performance") {
    setPerformance(root, text);
    return { exit: false };
  }

  if (command === "/summary") {
    const context = loadContext(root);
    console.log("");
    console.log("Session summary");
    console.log(`- Session: ${session.id}`);
    console.log(`- Project: ${context.project.name || "Untitled Project"}`);
    console.log(`- Active task: ${context.state.activeTask || "none"}`);
    console.log("- Memory files: .agent-bridge/memory.md, decisions.md, conflicts.md, preferences.md");
    return { exit: false };
  }

  if (command === "/exit" || command === "/quit") {
    return { exit: true };
  }

  console.log(`Unknown command: ${command}`);
  console.log("Use /help for commands.");
  return { exit: false };
}

async function routeSingle(root, session, agent, message) {
  if (!message) {
    console.log(`Usage: @${agent} <message>`);
    return;
  }

  setActiveTask(root, message);
  logSession(session, "You", `@${agent} ${message}`);
  console.log(`Routing to ${agent === "claude" ? "Claude" : "Codex"}...`);

  const result = agent === "claude"
    ? await askClaude(root, message, "single-agent response")
    : await askCodex(root, message, "single-agent response");

  printSection(agent === "claude" ? "Claude" : "Codex", result.text);
  logSession(session, agent === "claude" ? "Claude" : "Codex", result.text);

  if (!result.ok) {
    console.log("");
    console.log("The agent command returned a non-zero exit. Check auth, network, or CLI configuration.");
  }
}

async function routeBoth(root, session, message, mode, rl) {
  if (!message) {
    console.log(`Usage: @${mode} <message>`);
    return;
  }

  setActiveTask(root, message);
  logSession(session, "You", `@${mode} ${message}`);

  const claudeMessage = mode === "debate"
    ? `Structured debate question: ${message}

Take the product, UX, strategy, and reasoning side. Include: position, strongest reason, biggest risk, what would change your mind.`
    : message;

  const codexMessage = mode === "debate"
    ? `Structured debate question: ${message}

Take the technical feasibility, implementation, architecture, and build-realism side. Include: position, strongest reason, biggest risk, what would change your mind.`
    : message;

  console.log(`Routing to Claude and Codex${mode === "debate" ? " for debate" : ""}...`);
  const [claude, codex] = await Promise.all([
    askClaude(root, claudeMessage, mode === "debate" ? "debate position" : "parallel response"),
    askCodex(root, codexMessage, mode === "debate" ? "debate position" : "parallel response")
  ]);

  printSection("Claude", claude.text);
  printSection("Codex", codex.text);
  logSession(session, "Claude", claude.text);
  logSession(session, "Codex", codex.text);

  console.log("");
  console.log("Synthesizing...");
  const synthesis = await synthesize(root, message, claude.text, codex.text, mode);
  printSection("Fob Synthesis", synthesis);
  logSession(session, "Fob Synthesis", synthesis);

  const save = await askYesNo(rl, "Save this synthesis as a decision? (y/N)");
  if (save) {
    appendDecision(root, `Synthesis for: ${message}`, synthesis);
    console.log("Saved synthesis to decisions.");
  }

  if (!claude.ok || !codex.ok) {
    console.log("");
    console.log("At least one agent command returned a non-zero exit. Check auth, network, or CLI configuration.");
  }
}

async function routeResolve(root, session, message, rl) {
  if (!message) {
    console.log("Usage: @resolve <question>");
    return;
  }

  setActiveTask(root, message);
  logSession(session, "You", `@resolve ${message}`);

  const claudeMessage = `Conflict-resolution request: ${message}

Take the product, UX, strategy, and reasoning side. Name your position, evidence, assumptions, risks, and what would change your mind.`;

  const codexMessage = `Conflict-resolution request: ${message}

Take the technical feasibility, architecture, dependency, implementation, and build-risk side. Name your position, evidence, assumptions, risks, and what would change your mind.`;

  console.log("Routing to Claude and Codex for conflict resolution...");
  const [claude, codex] = await Promise.all([
    askClaude(root, claudeMessage, "conflict position"),
    askCodex(root, codexMessage, "conflict position")
  ]);

  printSection("Claude Position", claude.text);
  printSection("Codex Position", codex.text);
  logSession(session, "Claude Position", claude.text);
  logSession(session, "Codex Position", codex.text);

  console.log("");
  console.log("Resolving conflict...");
  const resolution = await resolveConflict(root, message, claude.text, codex.text);
  printSection("Fob Conflict Resolution", resolution);
  logSession(session, "Fob Conflict Resolution", resolution);

  const save = await askYesNo(rl, "Save this conflict resolution? (y/N)");
  if (save) {
    appendConflict(root, `Question: ${message}\n\n${resolution}`, message.slice(0, 80));
    console.log("Saved conflict resolution.");
  }

  if (!claude.ok || !codex.ok) {
    console.log("");
    console.log("At least one agent command returned a non-zero exit. Check auth, network, or CLI configuration.");
  }
}

async function startRoom(root) {
  ensureBridgeFiles(root);
  const session = createSession(root);

  console.log(bold(green("Fob room started.")));
  console.log("Your local base for AI-assisted work.");
  console.log(bold("What are we working on today?"));
  console.log(`${dim("Try:")} ${cyan("@both <product question>")} ${dim("or")} ${cyan("@resolve <tradeoff>")}`);
  console.log(`${dim("Use")} ${cyan("/help")} ${dim("for all commands.")}`);
  console.log(`${dim("Session log:")} .agent-bridge/sessions/${session.id}.md`);
  console.log("");

  const rl = readline.createInterface({
    input,
    output,
    terminal: process.stdin.isTTY
  });

  try {
    if (process.stdin.isTTY) rl.setPrompt(cyan("fob> "));
    if (process.stdin.isTTY) rl.prompt();

    for await (const line of rl) {
      const trimmed = line.trim();
      if (!trimmed) {
        if (process.stdin.isTTY) rl.prompt();
        continue;
      }

      if (trimmed.startsWith("/")) {
        const result = await handleSlash(root, session, trimmed);
        if (result.exit) break;
        if (process.stdin.isTTY) rl.prompt();
        continue;
      }

      if (trimmed.startsWith("@claude")) {
        await routeSingle(root, session, "claude", stripPrefix(trimmed, "@claude"));
        if (process.stdin.isTTY) rl.prompt();
        continue;
      }

      if (trimmed.startsWith("@codex")) {
        await routeSingle(root, session, "codex", stripPrefix(trimmed, "@codex"));
        if (process.stdin.isTTY) rl.prompt();
        continue;
      }

      if (trimmed.startsWith("@both")) {
        await routeBoth(root, session, stripPrefix(trimmed, "@both"), "both", rl);
        if (process.stdin.isTTY) rl.prompt();
        continue;
      }

      if (trimmed.startsWith("@debate")) {
        await routeBoth(root, session, stripPrefix(trimmed, "@debate"), "debate", rl);
        if (process.stdin.isTTY) rl.prompt();
        continue;
      }

      if (trimmed.startsWith("@resolve")) {
        await routeResolve(root, session, stripPrefix(trimmed, "@resolve"), rl);
        if (process.stdin.isTTY) rl.prompt();
        continue;
      }

      if (trimmed.startsWith("@bridge") || trimmed.startsWith("@fob")) {
        const prefix = trimmed.startsWith("@fob") ? "@fob" : "@bridge";
        const message = stripPrefix(trimmed, prefix);
        logSession(session, "You", `${prefix} ${message}`);
        console.log("Fob handles routing, memory, decisions, conflicts, checkpoints, and approvals.");
        console.log("Use @claude, @codex, @both, @debate, @resolve, /remember, /decide, or /focus.");
        if (process.stdin.isTTY) rl.prompt();
        continue;
      }

      console.log("No route selected. Start with @claude, @codex, @both, @debate, @resolve, or use /help.");
      if (process.stdin.isTTY) rl.prompt();
    }
  } finally {
    rl.close();
    logSession(session, "Bridge", `Session ended: ${new Date().toISOString()}`);
    console.log("");
    console.log("Fob room closed.");
  }
}

module.exports = { startRoom };
