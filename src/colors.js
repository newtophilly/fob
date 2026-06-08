function shouldColor() {
  if (process.env.AGENT_BRIDGE_COLOR === "0") return false;
  if (process.env.FORCE_COLOR || process.env.AGENT_BRIDGE_COLOR === "1") return true;
  if (process.env.NO_COLOR) return false;
  return Boolean(process.stdout.isTTY);
}

function wrap(code, text) {
  if (!shouldColor()) return text;
  return `\x1b[${code}m${text}\x1b[0m`;
}

function bold(text) {
  return wrap("1", text);
}

function dim(text) {
  return wrap("2", text);
}

function cyan(text) {
  return wrap("36", text);
}

function green(text) {
  return wrap("32", text);
}

function yellow(text) {
  return wrap("33", text);
}

function magenta(text) {
  return wrap("35", text);
}

function colorImportantLines(text) {
  return String(text || "")
    .split("\n")
    .map((line) => {
      if (/^Verdict:/.test(line)) return bold(green(line));
      if (/^Recommendation:/.test(line)) return bold(cyan(line));
      if (/^Conflict( detected| type)?:/i.test(line)) return bold(yellow(line));
      if (/^Resolution:/i.test(line)) return bold(green(line));
      if (/^(Evidence|Assumptions|Risk|Validation|What not to do|Status):/i.test(line)) return bold(cyan(line));
      if (/^Decision worth saving:/.test(line)) return bold(yellow(line));
      if (/^Next action:/.test(line)) return bold(magenta(line));
      if (/^Using saved (decision|decisions|memory|preference|preferences|context):/i.test(line)) {
        return bold(yellow(line));
      }
      if (/^Save candidate:/i.test(line)) return yellow(line);
      return line;
    })
    .join("\n");
}

module.exports = {
  bold,
  colorImportantLines,
  cyan,
  dim,
  green,
  magenta,
  shouldColor,
  yellow
};
