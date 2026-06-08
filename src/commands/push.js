const {
  appendConflict,
  appendDecision,
  appendMemory,
  appendPin,
  appendPreference
} = require("../memory");

function parsePushArgs(argv) {
  let kind = "memory";
  let label = "";
  const textParts = [];

  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];

    if (item === "--memory") {
      kind = "memory";
      continue;
    }

    if (item === "--decision") {
      kind = "decision";
      continue;
    }

    if (item === "--preference") {
      kind = "preference";
      continue;
    }

    if (item === "--pin") {
      kind = "pin";
      continue;
    }

    if (item === "--conflict") {
      kind = "conflict";
      continue;
    }

    if ((item === "--label" || item === "-l") && argv[i + 1]) {
      label = argv[i + 1];
      i += 1;
      continue;
    }

    textParts.push(item);
  }

  return {
    kind,
    label: label.trim(),
    text: textParts.join(" ").trim()
  };
}

async function pushCommand(root, argv = []) {
  const { kind, label, text } = parsePushArgs(argv);

  if (!text) {
    console.log("Usage: fob push [--memory|--decision|--preference|--pin|--conflict] [--label <label>] <note>");
    return;
  }

  if (kind === "memory") {
    appendMemory(root, text);
    console.log("Saved to memory.");
    return;
  }

  if (kind === "decision") {
    appendDecision(root, label ? `[${label}] ${text}` : text);
    console.log("Saved to decisions.");
    return;
  }

  if (kind === "preference") {
    appendPreference(root, text);
    console.log("Saved to preferences.");
    return;
  }

  if (kind === "pin") {
    appendPin(root, text, label);
    console.log("Pinned note saved.");
    return;
  }

  if (kind === "conflict") {
    appendConflict(root, text, label);
    console.log("Saved to conflict resolutions.");
  }
}

module.exports = { pushCommand };
