const fs = require("fs");
const path = require("path");

const IGNORED_DIRS = new Set([
  ".agent-bridge",
  ".git",
  ".next",
  ".turbo",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "out",
  "target",
  "vendor"
]);

function shouldIgnore(root, fileName = "") {
  if (!fileName) return false;
  const normalized = String(fileName).split(path.sep);
  const parts = normalized.length > 1 ? normalized : String(fileName).split(/[\\/]/);
  if (parts.some((part) => IGNORED_DIRS.has(part))) return true;
  const rel = path.relative(root, path.join(root, fileName));
  return rel.startsWith("..");
}

function createProjectWatcher(root, onChange, options = {}) {
  const debounceMs = options.debounceMs || 700;
  let timer = null;
  let watcher = null;
  let closed = false;

  function emit(fileName) {
    if (closed || shouldIgnore(root, fileName)) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (closed) return;
      onChange({
        type: "project_changed",
        path: fileName || null,
        at: new Date().toISOString()
      });
    }, debounceMs);
  }

  try {
    watcher = fs.watch(root, { recursive: true }, (eventType, fileName) => {
      if (eventType === "change" || eventType === "rename") {
        emit(fileName);
      }
    });
    return {
      mode: "fs.watch",
      close() {
        closed = true;
        clearTimeout(timer);
        if (watcher) watcher.close();
      }
    };
  } catch (error) {
    process.stderr.write(`[Fob] File watcher unavailable: ${error.message}\n`);
    return {
      mode: "unavailable",
      close() {
        closed = true;
        clearTimeout(timer);
      }
    };
  }
}

module.exports = { createProjectWatcher };
