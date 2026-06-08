const { spawnSync } = require("child_process");
const path = require("path");
const { exists } = require("./fs-utils");

const MAX_DIFF_CHARS = 120000;
const MAX_PATCH_CHARS = 500000;

function runGit(root, args, options = {}) {
  const result = spawnSync("git", args, {
    cwd: root,
    encoding: "utf8",
    input: options.input || undefined,
    maxBuffer: options.maxBuffer || 1024 * 1024 * 20
  });
  return {
    ok: result.status === 0,
    status: result.status,
    stdout: result.stdout || "",
    stderr: result.stderr || ""
  };
}

function assertGit(root) {
  if (!exists(path.join(root, ".git"))) {
    throw new Error("This project is not a git repository.");
  }
}

function truncate(value, limit = MAX_DIFF_CHARS) {
  const text = String(value || "");
  if (text.length <= limit) return { text, truncated: false };
  return {
    text: `${text.slice(0, limit)}\n\n[Fob truncated ${text.length - limit} more characters.]`,
    truncated: true
  };
}

function rejectPrivateBridgePath(text) {
  if (/(^|\n)(diff --git a\/\.agent-bridge\/|--- a\/\.agent-bridge\/|\+\+\+ b\/\.agent-bridge\/)/.test(String(text || ""))) {
    throw new Error("Refusing to apply or commit Fob private memory files.");
  }
}

function getGitDiff(root) {
  assertGit(root);
  const status = runGit(root, ["status", "--short"]);
  const stat = runGit(root, ["diff", "--stat"]);
  const cachedStat = runGit(root, ["diff", "--cached", "--stat"]);
  const diff = truncate(runGit(root, ["diff", "--"]).stdout);
  const cachedDiff = truncate(runGit(root, ["diff", "--cached", "--"]).stdout);
  return {
    ok: true,
    status: status.stdout.trimEnd(),
    stat: stat.stdout.trimEnd(),
    cachedStat: cachedStat.stdout.trimEnd(),
    diff: diff.text,
    diffTruncated: diff.truncated,
    cachedDiff: cachedDiff.text,
    cachedDiffTruncated: cachedDiff.truncated
  };
}

function stagedHasChanges(root) {
  const result = runGit(root, ["diff", "--cached", "--quiet"]);
  return result.status === 1;
}

function commitChanges(root, input = {}) {
  assertGit(root);
  const message = String(input.message || "").trim();
  const confirm = String(input.confirm || "").trim();

  if (confirm !== "COMMIT") {
    throw new Error("Commit requires typed confirmation: COMMIT.");
  }

  if (!message) {
    throw new Error("Commit message is required.");
  }

  const status = runGit(root, ["status", "--short"]);
  if (!status.stdout.trim()) {
    throw new Error("There are no local changes to commit.");
  }

  const add = runGit(root, ["add", "-A", "--", ".", ":(exclude).agent-bridge"]);
  if (!add.ok) {
    throw new Error(add.stderr.trim() || "git add failed.");
  }

  const stagedNames = runGit(root, ["diff", "--cached", "--name-only"]);
  rejectPrivateBridgePath(`\n${stagedNames.stdout.split("\n").map((item) => `diff --git a/${item} b/${item}`).join("\n")}`);

  if (!stagedHasChanges(root)) {
    throw new Error("No committable changes after excluding .agent-bridge.");
  }

  const commit = runGit(root, ["commit", "-m", message]);
  if (!commit.ok) {
    throw new Error(commit.stderr.trim() || commit.stdout.trim() || "git commit failed.");
  }

  return {
    ok: true,
    message: "Commit created.",
    stdout: commit.stdout.trim(),
    stderr: commit.stderr.trim()
  };
}

function pushChanges(root, input = {}) {
  assertGit(root);
  const confirm = String(input.confirm || "").trim();
  if (confirm !== "PUSH") {
    throw new Error("Push requires typed confirmation: PUSH.");
  }

  const dirty = runGit(root, ["status", "--short"]);
  if (dirty.stdout.trim()) {
    throw new Error("Commit or discard local changes before pushing.");
  }

  const push = runGit(root, ["push"]);
  if (!push.ok) {
    throw new Error(push.stderr.trim() || push.stdout.trim() || "git push failed.");
  }

  return {
    ok: true,
    message: "Pushed to remote.",
    stdout: push.stdout.trim(),
    stderr: push.stderr.trim()
  };
}

function applyUnifiedPatch(root, patchText) {
  assertGit(root);
  const patch = String(patchText || "");
  if (!patch.trim()) throw new Error("Patch text is required.");
  if (patch.length > MAX_PATCH_CHARS) throw new Error("Patch is too large for the approval apply path.");
  rejectPrivateBridgePath(patch);

  const check = runGit(root, ["apply", "--check", "--whitespace=nowarn", "-"], { input: patch });
  if (!check.ok) {
    throw new Error(check.stderr.trim() || check.stdout.trim() || "Patch check failed.");
  }

  const applied = runGit(root, ["apply", "--whitespace=nowarn", "-"], { input: patch });
  if (!applied.ok) {
    throw new Error(applied.stderr.trim() || applied.stdout.trim() || "Patch apply failed.");
  }

  return {
    ok: true,
    message: "Patch applied to local files.",
    stdout: applied.stdout.trim(),
    stderr: applied.stderr.trim()
  };
}

module.exports = {
  applyUnifiedPatch,
  commitChanges,
  getGitDiff,
  pushChanges,
  runGit
};
