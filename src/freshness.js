const fs = require("fs");
const path = require("path");
const { toPosix } = require("./fs-utils");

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

function walkChangedFiles(root, sinceMs, maxEntries = 5000) {
  const changed = [];
  let seen = 0;

  function visit(dir, depth) {
    if (seen >= maxEntries || depth > 6) return;

    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      if (seen >= maxEntries) return;
      if (IGNORED_DIRS.has(entry.name)) continue;
      if (entry.name.startsWith(".") && entry.name !== ".env.example") continue;

      const fullPath = path.join(dir, entry.name);
      let stat;
      try {
        stat = fs.statSync(fullPath);
      } catch {
        continue;
      }

      seen += 1;

      if (entry.isDirectory()) {
        visit(fullPath, depth + 1);
        continue;
      }

      if (stat.mtimeMs > sinceMs + 1000) {
        changed.push({
          path: toPosix(path.relative(root, fullPath)),
          modifiedAt: stat.mtime.toISOString()
        });
      }
    }
  }

  visit(root, 0);
  changed.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  return { changed, seen, capped: seen >= maxEntries };
}

function scanFreshness(root, project) {
  const scannedAt = project && project.scan && project.scan.scannedAt;
  if (!scannedAt) {
    return {
      scannedAt: null,
      stale: true,
      changedCount: 0,
      changedFiles: [],
      message: "No scan has been saved yet. Run a scan before trusting project context."
    };
  }

  const sinceMs = new Date(scannedAt).getTime();
  if (!Number.isFinite(sinceMs)) {
    return {
      scannedAt,
      stale: true,
      changedCount: 0,
      changedFiles: [],
      message: "The saved scan timestamp could not be read. Rescan this project."
    };
  }

  const { changed, capped } = walkChangedFiles(root, sinceMs);
  const stale = changed.length > 0;
  return {
    scannedAt,
    stale,
    changedCount: changed.length,
    changedFiles: changed.slice(0, 12),
    capped,
    message: stale
      ? `${changed.length} file(s) changed after the last scan. Rescan so Fob sees the current project shape.`
      : "Project scan is current."
  };
}

module.exports = { scanFreshness };
