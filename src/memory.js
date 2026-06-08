const path = require("path");
const { appendText, exists, readJson, readText, writeJson, writeText } = require("./fs-utils");
const { bridgePaths } = require("./paths");
const { ensureBridgeFiles } = require("./project");

const PERFORMANCE_PROFILES = {
  fast: {
    label: "Fast",
    claudeEffort: "low",
    timeoutMs: 120000,
    responseDepth: "Be concise. Prefer short answers and immediate next actions.",
    limits: {
      memory: 2500,
      preferences: 1800,
      decisions: 2500,
      conflicts: 2500,
      contextSummary: 2500,
      stack: 2500,
      structure: 2500
    }
  },
  balanced: {
    label: "Balanced",
    claudeEffort: "medium",
    timeoutMs: 240000,
    responseDepth: "Balance speed with enough reasoning to make a defensible recommendation.",
    limits: {
      memory: 5000,
      preferences: 3500,
      decisions: 4500,
      conflicts: 4500,
      contextSummary: 4000,
      stack: 4500,
      structure: 5000
    }
  },
  deep: {
    label: "Deep",
    claudeEffort: "high",
    timeoutMs: 420000,
    responseDepth: "Reason more deeply. Surface tradeoffs, edge cases, and validation steps.",
    limits: {
      memory: 9000,
      preferences: 6000,
      decisions: 9000,
      conflicts: 9000,
      contextSummary: 7000,
      stack: 8000,
      structure: 10000
    }
  }
};

const STOP_WORDS = new Set([
  "about",
  "after",
  "again",
  "agent",
  "agentbridge",
  "bridge",
  "fob",
  "based",
  "before",
  "being",
  "both",
  "codex",
  "claude",
  "could",
  "from",
  "have",
  "into",
  "just",
  "like",
  "make",
  "more",
  "need",
  "should",
  "that",
  "their",
  "there",
  "these",
  "thing",
  "this",
  "today",
  "want",
  "what",
  "when",
  "where",
  "which",
  "with",
  "work",
  "working",
  "would",
  "your"
]);

function today() {
  return new Date().toISOString().slice(0, 10);
}

function timestampForFile() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function appendMemory(root, text) {
  const paths = ensureBridgeFiles(root);
  appendText(paths.memory, `\n## ${today()}\n\n- ${text.trim()}\n`);
}

function appendPreference(root, text) {
  const paths = ensureBridgeFiles(root);
  appendText(paths.preferences, `\n## ${today()}\n\n- ${text.trim()}\n`);
}

function appendDecision(root, text, rationale = "") {
  const paths = ensureBridgeFiles(root);
  const body = rationale.trim()
    ? `\n## ${today()}\n\n- Decision: ${text.trim()}\n- Rationale: ${rationale.trim()}\n`
    : `\n## ${today()}\n\n- ${text.trim()}\n`;
  appendText(paths.decisions, body);
}

function firstSection(text, label) {
  const pattern = new RegExp(`^${label}:\\s*([\\s\\S]*?)(?=\\n[A-Z][A-Za-z ]{1,40}:|$)`, "im");
  const match = String(text || "").match(pattern);
  return match && match[1] ? match[1].trim() : "";
}

function appendConflict(root, text, label = "") {
  const paths = ensureBridgeFiles(root);
  const clean = text.trim();
  const conflict = firstSection(clean, "Conflict") || firstSection(clean, "Conflict detected") || "Unspecified conflict";
  const resolution = firstSection(clean, "Resolution") || firstSection(clean, "Verdict") || "Resolution not specified";
  const status = firstSection(clean, "Status") || "unresolved";
  const suffix = label.trim() ? ` — ${label.trim()}` : "";
  const body = `\n## ${today()}${suffix}\n\n- Status: ${status}\n- Conflict: ${conflict}\n- Resolution: ${resolution}\n\n${clean}\n`;
  appendText(paths.conflicts, body);
}

function appendPin(root, text, label = "") {
  const paths = ensureBridgeFiles(root);
  const suffix = label.trim() ? ` (${label.trim()})` : "";
  appendText(paths.pins, `\n## ${today()}${suffix}\n\n- ${text.trim()}\n`);
}

function loadContext(root) {
  const paths = ensureBridgeFiles(root);
  return {
    project: readJson(paths.project, {}),
    permissions: readJson(paths.permissions, {}),
    state: readJson(paths.state, {}),
    agents: readText(paths.agents, ""),
    memory: readText(paths.memory, ""),
    preferences: readText(paths.preferences, ""),
    decisions: readText(paths.decisions, ""),
    conflicts: readText(paths.conflicts, ""),
    pins: readText(paths.pins, ""),
    contextSummary: readText(paths.contextSummary, ""),
    stack: readText(paths.stack, ""),
    structure: readText(paths.structure, "")
  };
}

function getPerformanceProfile(contextOrProject) {
  const project = contextOrProject.project || contextOrProject || {};
  const profileName = project.performance && project.performance.profile;
  return PERFORMANCE_PROFILES[profileName] || PERFORMANCE_PROFILES.balanced;
}

function truncate(text, limit) {
  if (!text) return "";
  if (text.length <= limit) return text;
  return `${text.slice(0, limit)}\n\n[Truncated by Fob: ${text.length - limit} characters omitted]`;
}

function tokenize(text) {
  return [...new Set(
    String(text || "")
      .toLowerCase()
      .replace(/[`*_#()[\]{}:;,.!?'"=<>/\\|-]/g, " ")
      .split(/\s+/)
      .map((word) => word.trim())
      .filter((word) => word.length >= 4)
      .filter((word) => !STOP_WORDS.has(word))
  )];
}

function splitContextItems(source, text) {
  const items = [];
  let currentHeading = "";

  for (const rawLine of String(text || "").split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^#{1,6}\s+/.test(line)) {
      currentHeading = line.replace(/^#{1,6}\s+/, "").trim();
      continue;
    }
    if (!/^[-*]\s+/.test(line) && !/^Decision:/.test(line) && !/^Rationale:/.test(line)) continue;

    const cleaned = line.replace(/^[-*]\s+/, "").trim();
    if (!cleaned) continue;
    items.push({
      source,
      heading: currentHeading,
      text: cleaned,
      recency: items.length
    });
  }

  return items;
}

function scoreItem(item, queryTokens) {
  const haystack = tokenize(`${item.heading} ${item.text}`);
  const haystackSet = new Set(haystack);
  let score = 0;

  for (const token of queryTokens) {
    if (haystackSet.has(token)) score += 4;
    if (item.text.toLowerCase().includes(token)) score += 1;
  }

  if (/decision|tagline|onboarding|demo|target|user|roadmap|windows|dashboard|context|memory|performance|limits|compact/i.test(item.text)) {
    score += 2;
  }

  score += Math.min(item.recency / 1000, 1);
  return score;
}

function selectRelevantContext(root, userMessage, maxItems = 8) {
  const context = loadContext(root);
  const queryTokens = tokenize(userMessage);
  if (!queryTokens.length) {
    return {
      queryTokens,
      items: [],
      text: "No relevant context selected."
    };
  }

  const allItems = [
    ...splitContextItems("memory.md", context.memory),
    ...splitContextItems("preferences.md", context.preferences),
    ...splitContextItems("decisions.md", context.decisions),
    ...splitContextItems("conflicts.md", context.conflicts),
    ...splitContextItems("pins.md", context.pins),
    ...splitContextItems("context-summary.md", context.contextSummary)
  ];

  const scored = allItems
    .map((item) => ({
      ...item,
      score: scoreItem(item, queryTokens)
    }))
    .filter((item) => item.score >= 3)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxItems);

  const text = scored.length
    ? scored
      .map((item) => `- [${item.source}${item.heading ? ` / ${item.heading}` : ""}] ${item.text}`)
      .join("\n")
    : "No relevant context selected.";

  return {
    queryTokens,
    items: scored,
    text
  };
}

function buildContextPacket(root, target, userMessage, purpose = "respond") {
  const context = loadContext(root);
  const performance = getPerformanceProfile(context);
  const limits = performance.limits;
  const relevantContext = selectRelevantContext(root, userMessage, 8);
  const role =
    target === "claude"
      ? "Claude role: planning, product thinking, UX critique, writing, review, and decision support."
      : "Codex role: technical feasibility, implementation planning, debugging, code review, and build realism.";

  return `You are ${target === "claude" ? "Claude" : "Codex"} working inside Fob.

Fob is the local base. You are a worker inside it. Fob owns project memory, decisions, permissions, routing, and synthesis.

${role}

Purpose: ${purpose}
Performance profile: ${performance.label}
Response depth: ${performance.responseDepth}

Behavior rules:
- Stay focused on the user's current request.
- Start with the Relevant context block when it contains matching items. Treat it as higher priority than the bulk memory sections.
- Use the project context below, but do not assume it is complete.
- If you rely on saved memory, preferences, decisions, stack, or structure, make that visible with a short first line like "Using saved decision: ..." or "Using saved memory: ...".
- If no saved context is relevant, skip the citation line.
- Do not modify files unless the user explicitly asks and Fob has approved the edit path.
- Prefer concrete recommendations, risks, and next actions.
- If something sounds like a durable preference or decision, include a short "Save candidate:" line.
- Keep the response concise enough to be useful in a terminal.

Project:
${JSON.stringify(context.project, null, 2)}

Permissions:
${JSON.stringify(context.permissions, null, 2)}

Relevant context selected by Fob:
${relevantContext.text}

Saved memory:
${truncate(context.memory, limits.memory)}

Preferences:
${truncate(context.preferences, limits.preferences)}

Decisions:
${truncate(context.decisions, limits.decisions)}

Conflict resolutions:
${truncate(context.conflicts, limits.conflicts)}

Pinned notes:
${truncate(context.pins, Math.min(limits.memory, 3000))}

Context summary:
${truncate(context.contextSummary, limits.contextSummary)}

Stack:
${truncate(context.stack, limits.stack)}

Structure:
${truncate(context.structure, limits.structure)}

Current user message:
${userMessage}
`;
}

function approxTokens(chars) {
  return Math.ceil(chars / 4);
}

function estimateContext(root, sampleMessage = "Estimate Fob context limits.") {
  const context = loadContext(root);
  const performance = getPerformanceProfile(context);
  const limits = performance.limits;
  const claudePacket = buildContextPacket(root, "claude", sampleMessage, "limit estimate");
  const codexPacket = buildContextPacket(root, "codex", sampleMessage, "limit estimate");
  const relevantContext = selectRelevantContext(root, sampleMessage, 8);
  const sections = [
    ["memory.md", context.memory.length, limits.memory],
    ["preferences.md", context.preferences.length, limits.preferences],
    ["decisions.md", context.decisions.length, limits.decisions],
    ["conflicts.md", context.conflicts.length, limits.conflicts],
    ["pins.md", context.pins.length, Math.min(limits.memory, 3000)],
    ["context-summary.md", context.contextSummary.length, limits.contextSummary],
    ["stack.md", context.stack.length, limits.stack],
    ["structure.md", context.structure.length, limits.structure]
  ];

  return {
    profile: performance,
    profileName: context.project.performance && context.project.performance.profile || "balanced",
    relevantContext,
    sections: sections.map(([name, chars, limit]) => ({
      name,
      chars,
      approxTokens: approxTokens(chars),
      limit,
      truncated: chars > limit
    })),
    packets: {
      claudeChars: claudePacket.length,
      claudeApproxTokens: approxTokens(claudePacket.length),
      codexChars: codexPacket.length,
      codexApproxTokens: approxTokens(codexPacket.length)
    }
  };
}

function recentLines(text, maxLines = 35) {
  const lines = String(text || "")
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.trim());
  return lines.slice(Math.max(0, lines.length - maxLines)).join("\n");
}

function formatRelevantItems(items) {
  if (!items.length) return "No matching saved context found.";
  return items
    .map((item) => `- [${item.source}${item.heading ? ` / ${item.heading}` : ""}] ${item.text}`)
    .join("\n");
}

function compactContext(root, note = "") {
  const paths = ensureBridgeFiles(root);
  const context = loadContext(root);
  const body = `# Fob Context Summary

Updated: ${new Date().toISOString()}

This summary is generated locally so compaction is fast and does not spend model tokens. It keeps the freshest project context visible without rewriting the source memory files.

## Active Task

${context.state.activeTask || "None"}

## User Note

${note || "No manual note provided."}

## Recent Decisions

${recentLines(context.decisions, 45) || "No decisions saved."}

## Recent Conflict Resolutions

${recentLines(context.conflicts, 45) || "No conflict resolutions saved."}

## Recent Preferences

${recentLines(context.preferences, 25) || "No preferences saved."}

## Recent Memory

${recentLines(context.memory, 30) || "No memory saved."}
`;
  writeText(paths.contextSummary, body);
  return paths.contextSummary;
}

function createHandover(root, note = "") {
  const paths = ensureBridgeFiles(root);
  const context = loadContext(root);
  const focus = note || context.state.activeTask || "No active task recorded.";
  const relevant = selectRelevantContext(root, focus, 10);
  const body = `# Current State

Updated: ${new Date().toISOString()}

## Current Focus

${focus}

## What Changed

- Review the latest session logs and git diff for concrete code changes.
- Update this section after each significant work session.

## Why It Changed

${formatRelevantItems(relevant.items)}

## Decisions To Preserve

${recentLines(context.decisions, 30) || "No decisions saved."}

## Conflict Resolutions To Preserve

${recentLines(context.conflicts, 24) || "No conflict resolutions saved."}

## Open Questions

- What should be validated next?
- What assumptions are still untested?

## Next Step

- Run \`/context <next question>\` before asking another agent.
- Run \`/checkpoint <note>\` after the next meaningful decision.
`;

  writeText(paths.currentState, body);
  appendText(paths.timelineEvents, `\n## ${new Date().toISOString()}\n\n- Handover updated: ${focus}\n`);
  return paths.currentState;
}

function buildTimeline(root) {
  const paths = ensureBridgeFiles(root);
  const context = loadContext(root);
  const lines = [
    "# Project Timeline",
    "",
    `Updated: ${new Date().toISOString()}`,
    "",
    "## Recent Decisions",
    "",
    recentLines(context.decisions, 60) || "No decisions saved.",
    "",
    "## Recent Conflict Resolutions",
    "",
    recentLines(context.conflicts, 60) || "No conflict resolutions saved.",
    "",
    "## Recent Checkpoints And Handovers",
    "",
    readText(paths.timelineEvents, "No timeline events saved.").trim()
  ];
  writeText(paths.timeline, `${lines.join("\n")}\n`);
  return paths.timeline;
}

function explainWhy(root, topic) {
  const selected = selectRelevantContext(root, topic, 12);
  const lines = [
    `Reasoning trail for: ${topic}`,
    "",
    selected.items.length
      ? "Relevant saved context:"
      : "No matching saved context found.",
    "",
    formatRelevantItems(selected.items),
    "",
    "Next step:",
    "- If this is still unclear, ask `@both why did we decide this and what should change?`"
  ];
  return lines.join("\n");
}

function setActiveTask(root, text) {
  const paths = ensureBridgeFiles(root);
  const state = exists(paths.state) ? readJson(paths.state, {}) : {};
  state.activeTask = text.trim() || state.activeTask || null;
  state.updatedAt = new Date().toISOString();
  writeJson(paths.state, state);
}

function saveCheckpoint(root, note, sessionId = null) {
  const paths = ensureBridgeFiles(root);
  const id = sessionId || `manual-${timestampForFile()}`;
  const checkpointDir = path.join(paths.runsDir, id, "checkpoints");
  const file = path.join(checkpointDir, `checkpoint-${timestampForFile()}.md`);
  const context = loadContext(root);
  const body = `# Checkpoint

Created: ${new Date().toISOString()}

## Current Task

${context.state.activeTask || "None"}

## Note

${note || "Manual checkpoint."}

## Do Not Forget

- Fob owns memory, decisions, permissions, and synthesis.
- Claude and Codex are workers inside the room.
`;
  writeText(file, body);
  return file;
}

async function printMemory(root) {
  const context = loadContext(root);
  console.log("# Memory");
  console.log(context.memory.trim() || "No memory saved.");
  console.log("");
  console.log("# Preferences");
  console.log(context.preferences.trim() || "No preferences saved.");
  console.log("");
  console.log("# Decisions");
  console.log(context.decisions.trim() || "No decisions saved.");
  console.log("");
  console.log("# Conflict Resolutions");
  console.log(context.conflicts.trim() || "No conflict resolutions saved.");
  console.log("");
  console.log("# Pinned Notes");
  console.log(context.pins.trim() || "No pinned notes saved.");
}

module.exports = {
  appendDecision,
  appendConflict,
  appendMemory,
  appendPin,
  appendPreference,
  buildContextPacket,
  compactContext,
  createHandover,
  estimateContext,
  explainWhy,
  getPerformanceProfile,
  buildTimeline,
  loadContext,
  printMemory,
  saveCheckpoint,
  selectRelevantContext,
  setActiveTask,
  truncate
};
