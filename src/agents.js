const { spawn, spawnSync } = require("child_process");
const { buildContextPacket, getPerformanceProfile, loadContext } = require("./memory");

function commandExists(command) {
  const checker = process.platform === "win32" ? "where" : "which";
  const result = spawnSync(checker, [command], { encoding: "utf8" });
  return result.status === 0;
}

// On Windows, npm-installed CLIs (claude, codex, ...) are .cmd shims that
// require a shell to launch. With shell:true, Node does not auto-quote args,
// so quote any that contain spaces or shell metacharacters.
function quoteWinArg(arg) {
  const value = String(arg);
  if (value === "") return '""';
  return /[\s"&|<>^()]/.test(value) ? `"${value.replace(/"/g, '\\"')}"` : value;
}

function runProcess(command, args, options = {}) {
  return new Promise((resolve) => {
    const isWindows = process.platform === "win32";
    const child = spawn(command, isWindows ? args.map(quoteWinArg) : args, {
      cwd: options.cwd,
      env: process.env,
      stdio: ["pipe", "pipe", "pipe"],
      shell: isWindows
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    function finish(value) {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve(value);
    }

    const timeout = setTimeout(() => {
      child.kill("SIGTERM");
      finish({
        ok: false,
        stdout,
        stderr: `${stderr}\nTimed out after ${options.timeoutMs || 180000}ms`.trim()
      });
    }, options.timeoutMs || 180000);

    if (options.inputText) {
      child.stdin.write(options.inputText);
    }
    child.stdin.end();

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", (error) => {
      finish({ ok: false, stdout, stderr: error.message });
    });

    child.on("close", (code) => {
      finish({ ok: code === 0, stdout, stderr, code });
    });
  });
}

async function askClaude(root, message, purpose) {
  if (!commandExists("claude")) {
    return {
      ok: false,
      text: "Claude CLI was not found on PATH."
    };
  }

  const performance = getPerformanceProfile(loadContext(root));
  const prompt = buildContextPacket(root, "claude", message, purpose);
  const result = await runProcess(
    "claude",
    ["-p", "--output-format", "text", "--tools", "", "--effort", performance.claudeEffort],
    { cwd: root, timeoutMs: performance.timeoutMs, inputText: prompt }
  );

  return {
    ok: result.ok,
    text: (result.stdout || result.stderr || "").trim(),
    stderr: result.stderr
  };
}

async function askCodex(root, message, purpose) {
  if (!commandExists("codex")) {
    return {
      ok: false,
      text: "Codex CLI was not found on PATH."
    };
  }

  const performance = getPerformanceProfile(loadContext(root));
  const prompt = buildContextPacket(root, "codex", message, purpose);
  const result = await runProcess(
    "codex",
    ["exec", "--skip-git-repo-check", "--sandbox", "read-only", "-C", root, "-"],
    { cwd: root, timeoutMs: performance.timeoutMs, inputText: prompt }
  );

  return {
    ok: result.ok,
    text: (result.stdout || result.stderr || "").trim(),
    stderr: result.stderr
  };
}

function localSynthesis(question, claudeText, codexText, mode = "both") {
  return `Fob synthesis

Verdict:
- Choose the smallest next action that resolves the main uncertainty.

Question:
${question}

Mode:
${mode}

Agreement:
- Review the Claude and Codex sections above for overlapping recommendations.

Disagreement:
- Review differences in product judgment, implementation risk, or suggested next steps.

Recommendation:
- Use the agreement and disagreement above to make a concrete decision.

Decision to save:
- Save a decision only if this changes the project direction, scope, stack, UI direction, or workflow.

Next action:
- Use /decide to save a decision, /remember to save durable context, or route a follow-up with @claude, @codex, or @both.
`;
}

function localConflictResolution(question, claudeText, codexText) {
  return `Verdict:
- Keep the conflict unresolved until the user validates the evidence.

Conflict:
- Claude and Codex may be pointing at different risks or scopes.

Conflict type:
- unknown

Claude position:
${claudeText || "(no Claude response)"}

Codex position:
${codexText || "(no Codex response)"}

Evidence:
- Review the responses above and inspect the files/tests they cite.

Assumptions:
- Fob could not run the full resolution synthesis.

Risk:
- Saving a premature decision could preserve the wrong tradeoff.

Resolution:
- Run the smallest validation step before changing project direction.

Validation:
- Ask for file/test evidence, then save the resolution.

What not to do:
- Do not let the agents re-litigate this later without new evidence.

Status:
- unresolved

Decision worth saving:
- Conflict remains unresolved pending validation.

Next action:
- Ask for evidence or run a focused implementation plan.
`;
}

async function synthesize(root, question, claudeText, codexText, mode = "both") {
  if (!commandExists("claude")) {
    return localSynthesis(question, claudeText, codexText, mode);
  }

  const performance = getPerformanceProfile(loadContext(root));
  const prompt = `You are Fob's synthesis layer.

The user asked:
${question}

Claude response:
${claudeText}

Codex response:
${codexText}

Create a concise terminal-friendly synthesis with exactly these sections:

Verdict:
Recommendation:
Agreement:
Disagreement:
Risks:
Decision worth saving:
Next action:

Rules:
- Verdict must be the first section.
- Verdict must be one direct sentence that takes a position.
- If the agents agree, say so plainly.
- If the agents disagree, name the practical decision the user needs to make.

Do not add fluff. Do not pretend certainty where the inputs are uncertain.`;

  const result = await runProcess(
    "claude",
    ["-p", "--output-format", "text", "--tools", "", "--effort", performance.claudeEffort],
    { cwd: root, timeoutMs: performance.timeoutMs, inputText: prompt }
  );

  if (!result.ok || !(result.stdout || "").trim()) {
    return localSynthesis(question, claudeText, codexText, mode);
  }

  return result.stdout.trim();
}

async function resolveConflict(root, question, claudeText, codexText) {
  if (!commandExists("claude")) {
    return localConflictResolution(question, claudeText, codexText);
  }

  const performance = getPerformanceProfile(loadContext(root));
  const prompt = `You are Fob's conflict-resolution layer.

The user asked:
${question}

Claude response:
${claudeText}

Codex response:
${codexText}

Create a concise, durable conflict record with exactly these sections:

Verdict:
Conflict:
Conflict type:
Claude position:
Codex position:
Evidence:
Assumptions:
Risk:
Resolution:
Validation:
What not to do:
Status:
Decision worth saving:
Next action:

Rules:
- Verdict must be the first section and take a position.
- Conflict must name the real practical disagreement. If there is no real disagreement, say "No substantive conflict" and explain the shared path.
- Conflict type must be one of: architecture, UI, product, security, performance, dependency, cost, scope, workflow, unknown.
- Evidence must cite concrete facts, files, tests, commands, constraints, or missing proof from the responses.
- Resolution must choose one of: decide now, run a small test, defer, ask human.
- Status must be one of: resolved, unresolved, superseded.
- What not to do must protect the project from repeating the wrong path later.
- Decision worth saving must be one durable sentence suitable for project memory.
- Do not add fluff. Do not pretend certainty where the inputs are uncertain.`;

  const result = await runProcess(
    "claude",
    ["-p", "--output-format", "text", "--tools", "", "--effort", performance.claudeEffort],
    { cwd: root, timeoutMs: performance.timeoutMs, inputText: prompt }
  );

  if (!result.ok || !(result.stdout || "").trim()) {
    return localConflictResolution(question, claudeText, codexText);
  }

  return result.stdout.trim();
}

module.exports = {
  askClaude,
  askCodex,
  commandExists,
  resolveConflict,
  synthesize
};
