const { attachPatch, createApproval, loadApprovals, updateApproval } = require("./approvals");
const { buildDiagnostics } = require("./diagnostics");
const { readText } = require("./fs-utils");
const {
  appendConflict,
  appendDecision,
  appendMemory,
  appendPin,
  appendPreference,
  loadContext,
  selectRelevantContext
} = require("./memory");
const { bridgePaths } = require("./paths");
const { updateScan } = require("./project");

const PROTOCOL_VERSION = "2025-11-25";

const TOOLS = [
  {
    name: "agent_bridge_status",
    title: "Fob Status",
    description: "Read project diagnostics, tool availability, git nudge, stale scan state, and context pressure.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false
    }
  },
  {
    name: "agent_bridge_pull_context",
    title: "Pull Relevant Context",
    description: "Select relevant saved Fob context for a question without calling an AI model.",
    inputSchema: {
      type: "object",
      properties: {
        question: { type: "string", description: "The question another AI needs context for." },
        maxItems: { type: "number", description: "Maximum saved context items to return." }
      },
      required: ["question"],
      additionalProperties: false
    }
  },
  {
    name: "agent_bridge_read_memory",
    title: "Read Fob Memory",
    description: "Read one local memory section: memory, preferences, decisions, conflicts, pins, currentState, timeline, stack, or structure.",
    inputSchema: {
      type: "object",
      properties: {
        section: {
          type: "string",
          enum: ["memory", "preferences", "decisions", "conflicts", "pins", "currentState", "timeline", "stack", "structure"]
        }
      },
      required: ["section"],
      additionalProperties: false
    }
  },
  {
    name: "agent_bridge_save_note",
    title: "Save Fob Note",
    description: "Save durable local context as memory, preference, decision, conflict, or pin.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["memory", "preference", "decision", "conflict", "pin"] },
        text: { type: "string", description: "Text to save." },
        label: { type: "string", description: "Optional label for pins/conflicts/decisions." }
      },
      required: ["kind", "text"],
      additionalProperties: false
    }
  },
  {
    name: "agent_bridge_current_state",
    title: "Current Project State",
    description: "Read the current handoff/state file and selected active task metadata.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false
    }
  },
  {
    name: "agent_bridge_rescan",
    title: "Rescan Project",
    description: "Refresh Fob's bounded project scan after files changed outside the tool.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false
    }
  },
  {
    name: "agent_bridge_list_approvals",
    title: "List File Edit Approvals",
    description: "List local file-edit approval requests.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false
    }
  },
  {
    name: "agent_bridge_create_approval",
    title: "Create File Edit Approval",
    description: "Create a pending file-edit approval request with intent, files, risk, and guardrails.",
    inputSchema: {
      type: "object",
      properties: {
        intent: { type: "string" },
        files: { type: "string", description: "Files likely touched, separated by commas or new lines." },
        risk: { type: "string", enum: ["low", "medium", "high"] },
        note: { type: "string" }
      },
      required: ["intent"],
      additionalProperties: false
    }
  },
  {
    name: "agent_bridge_update_approval",
    title: "Update File Edit Approval",
    description: "Set an approval request to approved, rejected, or pending.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        status: { type: "string", enum: ["approved", "rejected", "pending"] }
      },
      required: ["id", "status"],
      additionalProperties: false
    }
  },
  {
    name: "agent_bridge_attach_patch",
    title: "Attach Proposed Patch",
    description: "Attach a unified diff to an approval request for human review. This does not apply the patch or edit files.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        patch: { type: "string", description: "Unified diff proposed by the worker." }
      },
      required: ["id", "patch"],
      additionalProperties: false
    }
  }
];

function response(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function errorResponse(id, code, message) {
  return {
    jsonrpc: "2.0",
    id,
    error: { code, message }
  };
}

function writeMessage(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function toolResult(text, structuredContent = null) {
  const result = {
    content: [{ type: "text", text: String(text || "") }],
    isError: false
  };
  if (structuredContent) result.structuredContent = structuredContent;
  return result;
}

function toolError(message) {
  return {
    content: [{ type: "text", text: String(message || "Tool failed.") }],
    isError: true
  };
}

function memorySection(root, section) {
  const paths = bridgePaths(root);
  const map = {
    memory: paths.memory,
    preferences: paths.preferences,
    decisions: paths.decisions,
    conflicts: paths.conflicts,
    pins: paths.pins,
    currentState: paths.currentState,
    timeline: paths.timeline,
    stack: paths.stack,
    structure: paths.structure
  };
  if (!map[section]) throw new Error(`Unknown memory section: ${section}`);
  return readText(map[section], "");
}

function saveNote(root, args) {
  const kind = String(args.kind || "").trim();
  const text = String(args.text || "").trim();
  const label = String(args.label || "").trim();
  if (!text) throw new Error("Text is required.");

  if (kind === "memory") appendMemory(root, text);
  else if (kind === "preference") appendPreference(root, text);
  else if (kind === "decision") appendDecision(root, label ? `[${label}] ${text}` : text);
  else if (kind === "conflict") appendConflict(root, text, label);
  else if (kind === "pin") appendPin(root, text, label);
  else throw new Error("Kind must be memory, preference, decision, conflict, or pin.");

  return { ok: true, kind, label };
}

function callTool(root, name, args = {}) {
  if (name === "agent_bridge_status") {
    const diagnostics = buildDiagnostics(root);
    return toolResult(JSON.stringify(diagnostics, null, 2), diagnostics);
  }

  if (name === "agent_bridge_pull_context") {
    const question = String(args.question || "").trim();
    if (!question) return toolError("question is required.");
    const selected = selectRelevantContext(root, question, Number(args.maxItems || 10));
    return toolResult(selected.text, selected);
  }

  if (name === "agent_bridge_read_memory") {
    const section = String(args.section || "").trim();
    const text = memorySection(root, section);
    return toolResult(text || `No ${section} saved.`, { section, text });
  }

  if (name === "agent_bridge_save_note") {
    const saved = saveNote(root, args);
    return toolResult(`Saved ${saved.kind}${saved.label ? ` (${saved.label})` : ""}.`, saved);
  }

  if (name === "agent_bridge_current_state") {
    const context = loadContext(root);
    const paths = bridgePaths(root);
    const currentState = readText(paths.currentState, "");
    const payload = {
      activeTask: context.state.activeTask || null,
      updatedAt: context.state.updatedAt || null,
      currentState
    };
    return toolResult(JSON.stringify(payload, null, 2), payload);
  }

  if (name === "agent_bridge_rescan") {
    const { scan } = updateScan(root);
    return toolResult(`Project rescan complete. ${scan.name} context is current.`, scan);
  }

  if (name === "agent_bridge_list_approvals") {
    const approvals = loadApprovals(root);
    return toolResult(JSON.stringify(approvals, null, 2), { approvals });
  }

  if (name === "agent_bridge_create_approval") {
    const approval = createApproval(root, args);
    return toolResult(`Created approval request ${approval.id}.`, approval);
  }

  if (name === "agent_bridge_update_approval") {
    const approval = updateApproval(root, String(args.id || ""), String(args.status || ""));
    return toolResult(`Updated approval request ${approval.id} to ${approval.status}.`, approval);
  }

  if (name === "agent_bridge_attach_patch") {
    const approval = attachPatch(root, String(args.id || ""), String(args.patch || ""));
    return toolResult(`Attached proposed patch to ${approval.id}. Human approval is still required before apply.`, approval);
  }

  throw new Error(`Unknown tool: ${name}`);
}

function handleRequest(root, message) {
  if (!message || message.jsonrpc !== "2.0") {
    return errorResponse(message && message.id !== undefined ? message.id : null, -32600, "Invalid JSON-RPC message.");
  }

  if (message.id === undefined) {
    return null;
  }

  if (message.method === "initialize") {
    const requested = message.params && message.params.protocolVersion;
    return response(message.id, {
      protocolVersion: requested || PROTOCOL_VERSION,
      capabilities: {
        tools: { listChanged: false }
      },
      serverInfo: {
        name: "fob",
        title: "Fob",
        version: "0.1.0"
      }
    });
  }

  if (message.method === "ping") {
    return response(message.id, {});
  }

  if (message.method === "tools/list") {
    return response(message.id, { tools: TOOLS });
  }

  if (message.method === "tools/call") {
    try {
      const params = message.params || {};
      const result = callTool(root, params.name, params.arguments || {});
      return response(message.id, result);
    } catch (error) {
      return response(message.id, toolError(error.message));
    }
  }

  return errorResponse(message.id, -32601, `Method not found: ${message.method}`);
}

function handleJson(root, parsed) {
  if (Array.isArray(parsed)) {
    const responses = parsed.map((item) => handleRequest(root, item)).filter(Boolean);
    if (responses.length) writeMessage(responses);
    return;
  }

  const result = handleRequest(root, parsed);
  if (result) writeMessage(result);
}

function startMcpServer(root) {
  process.stderr.write(`Fob MCP server ready for ${root}\n`);
  process.stdin.setEncoding("utf8");
  let buffer = "";

  process.stdin.on("data", (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";

    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        handleJson(root, JSON.parse(line));
      } catch (error) {
        writeMessage(errorResponse(null, -32700, `Parse error: ${error.message}`));
      }
    }
  });
}

module.exports = {
  callTool,
  handleRequest,
  startMcpServer
};
