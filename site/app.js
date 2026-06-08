async function getJson(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Request failed: ${url}`);
  return response.json();
}

async function postJson(url, value) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(value)
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.error) throw new Error(body.error || `Request failed: ${url}`);
  return body;
}

let lastRouteResult = null;
let liveStatusSource = null;
let lastGitStatus = null;

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function statusLabel(ok) {
  return ok ? "Connected" : "Needs setup";
}

function gitLabel(status) {
  if (!status || !status.present) return "No git";
  if (!status.clean) return `${status.changedCount || 0} changed`;
  if (status.ahead > 0) return `${status.ahead} to push`;
  if (status.behind > 0) return `${status.behind} behind`;
  return "Clean";
}

function productProjectName(name) {
  const value = String(name || "").trim();
  if (!value) return "No project initialized";
  return value.toLowerCase() === "agent-bridge" ? "Fob" : value;
}

function setTone(id, tone) {
  const el = byId(id);
  if (!el) return;
  el.dataset.tone = tone || "neutral";
}

function applyStatus(status) {
  if (!status) return;
  lastGitStatus = status.git || null;
  const projectName = productProjectName(status.project.name);
  setText("dash-project", projectName);
  document.title = `Fob - ${projectName || "Workspace"}`;
  setText("dash-mode", status.project.mode || "Not set");
  setText("dash-claude", statusLabel(status.tools.claude));
  setText("dash-codex", statusLabel(status.tools.codex));
  setText("dash-other-ai", optionalToolsLabel(status.tools));
  setText("dash-context", status.context ? `${status.context.performance}, about ${status.context.claudeApproxTokens} tokens` : "Not initialized");
  setText("dash-git", gitLabel(status.git));
  setText("dash-git-nudge", status.git && status.git.present ? status.git.nudge.message : "Git is optional for Fob.");
  setTone("dash-claude", status.tools.claude ? "ok" : "warn");
  setTone("dash-codex", status.tools.codex ? "ok" : "warn");
  setTone("dash-other-ai", optionalToolsLabel(status.tools) === "Use packet" ? "neutral" : "ok");
  setTone("dash-git", status.git && status.git.nudge ? status.git.nudge.level : "neutral");

  const freshness = status.freshness || {};
  const contextMessage = status.context && status.context.warnings.length
    ? "Some saved notes are getting long. Nothing is deleted; Fob will send the most relevant pieces first."
    : "Your saved context is small enough for the current setting.";
  setText("dash-warning", freshness.stale ? freshness.message : contextMessage);
  setTone("dash-context", freshness.stale ? "warn" : "ok");

  const rescan = byId("rescan-button");
  if (rescan) {
    rescan.style.display = freshness.stale ? "inline-flex" : "none";
    rescan.textContent = freshness.stale ? "Rescan project" : "Scan current";
  }
  applyGitStatus(status.git);
}

function connectLiveStatus() {
  if (!window.EventSource || liveStatusSource) return;

  liveStatusSource = new EventSource("/api/events");

  liveStatusSource.addEventListener("ready", (event) => {
    const payload = JSON.parse(event.data);
    applyStatus(payload.status);
  });

  liveStatusSource.addEventListener("status", (event) => {
    const payload = JSON.parse(event.data);
    applyStatus(payload.status);
  });

  liveStatusSource.onerror = () => {
    setText("dash-warning", "Live watcher paused. Status still refreshes after actions.");
  };
}

function optionalToolsLabel(tools) {
  const found = ((tools && tools.optional) || [])
    .filter((tool) => tool.found)
    .map((tool) => tool.label.replace(" CLI", ""));
  return found.length ? found.join(", ") : "Use packet";
}

function byId(id) {
  return document.getElementById(id);
}

function toggleHidden(el, hidden) {
  if (!el) return;
  el.hidden = hidden;
}

function setList(id, items, emptyText) {
  const el = byId(id);
  if (!el) return;
  el.innerHTML = "";

  if (!items || !items.length) {
    const li = document.createElement("li");
    li.textContent = emptyText;
    el.appendChild(li);
    return;
  }

  items.forEach((item) => {
    const li = document.createElement("li");
    if (item.heading) {
      const kicker = document.createElement("span");
      kicker.className = "item-kicker";
      kicker.textContent = item.heading;
      li.appendChild(kicker);
    }
    const text = document.createElement("strong");
    text.textContent = item.text;
    li.appendChild(text);
    el.appendChild(li);
  });
}

function setSimpleList(id, items, emptyText) {
  const el = byId(id);
  if (!el) return;
  el.innerHTML = "";

  if (!items || !items.length) {
    const li = document.createElement("li");
    li.textContent = emptyText;
    el.appendChild(li);
    return;
  }

  items.forEach((item) => {
    const li = document.createElement("li");
    li.textContent = item;
    el.appendChild(li);
  });
}

function setSessions(id, sessions) {
  const el = byId(id);
  if (!el) return;
  el.innerHTML = "";

  if (!sessions || !sessions.length) {
    const li = document.createElement("li");
    li.textContent = "No session logs yet.";
    el.appendChild(li);
    return;
  }

  sessions.forEach((session) => {
    const li = document.createElement("li");
    li.className = "session-item";
    const kicker = document.createElement("span");
    kicker.className = "item-kicker";
    kicker.textContent = [
      new Date(session.updatedAt).toLocaleString(),
      ...(session.tags || []).map((tag) => `#${tag}`)
    ].join(" ");
    const text = document.createElement("strong");
    text.textContent = session.title || session.name;
    const editForm = document.createElement("form");
    editForm.className = "session-edit-form";
    editForm.hidden = true;

    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.value = session.title || session.name || "";
    titleInput.placeholder = "Session title";

    const tagsInput = document.createElement("input");
    tagsInput.type = "text";
    tagsInput.value = (session.tags || []).join(", ");
    tagsInput.placeholder = "Tags, comma separated";

    const saveEdit = document.createElement("button");
    saveEdit.type = "submit";
    saveEdit.className = "inline-edit-button";
    saveEdit.textContent = "Save";

    const cancelEdit = document.createElement("button");
    cancelEdit.type = "button";
    cancelEdit.className = "inline-edit-button";
    cancelEdit.textContent = "Cancel";
    cancelEdit.addEventListener("click", () => toggleHidden(editForm, true));

    editForm.appendChild(titleInput);
    editForm.appendChild(tagsInput);
    editForm.appendChild(saveEdit);
    editForm.appendChild(cancelEdit);
    editForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const reset = setButtonBusy(saveEdit, "Saving...");
      try {
        await postJson("/api/session", {
          id: session.id,
          title: titleInput.value.trim(),
          tags: tagsInput.value.trim()
        });
        await loadDashboard();
      } catch (error) {
        setText("dash-warning", error.message);
      } finally {
        reset();
      }
    });

    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "inline-edit-button";
    edit.textContent = "Rename / tag";
    edit.addEventListener("click", () => {
      toggleHidden(editForm, !editForm.hidden);
      if (!editForm.hidden) titleInput.focus();
    });
    const use = document.createElement("button");
    use.type = "button";
    use.className = "inline-edit-button";
    use.textContent = "Continue";
    use.addEventListener("click", async () => {
      use.disabled = true;
      use.textContent = "Loading...";
      try {
        await continueSession(session.id);
      } catch (error) {
        renderRouteError(error.message);
      } finally {
        use.disabled = false;
        use.textContent = "Continue";
      }
    });
    const pin = document.createElement("button");
    pin.type = "button";
    pin.className = "inline-edit-button";
    pin.textContent = "Pin";
    pin.addEventListener("click", async () => {
      await postJson("/api/save", {
        kind: "pin",
        label: "session",
        text: `Session: ${session.title || session.name}\nTags: ${(session.tags || []).join(", ") || "none"}\n\n${session.preview || ""}`
      });
      await loadDashboard();
    });
    li.appendChild(kicker);
    li.appendChild(text);
    li.appendChild(use);
    li.appendChild(pin);
    li.appendChild(edit);
    li.appendChild(editForm);
    el.appendChild(li);
  });
}

async function continueSession(id) {
  const result = await getJson(`/api/session?id=${encodeURIComponent(id)}`);
  const session = result.session;
  if (!session || !session.text) throw new Error("Session could not be loaded.");

  const box = byId("route-message");
  if (box) {
    box.value = "Continue from the loaded session. Tell me the best next action and what I should do first.";
  }
  const both = document.querySelector('input[name="target"][value="both"]');
  if (both) both.checked = true;

  renderSessionResume(session);
}

function gitSummary(status) {
  if (!status || !status.present) return "Git is not present in this project.";
  const files = (status.changedFiles || []).map((file) => `- ${file.status} ${file.path}`).join("\n") || "- No changed files.";
  return [
    `Branch: ${status.branch || "unknown"}`,
    `Upstream: ${status.upstream || "none"}`,
    `Changed files: ${status.changedCount || 0}`,
    `Ahead: ${status.ahead || 0}`,
    `Behind: ${status.behind || 0}`,
    `Nudge: ${status.nudge ? status.nudge.message : "none"}`,
    "",
    "Files:",
    files
  ].join("\n");
}

function applyGitStatus(status) {
  setText("git-card-summary", status && status.present ? `${status.branch || "unknown"} · ${status.nudge.message}` : "Git is optional. No repository detected.");
  setSimpleList(
    "git-files-list",
    status && status.changedFiles ? status.changedFiles.slice(0, 8).map((file) => `${file.status} ${file.path}`) : [],
    "No changed files."
  );
  const hasGit = Boolean(status && status.present);
  const commit = byId("git-commit-button");
  const push = byId("git-push-button");
  const diff = byId("git-diff-review");
  if (commit) commit.disabled = !hasGit || status.clean;
  if (push) push.disabled = !hasGit || !status.clean || !(status.ahead > 0);
  if (diff) diff.disabled = !hasGit || status.clean;
}

function setApprovals(id, approvals) {
  const el = byId(id);
  if (!el) return;
  el.innerHTML = "";

  if (!approvals || !approvals.length) {
    const li = document.createElement("li");
    li.textContent = "No file edit approvals yet.";
    el.appendChild(li);
    return;
  }

  approvals.slice(0, 12).forEach((approval) => {
    const li = document.createElement("li");
    const kicker = document.createElement("span");
    kicker.className = "item-kicker";
    kicker.textContent = `${approval.id} · ${approval.status} · ${approval.risk} · patch: ${approval.patchStatus || "none"} · ${new Date(approval.updatedAt).toLocaleString()}`;
    const text = document.createElement("strong");
    text.textContent = approval.intent;
    const files = document.createElement("span");
    files.className = "item-kicker";
    files.textContent = (approval.files || []).join(", ") || "No files listed.";
    const actions = document.createElement("div");
    actions.className = "rail-actions";

    const approve = document.createElement("button");
    approve.type = "button";
    approve.className = "inline-edit-button";
    approve.textContent = "Approve";
    approve.addEventListener("click", async () => {
      await postJson("/api/approvals/status", { id: approval.id, status: "approved" });
      await loadApprovals();
    });

    const pending = document.createElement("button");
    pending.type = "button";
    pending.className = "inline-edit-button";
    pending.textContent = "Reopen";
    pending.addEventListener("click", async () => {
      await postJson("/api/approvals/status", { id: approval.id, status: "pending" });
      await loadApprovals();
    });

    const reject = document.createElement("button");
    reject.type = "button";
    reject.className = "inline-edit-button";
    reject.textContent = "Reject";
    reject.addEventListener("click", async () => {
      await postJson("/api/approvals/status", { id: approval.id, status: "rejected" });
      await loadApprovals();
    });

    const useForPatch = document.createElement("button");
    useForPatch.type = "button";
    useForPatch.className = "inline-edit-button";
    useForPatch.textContent = "Use for patch";
    useForPatch.addEventListener("click", () => {
      const input = byId("patch-approval-id");
      const patch = byId("patch-text");
      if (input) input.value = approval.id;
      if (patch) patch.focus();
    });

    actions.appendChild(approve);
    actions.appendChild(pending);
    actions.appendChild(reject);
    actions.appendChild(useForPatch);

    if (approval.patch && approval.patchStatus === "proposed") {
      const apply = document.createElement("button");
      apply.type = "button";
      apply.className = "inline-edit-button";
      apply.textContent = approval.status === "approved" ? "Apply patch" : "Approve before apply";
      apply.disabled = approval.status !== "approved";
      apply.addEventListener("click", async () => {
        const confirm = await requestTypedConfirmation({
          title: "Apply proposed patch",
          body: "This can modify local project files. Review the patch first, then confirm when you are ready.",
          expected: "APPLY",
          confirmLabel: "Apply patch"
        });
        if (confirm === null) return;
        await postJson("/api/approvals/apply", { id: approval.id, confirm });
        await loadApprovals();
        await loadStatus();
        setText("approval-status", `Applied patch for ${approval.id}. Review git diff before committing.`);
      });

      const rejectPatch = document.createElement("button");
      rejectPatch.type = "button";
      rejectPatch.className = "inline-edit-button";
      rejectPatch.textContent = "Reject patch";
      rejectPatch.addEventListener("click", async () => {
        await postJson("/api/approvals/patch-status", { id: approval.id, status: "rejected" });
        await loadApprovals();
      });

      actions.appendChild(apply);
      actions.appendChild(rejectPatch);
    }

    li.appendChild(kicker);
    li.appendChild(text);
    li.appendChild(files);
    if (approval.note) {
      const note = document.createElement("span");
      note.className = "item-kicker";
      note.textContent = approval.note;
      li.appendChild(note);
    }
    if (approval.patch) {
      const details = document.createElement("details");
      const summary = document.createElement("summary");
      summary.textContent = "Patch preview";
      const pre = document.createElement("pre");
      pre.className = "patch-preview";
      pre.textContent = approval.patch.slice(0, 12000);
      details.appendChild(summary);
      details.appendChild(pre);
      li.appendChild(details);
    }
    li.appendChild(actions);
    el.appendChild(li);
  });
}

function classifyLine(line) {
  if (/^Verdict:/i.test(line)) return "verdict";
  if (/^Recommendation:/i.test(line)) return "recommendation";
  if (/^Conflict( detected| type)?:/i.test(line)) return "conflict";
  if (/^Resolution:/i.test(line)) return "resolution";
  if (/^(Evidence|Assumptions|Risk|Validation|What not to do|Status):/i.test(line)) return "evidence";
  if (/^Decision worth saving:/i.test(line)) return "decision";
  if (/^Next action:/i.test(line)) return "next";
  if (/^Save candidate:/i.test(line)) return "save";
  if (/^Using saved/i.test(line)) return "memory";
  return "";
}

function renderAgentText(text) {
  const box = document.createElement("div");
  box.className = "agent-text";

  String(text || "(empty response)")
    .split("\n")
    .forEach((line) => {
      const p = document.createElement("p");
      const kind = classifyLine(line.trim());
      if (kind) p.className = `important-line ${kind}`;
      p.textContent = line || " ";
      box.appendChild(p);
    });

  return box;
}

function isSynthesisResponse(response) {
  return /synthesis|fob|bridge/i.test((response && response.speaker) || "");
}

function cleanPreviewLine(line) {
  return String(line || "")
    .replace(/^#+\s*/, "")
    .replace(/^\*\*(.*?)\*\*$/, "$1")
    .trim();
}

function responsePreview(text, maxLength = 420) {
  const lines = String(text || "")
    .split("\n")
    .map(cleanPreviewLine)
    .filter(Boolean);

  const preferred = lines.filter((line) =>
    /^(Verdict|Recommendation|Decision worth saving|Next action|Correct fix|Risk|Risks|Why|Main things|My read|Short version):/i.test(line)
  );
  const source = preferred.length ? preferred : lines;
  const preview = source.slice(0, 3).join(" ");
  if (!preview) return "(empty response)";
  return preview.length > maxLength ? `${preview.slice(0, maxLength).trim()}...` : preview;
}

function renderResponseOverview(responses) {
  const section = document.createElement("section");
  section.className = "response-overview";

  const heading = document.createElement("div");
  heading.className = "response-overview-heading";
  const title = document.createElement("h3");
  title.textContent = "Worker takeaways";
  const note = document.createElement("p");
  note.textContent = "Short version first. Open the raw answers only when you need the full detail.";
  heading.appendChild(title);
  heading.appendChild(note);
  section.appendChild(heading);

  const grid = document.createElement("div");
  grid.className = "response-card-grid";
  responses.forEach((response) => {
    const card = document.createElement("article");
    card.className = "response-card";
    const speaker = document.createElement("span");
    speaker.className = "panel-label";
    speaker.textContent = response.speaker || "Worker";
    const preview = document.createElement("p");
    preview.textContent = responsePreview(response.text);
    card.appendChild(speaker);
    card.appendChild(preview);
    grid.appendChild(card);
  });
  section.appendChild(grid);

  return section;
}

function renderFullResponseDetails(response, open = false) {
  const details = document.createElement("details");
  details.className = "response-details";
  details.open = open;

  const summary = document.createElement("summary");
  const label = document.createElement("strong");
  label.textContent = response.speaker || "Worker";
  const preview = document.createElement("span");
  preview.textContent = responsePreview(response.text, 180);
  summary.appendChild(label);
  summary.appendChild(preview);
  details.appendChild(summary);

  const body = document.createElement("div");
  body.className = "response-detail-body";
  body.appendChild(renderAgentText(response.text));
  details.appendChild(body);

  return details;
}

function renderRawResponses(responses) {
  const section = document.createElement("section");
  section.className = "raw-response-section";

  const heading = document.createElement("div");
  heading.className = "response-overview-heading";
  const title = document.createElement("h3");
  title.textContent = "Full raw answers";
  const note = document.createElement("p");
  note.textContent = "Collapsed to keep the page usable. Open a worker answer when you need the exact details.";
  heading.appendChild(title);
  heading.appendChild(note);
  section.appendChild(heading);

  responses.forEach((response) => {
    section.appendChild(renderFullResponseDetails(response, false));
  });

  return section;
}

function renderSessionResume(session) {
  const el = byId("route-output");
  if (!el) return;
  const title = session.title || session.name || "Saved session";
  const tags = (session.tags || []).join(", ") || "none";
  const text = session.text || "";
  const result = {
    ok: true,
    target: "session",
    message: `Continue from ${title}`,
    session: session.id,
    responses: [
      {
        speaker: "Loaded session",
        text: `Session: ${title}\nTags: ${tags}\nUpdated: ${new Date(session.updatedAt).toLocaleString()}\n\n${text}`
      }
    ]
  };

  el.innerHTML = "";
  lastRouteResult = result;

  const panel = document.createElement("section");
  panel.className = "session-resume-card";
  const label = document.createElement("span");
  label.className = "panel-label";
  label.textContent = "Session loaded";
  const h3 = document.createElement("h3");
  h3.textContent = title;
  const note = document.createElement("p");
  note.textContent = "Your prior work is back in the room. Use the buttons below to continue, debate, save, or ask the next question without hunting through the whole page.";
  panel.appendChild(label);
  panel.appendChild(h3);
  panel.appendChild(note);
  el.appendChild(panel);

  el.appendChild(renderFullResponseDetails(result.responses[0], false));
  appendNextActions(el, result);
  const bar = byId("manual-save-bar");
  if (bar) bar.style.display = "flex";
  el.scrollIntoView({ block: "start", behavior: "smooth" });
}

function currentOutputText() {
  const output = byId("route-output");
  return output ? output.innerText.trim() : "";
}

async function saveCurrentOutput(kind, label = "") {
  const text = lastRouteResult ? (synthesisText(lastRouteResult) || routeResultText(lastRouteResult)) : currentOutputText();
  if (!text) throw new Error("There is no response to save yet.");
  return postJson("/api/save", { kind, label, text });
}

function routeResultText(result) {
  return (result.responses || [])
    .map((response) => `${response.speaker}\n${response.text}`)
    .join("\n\n")
    .slice(0, 14000);
}

function synthesisText(result) {
  const synthesis = (result.responses || []).find((response) => /synthesis/i.test(response.speaker));
  const fallback = (result.responses || [])[result.responses.length - 1];
  return (synthesis || fallback || {}).text || "";
}

function extractSection(text, label) {
  const pattern = new RegExp(`^${label}:\\s*([\\s\\S]*?)(?=\\n[A-Z][A-Za-z ]{1,40}:|$)`, "im");
  const match = String(text || "").match(pattern);
  return match ? match[1].trim() : "";
}

function decisionCandidate(result) {
  const text = synthesisText(result);
  return extractSection(text, "Decision worth saving")
    || extractSection(text, "Save candidate")
    || [extractSection(text, "Verdict"), extractSection(text, "Recommendation")].filter(Boolean).join("\n\n")
    || text.slice(0, 1200);
}

async function buildExternalPacket(question) {
  const cleanQuestion = String(question || "").trim();
  if (!cleanQuestion) throw new Error("Type the question you want another AI to answer first.");
  const result = await getJson(`/api/context?q=${encodeURIComponent(cleanQuestion)}`);
  const packet = [
    "Use this project context to answer the question.",
    "",
    `Question: ${cleanQuestion}`,
    "",
    "Relevant saved context:",
    result.text || "No relevant context selected.",
    "",
    "Answer requirements:",
    "- Be direct and practical.",
    "- If the saved context is not enough, say what is missing.",
    "- Do not assume access to local files unless I paste them."
  ].join("\n");
  return { packet, count: (result.items || []).length };
}

function routeNeedsMoreContext(text) {
  return /(?:cannot|can't|do not|don't|unable to|no)\s+(?:see|view|access|open|read|inspect)|upload|attach|screenshot|image|file path|provide (?:the )?(?:file|screenshot|image)|paste (?:the )?(?:file|screenshot|contents)/i.test(String(text || ""));
}

function selectRouteTarget(target) {
  const input = document.querySelector(`input[name="target"][value="${target}"]`);
  if (input) input.checked = true;
}

function focusRouteBox() {
  const box = byId("route-message");
  if (!box) return;
  box.focus();
  box.scrollIntoView({ block: "center", behavior: "smooth" });
}

function useApprovedPrompt(prompt, statusText) {
  const box = byId("route-message");
  if (!box) return;
  const existing = box.value.trim();
  box.value = [
    prompt,
    "",
    existing ? `Current question:\n${existing}` : "Question:\n"
  ].filter(Boolean).join("\n");
  selectRouteTarget("both");
  setText("file-context-status", statusText || "Context added to the next prompt. Review it, then ask Fob.");
  focusRouteBox();
}

function isBrowserTextFile(file) {
  const name = file && file.name ? file.name : "";
  const type = file && file.type ? file.type : "";
  return type.startsWith("text/")
    || /\.(txt|md|markdown|json|js|ts|tsx|jsx|swift|kt|java|py|rb|go|rs|html|css|scss|xml|yaml|yml|toml|sh|zsh|log)$/i.test(name);
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

async function prepareAttachments(files) {
  const selected = Array.from(files || []).slice(0, 8);
  const attachments = [];

  for (const file of selected) {
    const item = {
      name: file.name,
      type: file.type || "",
      size: file.size || 0
    };

    if (isBrowserTextFile(file) && file.size <= 250000) {
      item.text = await file.text();
    } else if (file.size <= 5000000) {
      item.data = await readFileAsDataUrl(file);
    }

    attachments.push(item);
  }

  return attachments;
}

function renderPacketOutput(packet, count) {
  const el = byId("route-output");
  if (!el) return;
  el.classList.remove("is-working");
  el.innerHTML = "";
  lastRouteResult = null;

  const article = document.createElement("article");
  article.className = "agent-response";
  const title = document.createElement("span");
  title.className = "panel-label";
  title.textContent = "Other AI context packet";
  article.appendChild(title);

  const note = document.createElement("p");
  note.textContent = `Copy this into ChatGPT, Gemini, Perplexity, Aider, or another LLM. Fob selected ${count} saved context item(s).`;
  article.appendChild(note);

  const textarea = document.createElement("textarea");
  textarea.className = "context-packet";
  textarea.rows = 12;
  textarea.readOnly = true;
  textarea.value = packet;
  article.appendChild(textarea);

  const copy = nextActionButton("Copy packet", async () => {
    try {
      await navigator.clipboard.writeText(packet);
      note.textContent = "Copied packet. Paste it into the AI tool you want to use.";
    } catch {
      textarea.select();
      note.textContent = "Select/copy the highlighted packet.";
    }
  });
  article.appendChild(copy);

  el.appendChild(article);
  el.scrollIntoView({ block: "start", behavior: "smooth" });
}

function nextActionButton(label, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "next-action-button";
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}

function renderRouteError(message) {
  const output = byId("route-output");
  if (!output) return;
  output.classList.remove("is-working");
  output.innerHTML = "";
  const error = document.createElement("div");
  error.className = "route-error";
  error.textContent = message || "Something went wrong.";
  output.appendChild(error);
  output.scrollIntoView({ block: "start", behavior: "smooth" });
}

function setButtonBusy(button, label = "Working...") {
  if (!button) return () => {};
  const original = button.textContent;
  button.disabled = true;
  button.textContent = label;
  return () => {
    button.disabled = false;
    button.textContent = original;
  };
}

function requestTypedConfirmation({ title, body, expected, confirmLabel = "Confirm" }) {
  return new Promise((resolve) => {
    const overlay = document.createElement("div");
    overlay.className = "confirm-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");

    const panel = document.createElement("form");
    panel.className = "confirm-panel";

    const heading = document.createElement("h2");
    heading.textContent = title;

    const copy = document.createElement("p");
    copy.textContent = body;

    const hint = document.createElement("label");
    hint.textContent = `Type ${expected} to continue`;

    const input = document.createElement("input");
    input.type = "text";
    input.autocomplete = "off";
    input.spellcheck = false;

    const actions = document.createElement("div");
    actions.className = "confirm-actions";

    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "action-button subtle";
    cancel.textContent = "Cancel";

    const confirm = document.createElement("button");
    confirm.type = "submit";
    confirm.className = "action-button danger";
    confirm.textContent = confirmLabel;

    actions.appendChild(cancel);
    actions.appendChild(confirm);
    panel.appendChild(heading);
    panel.appendChild(copy);
    panel.appendChild(hint);
    panel.appendChild(input);
    panel.appendChild(actions);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);

    const close = (value) => {
      document.removeEventListener("keydown", onKeyDown);
      overlay.remove();
      resolve(value);
    };

    const onKeyDown = (event) => {
      if (event.key === "Escape") close(null);
    };

    cancel.addEventListener("click", () => close(null));
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) close(null);
    });
    panel.addEventListener("submit", (event) => {
      event.preventDefault();
      close(input.value);
    });
    document.addEventListener("keydown", onKeyDown);
    window.setTimeout(() => input.focus(), 0);
  });
}

async function runRouteFromButton(button, target, message) {
  const reset = setButtonBusy(button);
  try {
    await sendRoute(target, message);
  } catch (error) {
    renderRouteError(error.message);
  } finally {
    reset();
  }
}

async function sendRoute(target, message) {
  const output = byId("route-output");
  const cleanMessage = String(message || "").trim();
  if (!cleanMessage) throw new Error("Type the question or paste the context you want to use first.");

  if (output) {
    output.style.minHeight = `${Math.max(output.offsetHeight, 260)}px`;
    output.classList.add("is-working");
    output.innerHTML = "<p>Starting local route. This can take a minute or two when both agents are working.</p>";
    const bar = byId("manual-save-bar");
    if (bar) bar.style.display = "none";
    output.scrollIntoView({ block: "start", behavior: "smooth" });
  }

  try {
    const job = await postJson("/api/route/start", { target, message: cleanMessage });
    renderRouteProgress(job);
    const completed = await pollRouteJob(job.id);
    await loadStatus();
    await loadDashboard();
    return completed;
  } finally {
    if (output) {
      output.classList.remove("is-working");
      output.style.minHeight = "";
    }
  }
}

function appendNextActions(container, result) {
  const previous = routeResultText(result);
  const synthesis = synthesisText(result);
  const decision = decisionCandidate(result);

  const panel = document.createElement("section");
  panel.className = "response-next";

  const title = document.createElement("h3");
  title.textContent = "What now?";
  panel.appendChild(title);

  const note = document.createElement("p");
  note.textContent = "Turn this answer into the next move. The follow-up includes the response above so Claude and Codex keep the thread.";
  panel.appendChild(note);

  const actions = document.createElement("div");
  actions.className = "next-action-grid";

  if (routeNeedsMoreContext(previous)) {
    actions.appendChild(nextActionButton("Attach files/screenshots", () => {
      const card = byId("file-context-card");
      if (card) {
        if ("open" in card) card.open = true;
        card.scrollIntoView({ block: "center", behavior: "smooth" });
        card.classList.add("is-attention");
        window.setTimeout(() => card.classList.remove("is-attention"), 1400);
      }
      setText("file-context-status", "Choose project files or attach local files, then Fob will place that approved context into your next prompt.");
    }));
  }

  actions.appendChild(nextActionButton("Debate the fixes", (event) => {
    runRouteFromButton(event.currentTarget, "debate", `Based on the previous response below, have Claude and Codex debate the correct fixes. Separate product/UI fixes from technical fixes. End with one recommended path and what should not be changed yet.\n\nPrevious response:\n${previous}`);
  }));

  actions.appendChild(nextActionButton("Resolve conflict", (event) => {
    runRouteFromButton(event.currentTarget, "resolve", `Based on the previous response below, resolve the practical conflict. Identify the disagreement, evidence, assumptions, risk, recommended resolution, validation, and what not to do.\n\nPrevious response:\n${previous}`);
  }));

  actions.appendChild(nextActionButton("Find the right fix", (event) => {
    runRouteFromButton(event.currentTarget, "both", `Based on the previous response below, choose the right fix path. Return exactly: Verdict, Correct fix, Why this fix, Risks, Files to inspect, What not to do, Next action.\n\nPrevious response:\n${previous}`);
  }));

  actions.appendChild(nextActionButton("Codex implementation plan", (event) => {
    runRouteFromButton(event.currentTarget, "codex", `Based on the previous response below, give the smallest safe implementation plan. Do not edit files. Include likely files, risks, and validation steps.\n\nPrevious response:\n${previous}`);
  }));

  actions.appendChild(nextActionButton("Claude critique", (event) => {
    runRouteFromButton(event.currentTarget, "claude", `Based on the previous response below, critique the product and UX direction. Identify what would make this feel closer to the target experience without overbuilding.\n\nPrevious response:\n${previous}`);
  }));

  actions.appendChild(nextActionButton("Save decision", async () => {
    note.textContent = "Saving decision locally...";
    try {
      const saved = await postJson("/api/save", { kind: "decision", text: decision });
      note.textContent = saved.message;
      await loadDashboard();
    } catch (error) {
      note.textContent = error.message;
    }
  }));

  actions.appendChild(nextActionButton("Save resolution", async () => {
    note.textContent = "Saving conflict resolution locally...";
    try {
      const saved = await postJson("/api/save", {
        kind: "conflict",
        label: "agent resolution",
        text: synthesis || previous.slice(0, 6000)
      });
      note.textContent = saved.message;
      await loadDashboard();
    } catch (error) {
      note.textContent = error.message;
    }
  }));

  actions.appendChild(nextActionButton("Pin this answer", async () => {
    note.textContent = "Saving pinned note locally...";
    try {
      const saved = await postJson("/api/save", {
        kind: "pin",
        label: "agent answer",
        text: synthesis || previous.slice(0, 3000)
      });
      note.textContent = saved.message;
      await loadDashboard();
    } catch (error) {
      note.textContent = error.message;
    }
  }));

  actions.appendChild(nextActionButton("Save full answer", async () => {
    note.textContent = "Saving full answer locally...";
    try {
      const saved = await postJson("/api/save", {
        kind: "memory",
        label: "agent answer",
        text: previous
      });
      note.textContent = saved.message;
      await loadDashboard();
    } catch (error) {
      note.textContent = error.message;
    }
  }));

  panel.appendChild(actions);

  const form = document.createElement("form");
  form.className = "followup-form";
  form.innerHTML = `
    <label for="followup-target">Follow up</label>
    <div class="followup-row">
      <select id="followup-target">
        <option value="both">Both</option>
        <option value="debate">Debate</option>
        <option value="resolve">Resolve</option>
        <option value="claude">Claude</option>
        <option value="codex">Codex</option>
      </select>
      <textarea id="followup-message" rows="3" placeholder="Ask the next question based on the answer above."></textarea>
      <button class="button primary dark" type="submit">Ask follow-up</button>
    </div>
  `;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const target = form.querySelector("#followup-target").value;
    const message = form.querySelector("#followup-message").value.trim();
    if (!message) return;
    const button = form.querySelector("button");
    await runRouteFromButton(button, target, `Follow-up question:\n${message}\n\nUse the previous response as context:\n${previous}`);
  });
  panel.appendChild(form);
  container.appendChild(panel);
}

function renderRouteOutput(result) {
  const el = byId("route-output");
  if (!el) return;
  el.innerHTML = "";
  lastRouteResult = result;

  const responses = result.responses || [];
  const synthesis = responses.find(isSynthesisResponse);
  const workerResponses = responses.filter((response) => response !== synthesis);

  if (synthesis) {
    const article = document.createElement("article");
    article.className = "agent-response synthesis-response";
    const title = document.createElement("span");
    title.className = "panel-label";
    title.textContent = synthesis.speaker || "Fob synthesis";
    article.appendChild(title);
    article.appendChild(renderAgentText(synthesis.text));
    el.appendChild(article);
  }

  if (workerResponses.length) {
    el.appendChild(renderResponseOverview(workerResponses));
  }

  if (!synthesis && responses.length === 1) {
    el.appendChild(renderFullResponseDetails(responses[0], false));
  } else if (workerResponses.length) {
    el.appendChild(renderRawResponses(workerResponses));
  }

  appendNextActions(el, result);
  const bar = byId("manual-save-bar");
  if (bar) bar.style.display = "flex";
}

function renderRouteProgress(job) {
  const el = byId("route-output");
  if (!el) return;
  el.innerHTML = "";

  const wrap = document.createElement("div");
  wrap.className = "route-progress";

  const title = document.createElement("strong");
  title.textContent = job.status === "done"
    ? "Response ready"
    : job.status === "error"
      ? "Request failed"
      : "Working locally";
  wrap.appendChild(title);

  const list = document.createElement("ol");
  (job.progress || []).forEach((event) => {
    const item = document.createElement("li");
    const seconds = Math.max(0, Math.round((event.elapsedMs || 0) / 1000));
    item.textContent = `+${seconds}s ${event.message}`;
    list.appendChild(item);
  });
  wrap.appendChild(list);

  if (job.error) {
    const error = document.createElement("p");
    error.className = "status-note";
    error.textContent = job.error;
    wrap.appendChild(error);
  }

  el.appendChild(wrap);
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pollRouteJob(jobId) {
  for (;;) {
    const job = await getJson(`/api/route/status?id=${encodeURIComponent(jobId)}`);
    renderRouteProgress(job);

    if (job.status === "done") {
      renderRouteOutput(job.result || { responses: [] });
      return job;
    }

    if (job.status === "error") {
      return job;
    }

    await wait(1200);
  }
}

async function loadStatus() {
  try {
    const status = await getJson("/api/status");
    applyStatus(status);
  } catch (error) {
    setText("dash-project", "Local API unavailable");
    setText("dash-warning", error.message);
  }
}

async function loadDashboard() {
  try {
    const dashboard = await getJson("/api/dashboard");
    const continuity = dashboard.continuity || {};
    const cards = continuity.currentStateCards || {};
    const current = continuity.currentState || "No handoff note yet. Run /handover in the terminal when you want a clean resume point.";
    const next = cards.next && cards.next.length ? cards.next[0] : "Run /handover after the next useful session.";
    setText("dash-current-focus", cards.focus || "No current focus saved yet.");
    setText("dash-next-step", next);
    setText("dash-state-focus", cards.focus || "No current focus saved yet.");
    setSimpleList("dash-state-changed", cards.changed, "No changes saved yet.");
    setSimpleList("dash-state-why", cards.why, "No reasoning trail saved yet.");
    setSimpleList("dash-state-next", cards.next, "Run /handover when you want a clean resume point.");
    setText("dash-context-summary", continuity.contextSummary || "No short summary yet. Run /compact in the terminal when the project starts feeling noisy.");
    setList("dash-decisions-list", continuity.decisions, "No decisions saved yet. Use /decide when something should not be forgotten.");
    setList("dash-conflicts-list", continuity.conflicts, "No conflict resolutions saved yet. Use @resolve when Claude and Codex disagree.");
    setList("dash-memory-list", continuity.memory, "No memory saved yet. Use /remember for stable project facts.");
    setList("dash-preferences-list", continuity.preferences, "No preferences saved yet. Use /preference for how you like to work.");
    setList("dash-pins-list", continuity.pins, "No pinned notes yet. Save a pinned note when something needs to stay visible.");
    setList("dash-timeline-list", continuity.timeline, "No trail yet. Run /timeline after a meaningful session.");
    setSessions("dash-sessions-list", continuity.sessions);
  } catch {
    setText("dash-current-focus", "Start `fob serve` from a project to see live memory.");
    setText("dash-state-focus", "Local dashboard API unavailable.");
  }
}

async function loadApprovals() {
  try {
    const result = await getJson("/api/approvals");
    setApprovals("dash-approvals-list", result.approvals || []);
  } catch (error) {
    setApprovals("dash-approvals-list", [{ intent: error.message, status: "error", risk: "unknown", updatedAt: new Date().toISOString(), files: [] }]);
  }
}

function bindControls() {
  const importForm = byId("import-form");
  if (importForm) {
    importForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      setText("import-status", "Importing conversation...");
      const importedText = byId("import-text").value.trim();
      try {
        const result = await postJson("/api/import", {
          title: byId("import-title").value,
          tags: byId("import-tags").value,
          text: importedText
        });
        setText("import-status", result.message);
        byId("import-text").value = "";
        renderRouteOutput({
          responses: [
            {
              speaker: "Imported answer",
              text: `${importedText}\n\nNext action:\nUse the buttons below to debate the fixes, find the right fix, or ask a follow-up without rerunning the original question.`
            }
          ]
        });
        await loadDashboard();
      } catch (error) {
        setText("import-status", error.message);
      }
    });
  }

  const fileContextForm = byId("file-context-form");
  if (fileContextForm) {
    fileContextForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const files = byId("file-context-paths").value.trim();
      setText("file-context-status", "Reading approved project files...");
      try {
        const result = await postJson("/api/files/context", { files });
        useApprovedPrompt(result.prompt, result.message);
        await loadDashboard();
      } catch (error) {
        setText("file-context-status", error.message);
      }
    });
  }

  const attachmentForm = byId("attachment-form");
  if (attachmentForm) {
    attachmentForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const input = byId("attachment-files");
      const files = input ? input.files : [];
      setText("file-context-status", "Preparing selected attachments...");
      try {
        const attachments = await prepareAttachments(files);
        if (!attachments.length) throw new Error("Choose at least one file or screenshot.");
        const result = await postJson("/api/attachments", {
          note: byId("attachment-note").value,
          attachments
        });
        useApprovedPrompt(result.prompt, result.message);
        attachmentForm.reset();
        await loadDashboard();
      } catch (error) {
        setText("file-context-status", error.message);
      }
    });
  }

  const saveForm = byId("save-form");
  if (saveForm) {
    saveForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      setText("save-status", "Saving locally...");
      try {
        const result = await postJson("/api/save", {
          kind: byId("save-kind").value,
          label: byId("save-label").value,
          text: byId("save-text").value
        });
        byId("save-text").value = "";
        setText("save-status", result.message);
        await loadDashboard();
      } catch (error) {
        setText("save-status", error.message);
      }
    });
  }

  const actionForm = byId("action-form");
  if (actionForm) {
    actionForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      setText("action-status", "Running locally...");
      try {
        const result = await postJson("/api/action", {
          action: byId("action-kind").value,
          note: byId("action-note").value
        });
        setText("action-status", result.message);
        await loadDashboard();
      } catch (error) {
        setText("action-status", error.message);
      }
    });
  }

  const searchForm = byId("search-form");
  if (searchForm) {
    searchForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const query = byId("search-query").value.trim();
      const el = byId("search-results");
      if (el) el.innerHTML = "<li>Searching local memory...</li>";
      try {
        const result = await getJson(`/api/search?q=${encodeURIComponent(query)}`);
        setList("search-results", result.results, "No matching memory found.");
      } catch (error) {
        setList("search-results", [{ heading: "Search failed", text: error.message }], "Search failed.");
      }
    });
  }

  const packetForm = byId("packet-form");
  if (packetForm) {
    packetForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const question = byId("packet-question").value.trim();
      const output = byId("packet-output");
      if (!question) {
        setText("packet-status", "Type the question you want another AI to answer first.");
        return;
      }

      setText("packet-status", "Selecting relevant saved context...");
      try {
        const { packet, count } = await buildExternalPacket(question);
        if (output) output.value = packet;
        setText("packet-status", `Context packet ready with ${count} saved item(s).`);
      } catch (error) {
        setText("packet-status", error.message);
      }
    });
  }

  const packetCopy = byId("packet-copy");
  if (packetCopy) {
    packetCopy.addEventListener("click", async () => {
      const output = byId("packet-output");
      const text = output ? output.value.trim() : "";
      if (!text) {
        setText("packet-status", "Build a context packet first.");
        return;
      }

      try {
        await navigator.clipboard.writeText(text);
        setText("packet-status", "Copied context packet.");
      } catch {
        if (output) output.select();
        setText("packet-status", "Select/copy the highlighted packet.");
      }
    });
  }

  const routeForm = byId("route-form");
  if (routeForm) {
    routeForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const target = new FormData(routeForm).get("target");
      const message = byId("route-message").value.trim();
      const button = routeForm.querySelector("button");
      const reset = setButtonBusy(button, "Asking...");
      try {
        if (target === "packet") {
          const { packet, count } = await buildExternalPacket(message);
          renderPacketOutput(packet, count);
        } else {
          await sendRoute(target, message);
        }
      } catch (error) {
        renderRouteError(error.message);
      } finally {
        reset();
      }
    });
  }

  const approvalForm = byId("approval-form");
  if (approvalForm) {
    approvalForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      setText("approval-status", "Creating approval request...");
      try {
        const result = await postJson("/api/approvals", {
          intent: byId("approval-intent").value,
          files: byId("approval-files").value,
          risk: byId("approval-risk").value,
          note: byId("approval-note").value
        });
        setText("approval-status", `Created ${result.approval.id}.`);
        approvalForm.reset();
        await loadApprovals();
      } catch (error) {
        setText("approval-status", error.message);
      }
    });
  }

  const patchForm = byId("patch-form");
  if (patchForm) {
    patchForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      setText("approval-status", "Attaching proposed patch...");
      try {
        const result = await postJson("/api/approvals/patch", {
          id: byId("patch-approval-id").value,
          patch: byId("patch-text").value
        });
        setText("approval-status", `Attached patch to ${result.approval.id}. Approve the request before applying it.`);
        byId("patch-text").value = "";
        await loadApprovals();
      } catch (error) {
        setText("approval-status", error.message);
      }
    });
  }

  const rescanButton = byId("rescan-button");
  if (rescanButton) {
    rescanButton.addEventListener("click", async () => {
      const reset = setButtonBusy(rescanButton, "Scanning...");
      try {
        const result = await postJson("/api/action", { action: "rescan" });
        setText("dash-warning", result.message);
        await loadStatus();
        await loadDashboard();
      } catch (error) {
        setText("dash-warning", error.message);
      } finally {
        reset();
      }
    });
  }

  const starterPrompt = byId("starter-prompt");
  if (starterPrompt) {
    starterPrompt.addEventListener("click", () => {
      const both = document.querySelector('input[name="target"][value="both"]');
      if (both) both.checked = true;
      const box = byId("route-message");
      if (box) {
        box.value = "Based on the saved project memory and current scan, what should I test next? Give me a verdict, risks, decision worth saving, and one next action.";
        box.focus();
      }
    });
  }

  const gitReview = byId("git-review-prompt");
  if (gitReview) {
    gitReview.addEventListener("click", () => {
      const box = byId("route-message");
      if (!box) return;
      box.value = `Review this git state before I commit or push. Give me: risk, files to inspect, suggested commit message, and whether to split the work.\n\n${gitSummary(lastGitStatus)}`;
      const codex = document.querySelector('input[name="target"][value="codex"]');
      if (codex) codex.checked = true;
      box.focus();
    });
  }

  const gitDiffReview = byId("git-diff-review");
  if (gitDiffReview) {
    gitDiffReview.addEventListener("click", async () => {
      const reset = setButtonBusy(gitDiffReview, "Loading diff...");
      try {
        const diff = await getJson("/api/git/diff");
        const box = byId("route-message");
        if (!box) return;
        box.value = [
          "Review this real git diff before I commit. Give me: risk, files to inspect, suggested commit message, and whether to split the work.",
          "",
          "Git status:",
          diff.status || "clean",
          "",
          "Diff stat:",
          diff.stat || diff.cachedStat || "No diff stat.",
          "",
          "Working tree diff:",
          diff.diff || "No working tree diff.",
          "",
          "Staged diff:",
          diff.cachedDiff || "No staged diff."
        ].join("\n");
        const codex = document.querySelector('input[name="target"][value="codex"]');
        if (codex) codex.checked = true;
        box.focus();
        box.scrollIntoView({ block: "center", behavior: "smooth" });
        setText("git-action-status", "Loaded real diff into the prompt. Send it to Codex when ready.");
      } catch (error) {
        setText("git-action-status", error.message);
      } finally {
        reset();
        applyGitStatus(lastGitStatus);
      }
    });
  }

  const gitCommit = byId("git-commit-button");
  if (gitCommit) {
    gitCommit.addEventListener("click", async () => {
      const messageInput = byId("git-commit-message");
      const message = messageInput && messageInput.value.trim();
      if (!message) {
        setText("git-action-status", "Add a commit message first.");
        if (messageInput) messageInput.focus();
        return;
      }
      const confirm = await requestTypedConfirmation({
        title: "Create local commit",
        body: "Fob will stage non-Fob memory files and create a local commit. Review the git state first.",
        expected: "COMMIT",
        confirmLabel: "Commit"
      });
      if (confirm === null) return;
      const reset = setButtonBusy(gitCommit, "Committing...");
      try {
        const result = await postJson("/api/git/commit", { message, confirm });
        setText("git-action-status", `${result.message} ${result.stdout || ""}`.trim());
        if (messageInput) messageInput.value = "";
        await loadStatus();
        await loadDashboard();
      } catch (error) {
        setText("git-action-status", error.message);
      } finally {
        reset();
        applyGitStatus(lastGitStatus);
      }
    });
  }

  const gitPush = byId("git-push-button");
  if (gitPush) {
    gitPush.addEventListener("click", async () => {
      const confirm = await requestTypedConfirmation({
        title: "Push to remote",
        body: "Fob will push clean local commits to the configured remote. Use this only when you are ready to publish the branch.",
        expected: "PUSH",
        confirmLabel: "Push"
      });
      if (confirm === null) return;
      const reset = setButtonBusy(gitPush, "Pushing...");
      try {
        const result = await postJson("/api/git/push", { confirm });
        setText("git-action-status", `${result.message} ${result.stdout || result.stderr || ""}`.trim());
        await loadStatus();
        await loadDashboard();
      } catch (error) {
        setText("git-action-status", error.message);
      } finally {
        reset();
        applyGitStatus(lastGitStatus);
      }
    });
  }

  const gitCopy = byId("git-summary-copy");
  if (gitCopy) {
    gitCopy.addEventListener("click", async () => {
      const text = gitSummary(lastGitStatus);
      try {
        await navigator.clipboard.writeText(text);
        setText("dash-git-nudge", "Copied git summary.");
      } catch {
        setText("dash-git-nudge", text);
      }
    });
  }
}

function addManualSaveBar() {
  const output = byId("route-output");
  if (!output || byId("manual-save-bar")) return;

  const bar = document.createElement("div");
  bar.id = "manual-save-bar";
  bar.className = "manual-save-bar";
  bar.style.display = "none";

  const text = document.createElement("span");
  text.textContent = "Already have a useful answer here?";
  bar.appendChild(text);

  bar.appendChild(nextActionButton("Pin visible answer", async () => {
    text.textContent = "Saving visible answer as a pin...";
    try {
      const saved = await saveCurrentOutput("pin", "visible answer");
      text.textContent = saved.message;
      await loadDashboard();
    } catch (error) {
      text.textContent = error.message;
    }
  }));

  bar.appendChild(nextActionButton("Save visible answer", async () => {
    text.textContent = "Saving visible answer to memory...";
    try {
      const saved = await saveCurrentOutput("memory", "visible answer");
      text.textContent = saved.message;
      await loadDashboard();
    } catch (error) {
      text.textContent = error.message;
    }
  }));

  output.parentNode.insertBefore(bar, output.nextSibling);
}

loadStatus();
loadDashboard();
loadApprovals();
bindControls();
addManualSaveBar();
connectLiveStatus();
