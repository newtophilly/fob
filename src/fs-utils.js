const fs = require("fs");
const path = require("path");

function bridgeDir(root) {
  return path.join(root, ".agent-bridge");
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readText(file, fallback = "") {
  try {
    return fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

function writeText(file, value) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, value);
}

function appendText(file, value) {
  ensureDir(path.dirname(file));
  fs.appendFileSync(file, value);
}

function readJson(file, fallback = {}) {
  const raw = readText(file, "");
  if (!raw.trim()) return fallback;
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`Could not parse JSON at ${file}: ${error.message}`);
  }
}

function writeJson(file, value) {
  writeText(file, `${JSON.stringify(value, null, 2)}\n`);
}

function exists(file) {
  return fs.existsSync(file);
}

// Normalize a path to forward slashes so displayed/compared paths are
// consistent across macOS, Linux, and Windows (where path.relative emits "\").
function toPosix(file) {
  return String(file).split(path.sep).join("/");
}

function safeRelative(root, file) {
  return toPosix(path.relative(root, file) || ".");
}

module.exports = {
  appendText,
  bridgeDir,
  ensureDir,
  exists,
  readJson,
  readText,
  safeRelative,
  toPosix,
  writeJson,
  writeText
};

