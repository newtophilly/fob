const fs = require("fs");
const http = require("http");
const path = require("path");
const { askClaude, askCodex, resolveConflict, synthesize } = require("../agents");
const { attachPatch, createApproval, getApproval, loadApprovals, updateApproval, updatePatchStatus } = require("../approvals");
const { buildDiagnostics } = require("../diagnostics");
const { readJson, readText, toPosix, writeJson } = require("../fs-utils");
const { applyUnifiedPatch, commitChanges, getGitDiff, pushChanges } = require("../git-actions");
const {
  appendConflict,
  appendDecision,
  appendMemory,
  appendPin,
  appendPreference,
  buildTimeline,
  compactContext,
  createHandover,
  selectRelevantContext
} = require("../memory");
const { bridgePaths } = require("../paths");
const { ensureBridgeFiles, updateScan } = require("../project");
const { createSession, logSession } = require("../session");
const { createProjectWatcher } = require("../watcher");

const TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8"
};

const routeJobs = new Map();
let routeJobCounter = 0;

function parsePort(argv) {
  const portFlag = argv.findIndex((item) => item === "--port" || item === "-p");
  if (portFlag >= 0 && argv[portFlag + 1]) return Number(argv[portFlag + 1]);
  return Number(process.env.AGENT_BRIDGE_PORT || 8787);
}

function elapsedLabel(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function newRouteJob(body) {
  routeJobCounter += 1;
  const id = `route-${Date.now()}-${routeJobCounter}`;
  const now = new Date().toISOString();
  return {
    id,
    target: String(body.target || "").toLowerCase(),
    message: String(body.message || "").trim(),
    status: "queued",
    createdAt: now,
    updatedAt: now,
    progress: [],
    result: null,
    error: null
  };
}

function addRouteProgress(job, stage, message) {
  const now = new Date();
  const created = new Date(job.createdAt);
  const event = {
    at: now.toISOString(),
    elapsedMs: now.getTime() - created.getTime(),
    stage,
    message
  };
  job.progress.push(event);
  job.updatedAt = event.at;
  console.log(`[Fob] ${job.id} +${elapsedLabel(event.elapsedMs)} ${message}`);
}

function serializeJob(job) {
  return {
    id: job.id,
    target: job.target,
    status: job.status,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    progress: job.progress,
    result: job.result,
    error: job.error
  };
}

function cleanupRouteJobs() {
  const cutoff = Date.now() - 1000 * 60 * 60;
  for (const [id, job] of routeJobs.entries()) {
    if (new Date(job.updatedAt).getTime() < cutoff) {
      routeJobs.delete(id);
    }
  }
}

function safeJoin(root, requestPath) {
  const cleanPath = decodeURIComponent(requestPath.split("?")[0]).replace(/^\/+/, "");
  const target = path.normalize(path.join(root, cleanPath || "index.html"));
  if (!target.startsWith(root)) return null;
  return target;
}

function sendJson(res, value) {
  res.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(value, null, 2));
}

function sendEvent(res, event, value) {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(value)}\n\n`);
}

function sendError(res, status, message) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify({ error: message }, null, 2));
}

function readJsonBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let body = "";

    req.on("data", (chunk) => {
      body += chunk.toString();
      if (body.length > limit) {
        reject(new Error("Request body is too large."));
        req.destroy();
      }
    });

    req.on("end", () => {
      if (!body.trim()) {
        resolve({});
        return;
      }

      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error("Expected a JSON request body."));
      }
    });

    req.on("error", reject);
  });
}

function truncateText(text, limit = 2400) {
  const value = String(text || "").trim();
  if (value.length <= limit) return value;
  return `${value.slice(0, limit).trim()}\n\n[${value.length - limit} more characters in local memory]`;
}

function safeName(name) {
  return String(name || "attachment")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120) || "attachment";
}

function isLikelyTextFile(file) {
  return /\.(txt|md|markdown|json|js|ts|tsx|jsx|swift|kt|java|py|rb|go|rs|html|css|scss|xml|yaml|yml|toml|sh|zsh|log)$/i.test(file);
}

function projectFileContext(root, body) {
  const raw = Array.isArray(body.files) ? body.files.join("\n") : String(body.files || "");
  const requested = raw.split(/\n|,/).map((item) => item.trim()).filter(Boolean);
  if (!requested.length) throw new Error("List at least one project-relative file path.");

  const rootPath = path.resolve(root);
  const items = [];
  for (const rel of requested.slice(0, 12)) {
    const target = path.resolve(rootPath, rel);
    const relative = path.relative(rootPath, target);
    if (path.isAbsolute(rel) || relative.startsWith("..") || path.isAbsolute(relative)) {
      items.push({ path: rel, ok: false, error: "Rejected: outside project root." });
      continue;
    }
    if (!fs.existsSync(target)) {
      items.push({ path: rel, ok: false, error: "Not found." });
      continue;
    }
    const stat = fs.statSync(target);
    if (!stat.isFile()) {
      items.push({ path: rel, ok: false, error: "Not a file." });
      continue;
    }
    if (stat.size > 250000) {
      items.push({ path: rel, ok: false, error: "Too large. Paste a smaller excerpt or ask for a focused file." });
      continue;
    }
    if (!isLikelyTextFile(target)) {
      items.push({ path: rel, ok: false, error: "Not a text/code file. Screenshots need the attachment picker and a vision-capable workflow." });
      continue;
    }
    items.push({
      path: rel,
      ok: true,
      size: stat.size,
      text: readText(target, "")
    });
  }

  const prompt = [
    "The user explicitly approved these project files for this prompt.",
    "",
    ...items.map((item) => item.ok
      ? `--- FILE: ${item.path} ---\n${truncateText(item.text, 12000)}`
      : `--- FILE: ${item.path} ---\nUnavailable: ${item.error}`)
  ].join("\n\n");

  appendPin(root, `Approved file context\n\n${items.map((item) => `- ${item.path}: ${item.ok ? "included" : item.error}`).join("\n")}`, "file-context");

  return {
    ok: true,
    message: `${items.filter((item) => item.ok).length} file(s) added to the prompt context.`,
    items: items.map((item) => ({
      path: item.path,
      ok: item.ok,
      size: item.size,
      error: item.error
    })),
    prompt
  };
}

function saveAttachmentContext(root, body) {
  const paths = bridgePaths(root);
  const attachments = Array.isArray(body.attachments) ? body.attachments : [];
  const note = String(body.note || "").trim();
  if (!attachments.length) throw new Error("Choose at least one file or screenshot.");

  fs.mkdirSync(paths.attachmentsDir, { recursive: true });
  const existing = readJson(paths.attachments, []);
  const now = new Date().toISOString();
  const saved = [];

  for (const item of attachments.slice(0, 8)) {
    const name = safeName(item.name);
    const type = String(item.type || "");
    const size = Number(item.size || 0);
    const text = String(item.text || "");
    const data = String(item.data || "");
    const record = {
      id: `attachment-${Date.now()}-${saved.length + 1}`,
      name,
      type,
      size,
      note,
      createdAt: now,
      textStored: false,
      binaryStored: false,
      file: ""
    };

    if (text.trim()) {
      const file = path.join(paths.attachmentsDir, `${record.id}-${name}`);
      fs.writeFileSync(file, truncateText(text, 50000));
      record.textStored = true;
      record.file = toPosix(path.relative(root, file));
    } else if (data.trim()) {
      const match = data.match(/^data:[^;]+;base64,(.+)$/);
      const base64 = match ? match[1] : data;
      const bytes = Buffer.from(base64, "base64");
      if (bytes.length > 5000000) {
        throw new Error(`${name} is too large. Keep local attachments under 5 MB for now.`);
      }
      const file = path.join(paths.attachmentsDir, `${record.id}-${name}`);
      fs.writeFileSync(file, bytes);
      record.binaryStored = true;
      record.file = toPosix(path.relative(root, file));
    }

    saved.push(record);
  }

  writeJson(paths.attachments, [...saved, ...existing].slice(0, 80));

  const prompt = [
    "The user attached local context for this prompt.",
    note ? `User note: ${note}` : "",
    "",
    ...saved.map((item, index) => {
      const source = attachments[index] || {};
      if (item.textStored) {
        return `--- ATTACHMENT: ${item.name} (${item.type || "text"}) ---\n${truncateText(source.text || "", 12000)}`;
      }
      return `--- ATTACHMENT: ${item.name} (${item.type || "unknown"}, ${item.size || 0} bytes) ---\nSaved locally as ${item.file || "metadata only"}. Current Fob Claude/Codex routes are text-only, so the model cannot visually inspect this screenshot yet. The user should describe the screenshot or use a vision-capable external AI with a Fob context packet.`;
    })
  ].filter(Boolean).join("\n");

  appendPin(root, `Attached local context\n\n${saved.map((item) => `- ${item.name}: ${item.textStored ? "text included" : item.binaryStored ? "binary/image saved as reference" : "metadata only"}`).join("\n")}`, "attachments");

  return {
    ok: true,
    message: `${saved.length} attachment(s) saved. Text attachments can be included in the next prompt; screenshots are saved locally but reference-only until a vision adapter is added.`,
    attachments: saved,
    prompt
  };
}

function markdownItems(text, limit = 8) {
  const items = [];
  let heading = "";

  for (const rawLine of String(text || "").split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^#{1,6}\s+/.test(line)) {
      heading = line.replace(/^#{1,6}\s+/, "").trim();
      continue;
    }

    if (!/^[-*]\s+/.test(line) && !/^Decision:/.test(line) && !/^Rationale:/.test(line)) {
      continue;
    }

    const cleaned = line.replace(/^[-*]\s+/, "").trim();
    if (!cleaned) continue;
    items.push({ heading, text: cleaned });
  }

  return items.slice(Math.max(0, items.length - limit)).reverse();
}

function normalizeDecisionText(text) {
  return String(text || "")
    .split("\n")
    .map((line) => line.trim().replace(/^[-*]\s+/, ""))
    .filter(Boolean)
    .slice(0, 8)
    .join(" ");
}

function decisionItems(text, limit = 8) {
  const items = [];
  const blocks = String(text || "")
    .split(/\n(?=##\s+)/)
    .map((block) => block.trim())
    .filter(Boolean);

  for (const block of blocks) {
    const lines = block.split("\n");
    const heading = lines[0] && /^##\s+/.test(lines[0])
      ? lines[0].replace(/^##\s+/, "").trim()
      : "";
    const body = lines.slice(1).join("\n").trim();
    if (!body) continue;

    const marker = "Decision worth saving:";
    const markerIndex = body.indexOf(marker);
    if (markerIndex >= 0) {
      const afterMarker = body.slice(markerIndex + marker.length).trim();
      const [decision] = afterMarker.split(/\n(?:Next action|Agreement|Disagreement|Risks):/);
      const textValue = normalizeDecisionText(decision);
      if (textValue) items.push({ heading, text: textValue });
      continue;
    }

    const bullets = body
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => /^[-*]\s+/.test(line))
      .filter((line) => !/^[-*]\s+Decision:\s*Synthesis/i.test(line))
      .filter((line) => !/^[-*]\s+Rationale:/i.test(line));
    const textValue = normalizeDecisionText(bullets.join("\n"));
    if (textValue) items.push({ heading, text: textValue });
  }

  return items.slice(Math.max(0, items.length - limit)).reverse();
}

function conflictItems(text, limit = 8) {
  const items = [];
  const blocks = String(text || "")
    .split(/\n(?=##\s+)/)
    .map((block) => block.trim())
    .filter(Boolean);

  for (const block of blocks) {
    const lines = block.split("\n");
    const heading = lines[0] && /^##\s+/.test(lines[0])
      ? lines[0].replace(/^##\s+/, "").trim()
      : "";
    const body = lines.slice(1).join("\n").trim();
    if (!body) continue;

    const status = body.match(/^- Status:\s*(.+)$/im);
    const conflict = body.match(/^- Conflict:\s*(.+)$/im);
    const resolution = body.match(/^- Resolution:\s*(.+)$/im);
    const summary = [
      status && `Status: ${status[1].trim()}`,
      conflict && `Conflict: ${conflict[1].trim()}`,
      resolution && `Resolution: ${resolution[1].trim()}`
    ].filter(Boolean).join(" | ");

    if (summary) items.push({ heading, text: summary });
  }

  return items.slice(Math.max(0, items.length - limit)).reverse();
}

function stripMarkdown(line) {
  return String(line || "")
    .replace(/^[-*]\s+/, "")
    .replace(/^#{1,6}\s+/, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .trim();
}

function sectionLines(text, heading) {
  const lines = String(text || "").split("\n");
  const out = [];
  let inSection = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (/^##\s+/.test(line)) {
      const title = stripMarkdown(line).toLowerCase();
      if (inSection && title !== heading.toLowerCase()) break;
      inSection = title === heading.toLowerCase();
      continue;
    }

    if (inSection && line) out.push(stripMarkdown(line));
  }

  return out.filter(Boolean);
}

function currentStateCards(currentState, contextSummary) {
  const source = currentState || contextSummary || "";
  return {
    focus: sectionLines(source, "Current Focus").join(" ") || "No current focus saved yet.",
    changed: sectionLines(source, "What Changed").slice(0, 4),
    why: sectionLines(source, "Why It Changed").slice(0, 4),
    next: sectionLines(source, "Next Step").slice(0, 4),
    open: sectionLines(source, "Open Questions").slice(0, 4)
  };
}

function recentFiles(root, dir, limit = 8) {
  const paths = bridgePaths(root);
  const sessionMeta = readJson(paths.sessionMeta, {});
  if (!fs.existsSync(dir)) return [];

  return fs.readdirSync(dir)
    .filter((file) => file.endsWith(".md"))
    .map((file) => {
      const fullPath = path.join(dir, file);
      const stat = fs.statSync(fullPath);
      const body = readText(fullPath, "");
      const id = file.replace(/\.md$/, "");
      const meta = sessionMeta[id] || {};
      return {
        id,
        name: file,
        title: meta.title || sessionTitle(id, body),
        tags: Array.isArray(meta.tags) ? meta.tags : [],
        updatedAt: stat.mtime.toISOString(),
        preview: truncateText(body, 700)
      };
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, limit);
}

function sessionTitle(id, body) {
  const userPrompt = String(body || "").match(/## You\s+([\s\S]*?)(?=\n## |$)/);
  const text = userPrompt ? userPrompt[1].trim() : "";
  if (text) {
    return text.replace(/\s+/g, " ").slice(0, 90);
  }
  return `Session ${id.slice(0, 10)}`;
}

function scoreSearchResult(text, queryTokens) {
  const lower = String(text || "").toLowerCase();
  return queryTokens.reduce((score, token) => score + (lower.includes(token) ? 1 : 0), 0);
}

function searchLocalContext(root, query, limit = 20) {
  const paths = bridgePaths(root);
  const tokens = String(query || "")
    .toLowerCase()
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length >= 2);

  if (!tokens.length) {
    return { query, results: [] };
  }

  const sources = [
    ["Memory", paths.memory],
    ["Preferences", paths.preferences],
    ["Decisions", paths.decisions],
    ["Conflict resolutions", paths.conflicts],
    ["Pinned notes", paths.pins],
    ["Current state", paths.currentState],
    ["Timeline", paths.timeline],
    ["Context summary", paths.contextSummary]
  ];

  const results = [];
  for (const [source, file] of sources) {
    const body = readText(file, "");
    const items = markdownItems(body, 100);
    if (!items.length && body.trim()) {
      items.push({ heading: source, text: truncateText(body, 900) });
    }

    for (const item of items) {
      const score = scoreSearchResult(`${item.heading} ${item.text}`, tokens);
      if (score > 0) {
        results.push({
          source,
          heading: item.heading,
          text: item.text,
          score
        });
      }
    }
  }

  return {
    query,
    results: results
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
  };
}

function dashboardPayload(root) {
  ensureBridgeFiles(root);
  const paths = bridgePaths(root);
  const memory = readText(paths.memory, "");
  const preferences = readText(paths.preferences, "");
  const decisions = readText(paths.decisions, "");
  const conflicts = readText(paths.conflicts, "");
  const pins = readText(paths.pins, "");
  const currentState = readText(paths.currentState, "");
  const timeline = readText(paths.timeline, "");
  const contextSummary = readText(paths.contextSummary, "");

  return {
    status: buildDiagnostics(root),
    continuity: {
      currentState: truncateText(currentState || contextSummary, 2600),
      currentStateCards: currentStateCards(currentState, contextSummary),
      contextSummary: truncateText(contextSummary, 1800),
      memory: markdownItems(memory, 8),
      preferences: markdownItems(preferences, 6),
      decisions: decisionItems(decisions, 10),
      conflicts: conflictItems(conflicts, 8),
      pins: markdownItems(pins, 8),
      timeline: markdownItems(timeline, 10),
      sessions: recentFiles(root, paths.sessionsDir, 8)
    }
  };
}

function apiDocsPayload(port) {
  return {
    name: "Fob Local API",
    status: "founder build",
    baseUrl: `http://127.0.0.1:${port}`,
    localOnly: true,
    privacy: "Runs on localhost. Most endpoints read and write only your project's local Fob memory. File patches and git actions require explicit typed confirmation before any project file changes.",
    commands: [
      { command: "fob daemon", use: "Run the local API/dashboard as the headless service." },
      { command: "fob pull <question>", use: "Print a copy-ready context packet for another AI tool." },
      { command: "fob push --decision <note>", use: "Save durable context without opening the room." },
      { command: "fob log", use: "Show recent decisions, conflicts, pins, and current summary." },
      { command: "fob conflicts", use: "Show saved conflict resolutions." }
    ],
    endpoints: [
      {
        method: "GET",
        path: "/api/status",
        use: "Project diagnostics, installed-tool detection, git nudge, stale-scan signal, and context pressure."
      },
      {
        method: "GET",
        path: "/api/dashboard",
        use: "Combined dashboard payload: current state, decisions, conflicts, pins, timeline, sessions, and diagnostics."
      },
      {
        method: "GET",
        path: "/api/memory",
        use: "Raw local memory files: memory, preferences, decisions, conflicts, current state, and timeline."
      },
      {
        method: "GET",
        path: "/api/context?q=<question>",
        use: "Local keyword context selection for a question. Does not call a model."
      },
      {
        method: "GET",
        path: "/api/search?q=<query>",
        use: "Search saved memory, decisions, conflicts, pins, current state, timeline, and summary."
      },
      {
        method: "GET",
        path: "/api/events",
        use: "Server-sent events for live dashboard status when project files change."
      },
      {
        method: "POST",
        path: "/api/save",
        body: { kind: "memory|preference|decision|conflict|pin", text: "text to save", label: "optional" },
        use: "Save durable local context."
      },
      {
        method: "GET",
        path: "/api/approvals",
        use: "List file-edit approval requests."
      },
      {
        method: "POST",
        path: "/api/approvals",
        body: { intent: "why files should change", files: "file list", risk: "low|medium|high", note: "optional" },
        use: "Create a pending file-edit approval request."
      },
      {
        method: "POST",
        path: "/api/approvals/status",
        body: { id: "approval id", status: "approved|rejected|pending" },
        use: "Update a file-edit approval request status."
      },
      {
        method: "POST",
        path: "/api/approvals/patch",
        body: { id: "approval id", patch: "unified diff" },
        use: "Attach a proposed patch to an approval request. Does not edit files."
      },
      {
        method: "POST",
        path: "/api/approvals/apply",
        body: { id: "approval id", confirm: "APPLY" },
        use: "Apply an approved proposed patch to local files after typed confirmation."
      },
      {
        method: "GET",
        path: "/api/git/diff",
        use: "Return git status, stat, staged diff, and working-tree diff for review."
      },
      {
        method: "POST",
        path: "/api/git/commit",
        body: { message: "commit message", confirm: "COMMIT" },
        use: "Stage non-Fob memory files and create a local commit after typed confirmation."
      },
      {
        method: "POST",
        path: "/api/git/push",
        body: { confirm: "PUSH" },
        use: "Push clean local commits to the configured remote after typed confirmation."
      },
      {
        method: "POST",
        path: "/api/action",
        body: { action: "handover|compact|timeline|rescan", note: "optional" },
        use: "Update continuity files locally or refresh the project scan."
      },
      {
        method: "POST",
        path: "/api/import",
        body: { title: "session title", tags: "comma,tags", text: "conversation or response" },
        use: "Import a prior AI response as a pinned reusable session."
      },
      {
        method: "POST",
        path: "/api/files/context",
        body: { files: "project-relative file paths, one per line" },
        use: "Approve and insert selected project text/code files into the next prompt. Rejects files outside the project root."
      },
      {
        method: "POST",
        path: "/api/attachments",
        body: { note: "optional", attachments: [{ name: "file name", type: "mime type", size: 123, text: "optional text contents", data: "optional base64/data URL for images" }] },
        use: "Save local attachments as approved context. Text can be inserted into prompts; images are reference-only until a vision adapter is added."
      },
      {
        method: "POST",
        path: "/api/session",
        body: { id: "session id", title: "new title", tags: "comma,tags" },
        use: "Rename and tag imported or routed sessions."
      },
      {
        method: "POST",
        path: "/api/route/start",
        body: { target: "claude|codex|both|debate|resolve", message: "prompt" },
        use: "Start an async local AI route job. This can call local Claude/Codex CLIs."
      },
      {
        method: "GET",
        path: "/api/route/status?id=<job-id>",
        use: "Poll an async route job for progress, result, or error."
      },
      {
        method: "POST",
        path: "/api/route",
        body: { target: "claude|codex|both|debate|resolve", message: "prompt" },
        use: "Run a direct blocking AI route. Prefer /api/route/start for browsers and integrations."
      }
    ],
    next: [
      "Real client MCP validation in Claude Code, Claude Desktop, and Cline.",
      "Richer patch generation from approved worker plans.",
      "Optional branch/worktree isolation for high-risk edit sessions."
    ]
  };
}

async function saveNote(root, body) {
  const kind = String(body.kind || "").toLowerCase();
  const text = String(body.text || "").trim();
  const label = String(body.label || "").trim();

  if (!text) {
    throw new Error("Write something to save first.");
  }

  if (kind === "memory") {
    appendMemory(root, text);
    return { ok: true, message: "Saved to memory." };
  }

  if (kind === "preference") {
    appendPreference(root, text);
    return { ok: true, message: "Saved to preferences." };
  }

  if (kind === "decision") {
    appendDecision(root, text);
    return { ok: true, message: "Saved to decisions." };
  }

  if (kind === "conflict") {
    appendConflict(root, text, label);
    return { ok: true, message: "Saved to conflict resolutions." };
  }

  if (kind === "pin") {
    appendPin(root, text, label);
    return { ok: true, message: "Pinned note saved." };
  }

  throw new Error("Use kind memory, preference, decision, conflict, or pin.");
}

function runLocalAction(root, body) {
  const action = String(body.action || "").toLowerCase();
  const note = String(body.note || "").trim();

  if (action === "handover") {
    const file = createHandover(root, note);
    buildTimeline(root);
    return { ok: true, message: "Handover updated.", file };
  }

  if (action === "compact") {
    const file = compactContext(root, note);
    return { ok: true, message: "Context summary updated.", file };
  }

  if (action === "timeline") {
    const file = buildTimeline(root);
    return { ok: true, message: "Timeline rebuilt.", file };
  }

  if (action === "scan" || action === "rescan") {
    const { scan } = updateScan(root);
    return {
      ok: true,
      message: `Project rescan complete. ${scan.name} context is current.`,
      scan
    };
  }

  throw new Error("Use action handover, compact, timeline, or rescan.");
}

function importConversation(root, body) {
  const title = String(body.title || "").trim() || "Imported conversation";
  const text = String(body.text || "").trim();
  const tags = String(body.tags || "")
    .split(",")
    .map((tag) => tag.trim())
    .filter(Boolean);

  if (!text) {
    throw new Error("Paste a conversation or response first.");
  }

  const session = createSession(root);
  logSession(session, "Imported Conversation", text);

  const paths = bridgePaths(root);
  const meta = readJson(paths.sessionMeta, {});
  meta[session.id] = {
    title,
    tags,
    imported: true,
    updatedAt: new Date().toISOString()
  };
  writeJson(paths.sessionMeta, meta);

  appendPin(root, `Imported conversation: ${title}\n\n${truncateText(text, 3000)}`, tags.join(", "));

  const decision = extractImportedDecision(text);
  if (decision) {
    appendDecision(root, decision, "Imported from browser conversation.");
  }

  return {
    ok: true,
    message: decision ? "Imported conversation, pinned it, and saved a decision candidate." : "Imported conversation and pinned it.",
    session: session.id,
    decision
  };
}

function updateSessionMeta(root, body) {
  const id = String(body.id || "").trim();
  const title = String(body.title || "").trim();
  const tags = Array.isArray(body.tags)
    ? body.tags.map((tag) => String(tag).trim()).filter(Boolean)
    : String(body.tags || "").split(",").map((tag) => tag.trim()).filter(Boolean);

  if (!id) throw new Error("Missing session id.");

  const paths = bridgePaths(root);
  const meta = readJson(paths.sessionMeta, {});
  meta[id] = {
    ...(meta[id] || {}),
    title: title || (meta[id] && meta[id].title) || "",
    tags,
    updatedAt: new Date().toISOString()
  };
  writeJson(paths.sessionMeta, meta);
  return { ok: true, message: "Session updated." };
}

function sessionDetails(root, id) {
  const cleanId = String(id || "").trim();
  if (!/^[A-Za-z0-9_.-]+$/.test(cleanId)) {
    throw new Error("Invalid session id.");
  }

  const paths = bridgePaths(root);
  const file = path.join(paths.sessionsDir, `${cleanId}.md`);
  if (!file.startsWith(paths.sessionsDir) || !fs.existsSync(file)) {
    throw new Error("Session not found.");
  }

  const meta = readJson(paths.sessionMeta, {})[cleanId] || {};
  const stat = fs.statSync(file);
  const body = readText(file, "");

  return {
    ok: true,
    session: {
      id: cleanId,
      name: `${cleanId}.md`,
      title: meta.title || sessionTitle(cleanId, body),
      tags: Array.isArray(meta.tags) ? meta.tags : [],
      updatedAt: stat.mtime.toISOString(),
      text: truncateText(body, 120000)
    }
  };
}

function extractImportedDecision(text) {
  const marker = String(text || "").match(/Decision worth saving:\s*([\s\S]*?)(?=\n\s*(Next action:|$))/i);
  if (marker && marker[1].trim()) return marker[1].trim();
  const verdict = String(text || "").match(/Verdict:\s*([^\n]+)/i);
  const recommendation = String(text || "").match(/Recommendation:\s*([\s\S]*?)(?=\n\s*(Agreement:|Disagreement:|Risks:|Decision worth saving:|Next action:|$))/i);
  return [verdict && verdict[1], recommendation && recommendation[1]].filter(Boolean).join("\n\n").trim();
}

async function routeMessage(root, body, progress = () => {}) {
  const target = String(body.target || "").toLowerCase();
  const message = String(body.message || "").trim();

  if (!message) {
    throw new Error("Type a message first.");
  }

  progress("received", `Browser request received: @${target}`);
  const session = createSession(root);
  logSession(session, "You", `@${target} ${message}`);
  progress("session", `Session log started: ${session.id}`);

  if (target === "claude") {
    const started = Date.now();
    progress("claude:start", "Calling Claude...");
    const claude = await askClaude(root, message, "browser room");
    progress("claude:done", `Claude finished in ${elapsedLabel(Date.now() - started)}.`);
    logSession(session, "Claude", claude.text);
    progress("done", "Response ready.");
    return { ok: claude.ok, target, message, responses: [{ speaker: "Claude", text: claude.text }], session: session.id };
  }

  if (target === "codex") {
    const started = Date.now();
    progress("codex:start", "Calling Codex...");
    const codex = await askCodex(root, message, "browser room");
    progress("codex:done", `Codex finished in ${elapsedLabel(Date.now() - started)}.`);
    logSession(session, "Codex", codex.text);
    progress("done", "Response ready.");
    return { ok: codex.ok, target, message, responses: [{ speaker: "Codex", text: codex.text }], session: session.id };
  }

  if (target === "both" || target === "debate" || target === "resolve") {
    const prompt = target === "debate"
      ? `Run a structured debate. Question: ${message}`
      : target === "resolve"
        ? `Conflict-resolution request: ${message}`
        : message;
    progress("claude:start", "Calling Claude...");
    progress("codex:start", "Calling Codex...");
    const [claude, codex] = await Promise.all([
      (async () => {
        const started = Date.now();
        const claudePrompt = target === "resolve"
          ? `${prompt}

Take the product, UX, strategy, and reasoning side. Name your position, evidence, assumptions, risks, and what would change your mind.`
          : prompt;
        const purpose = target === "resolve"
          ? "browser conflict position"
          : target === "debate"
            ? "browser debate"
            : "browser room";
        const response = await askClaude(root, claudePrompt, purpose);
        progress("claude:done", `Claude finished in ${elapsedLabel(Date.now() - started)}.`);
        return response;
      })(),
      (async () => {
        const started = Date.now();
        const codexPrompt = target === "resolve"
          ? `${prompt}

Take the technical feasibility, architecture, dependency, implementation, and build-risk side. Name your position, evidence, assumptions, risks, and what would change your mind.`
          : prompt;
        const purpose = target === "resolve"
          ? "browser conflict position"
          : target === "debate"
            ? "browser debate"
            : "browser room";
        const response = await askCodex(root, codexPrompt, purpose);
        progress("codex:done", `Codex finished in ${elapsedLabel(Date.now() - started)}.`);
        return response;
      })()
    ]);
    progress("synthesis:start", target === "resolve" ? "Resolving conflict..." : "Synthesizing...");
    const synthesis = target === "resolve"
      ? await resolveConflict(root, message, claude.text, codex.text)
      : await synthesize(root, message, claude.text, codex.text, target);
    progress("synthesis:done", target === "resolve" ? "Conflict resolution finished." : "Synthesis finished.");
    logSession(session, target === "resolve" ? "Claude Position" : "Claude", claude.text);
    logSession(session, target === "resolve" ? "Codex Position" : "Codex", codex.text);
    logSession(session, target === "resolve" ? "Fob Conflict Resolution" : "Fob Synthesis", synthesis);
    progress("done", "Response ready.");
    return {
      ok: claude.ok || codex.ok,
      target,
      message,
      responses: [
        { speaker: target === "resolve" ? "Claude Position" : "Claude", text: claude.text },
        { speaker: target === "resolve" ? "Codex Position" : "Codex", text: codex.text },
        { speaker: target === "resolve" ? "Fob Conflict Resolution" : "Fob Synthesis", text: synthesis }
      ],
      session: session.id
    };
  }

  throw new Error("Use target claude, codex, both, debate, or resolve.");
}

function startRouteJob(root, body) {
  cleanupRouteJobs();
  const job = newRouteJob(body);
  routeJobs.set(job.id, job);
  addRouteProgress(job, "queued", `Queued browser route: @${job.target || "unknown"}`);

  Promise.resolve()
    .then(async () => {
      job.status = "running";
      addRouteProgress(job, "running", "Route started.");
      job.result = await routeMessage(root, body, (stage, message) => addRouteProgress(job, stage, message));
      job.status = "done";
      addRouteProgress(job, "done", "Route completed.");
    })
    .catch((error) => {
      job.status = "error";
      job.error = error.message;
      addRouteProgress(job, "error", `Route failed: ${error.message}`);
    });

  return serializeJob(job);
}

async function handleApi(root, req, res, port, events = null) {
  const url = new URL(req.url || "/", "http://127.0.0.1");
  const paths = bridgePaths(root);

  if (url.pathname === "/api/events") {
    if (!events) {
      sendError(res, 503, "Events are not available.");
      return true;
    }

    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    });
    events.clients.add(res);
    sendEvent(res, "ready", {
      ok: true,
      watcher: events.watcherMode,
      status: buildDiagnostics(root)
    });
    req.on("close", () => {
      events.clients.delete(res);
    });
    return true;
  }

  if (req.method === "POST") {
    try {
      const body = await readJsonBody(req);

      if (url.pathname === "/api/save") {
        sendJson(res, await saveNote(root, body));
        return true;
      }

      if (url.pathname === "/api/action") {
        sendJson(res, runLocalAction(root, body));
        return true;
      }

      if (url.pathname === "/api/import") {
        sendJson(res, importConversation(root, body));
        return true;
      }

      if (url.pathname === "/api/files/context") {
        sendJson(res, projectFileContext(root, body));
        return true;
      }

      if (url.pathname === "/api/attachments") {
        sendJson(res, saveAttachmentContext(root, body));
        return true;
      }

      if (url.pathname === "/api/session") {
        sendJson(res, updateSessionMeta(root, body));
        return true;
      }

      if (url.pathname === "/api/approvals") {
        sendJson(res, { ok: true, approval: createApproval(root, body), approvals: loadApprovals(root) });
        return true;
      }

      if (url.pathname === "/api/approvals/status") {
        sendJson(res, { ok: true, approval: updateApproval(root, String(body.id || ""), String(body.status || "")), approvals: loadApprovals(root) });
        return true;
      }

      if (url.pathname === "/api/approvals/patch") {
        sendJson(res, { ok: true, approval: attachPatch(root, String(body.id || ""), String(body.patch || "")), approvals: loadApprovals(root) });
        return true;
      }

      if (url.pathname === "/api/approvals/patch-status") {
        sendJson(res, { ok: true, approval: updatePatchStatus(root, String(body.id || ""), String(body.status || "")), approvals: loadApprovals(root) });
        return true;
      }

      if (url.pathname === "/api/approvals/apply") {
        const approval = getApproval(root, String(body.id || ""));
        if (approval.status !== "approved") {
          throw new Error("Approve this request before applying its patch.");
        }
        if (approval.patchStatus !== "proposed" || !approval.patch) {
          throw new Error("This approval has no proposed patch to apply.");
        }
        if (String(body.confirm || "").trim() !== "APPLY") {
          throw new Error("Patch application requires typed confirmation: APPLY.");
        }
        const applied = applyUnifiedPatch(root, approval.patch);
        sendJson(res, { ...applied, approval: updatePatchStatus(root, approval.id, "applied"), approvals: loadApprovals(root) });
        return true;
      }

      if (url.pathname === "/api/git/commit") {
        sendJson(res, { ...commitChanges(root, body), status: buildDiagnostics(root) });
        return true;
      }

      if (url.pathname === "/api/git/push") {
        sendJson(res, { ...pushChanges(root, body), status: buildDiagnostics(root) });
        return true;
      }

      if (url.pathname === "/api/route") {
        sendJson(res, await routeMessage(root, body, (stage, message) => {
          console.log(`[Fob] direct-route ${stage}: ${message}`);
        }));
        return true;
      }

      if (url.pathname === "/api/route/start") {
        sendJson(res, startRouteJob(root, body));
        return true;
      }
    } catch (error) {
      sendError(res, 400, error.message);
      return true;
    }
  }

  if (url.pathname === "/api/dashboard") {
    sendJson(res, dashboardPayload(root));
    return true;
  }

  if (url.pathname === "/api/docs") {
    sendJson(res, apiDocsPayload(port));
    return true;
  }

  if (url.pathname === "/api/status") {
    sendJson(res, buildDiagnostics(root));
    return true;
  }

  if (url.pathname === "/api/memory") {
    sendJson(res, {
      memory: readText(paths.memory, ""),
      preferences: readText(paths.preferences, ""),
      decisions: readText(paths.decisions, ""),
      conflicts: readText(paths.conflicts, ""),
      currentState: readText(paths.currentState, ""),
      timeline: readText(paths.timeline, "")
    });
    return true;
  }

  if (url.pathname === "/api/context") {
    const question = url.searchParams.get("q") || "";
    sendJson(res, selectRelevantContext(root, question, 10));
    return true;
  }

  if (url.pathname === "/api/search") {
    const query = url.searchParams.get("q") || "";
    sendJson(res, searchLocalContext(root, query));
    return true;
  }

  if (url.pathname === "/api/session") {
    try {
      sendJson(res, sessionDetails(root, url.searchParams.get("id")));
    } catch (error) {
      sendError(res, 400, error.message);
    }
    return true;
  }

  if (url.pathname === "/api/git/diff") {
    try {
      sendJson(res, getGitDiff(root));
    } catch (error) {
      sendError(res, 400, error.message);
    }
    return true;
  }

  if (url.pathname === "/api/approvals") {
    sendJson(res, { approvals: loadApprovals(root) });
    return true;
  }

  if (url.pathname === "/api/route/status") {
    const id = url.searchParams.get("id") || "";
    const job = routeJobs.get(id);
    if (!job) {
      sendError(res, 404, "Route job not found.");
      return true;
    }
    sendJson(res, serializeJob(job));
    return true;
  }

  return false;
}

async function serveCommand(root, argv = [], options = {}) {
  const port = parsePort(argv);
  const siteRoot = path.resolve(__dirname, "..", "..", "site");
  const mode = options.mode || "site";
  const eventClients = new Set();
  const events = {
    clients: eventClients,
    watcherMode: "starting"
  };

  function broadcast(event, value) {
    for (const client of eventClients) {
      sendEvent(client, event, value);
    }
  }

  const watcher = createProjectWatcher(root, (change) => {
    const status = buildDiagnostics(root);
    console.log(`[Fob] project change detected${change.path ? `: ${change.path}` : ""}`);
    broadcast("status", { change, status });
  });
  events.watcherMode = watcher.mode;

  if (!fs.existsSync(siteRoot)) {
    watcher.close();
    throw new Error("Missing site/ directory.");
  }

  const server = http.createServer(async (req, res) => {
    if ((req.url || "").startsWith("/api/")) {
      if (!(await handleApi(root, req, res, port, events))) {
        res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ error: "Not found" }));
      }
      return;
    }

    const requested = safeJoin(siteRoot, req.url || "/");
    if (!requested) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    let file = requested;
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      file = path.join(file, "index.html");
    }

    if (!fs.existsSync(file)) {
      file = path.join(siteRoot, "index.html");
    }

    const ext = path.extname(file);
    res.writeHead(200, {
      "Content-Type": TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    fs.createReadStream(file).pipe(res);
  });

  server.on("error", (error) => {
    watcher.close();
    if (error.code === "EADDRINUSE") {
      console.error(`Port ${port} is already in use. Try: fob ${mode === "daemon" ? "daemon" : "serve"} --port ${port + 1}`);
    } else if (error.code === "EPERM") {
      console.error(`Fob could not bind to 127.0.0.1:${port}. Check local network permissions and try another port.`);
    } else {
      console.error(`Fob could not start the local server: ${error.message}`);
    }
    process.exitCode = 1;
  });

  server.listen(port, "127.0.0.1", () => {
    if (mode === "daemon") {
      console.log(`Fob daemon running at http://127.0.0.1:${port}`);
      console.log(`Dashboard: http://127.0.0.1:${port}`);
      console.log(`API docs: http://127.0.0.1:${port}/api/docs`);
      console.log("Local API ready for tools that need project memory, context packets, and route jobs.");
    } else {
      console.log(`Fob site running at http://127.0.0.1:${port}`);
      console.log(`API docs: http://127.0.0.1:${port}/api/docs`);
    }
    console.log(`Watcher: ${watcher.mode}`);
    console.log("Local only. Use Tailscale Serve if you want private access from your own devices.");
    console.log("Press Ctrl+C to stop.");
  });

  server.on("close", () => {
    watcher.close();
  });
}

module.exports = { serveCommand };
