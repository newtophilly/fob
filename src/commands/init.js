const readline = require("readline/promises");
const { stdin: input, stdout: output } = require("process");
const { defaultPermissions, defaultProjectConfig } = require("../defaults");
const { exists, readJson, writeJson } = require("../fs-utils");
const { bridgePaths } = require("../paths");
const { ensureBridgeFiles, updateScan } = require("../project");

async function ask(rl, question, fallback) {
  if (!process.stdin.isTTY) return fallback;
  const answer = (await rl.question(`${question} `)).trim();
  return answer || fallback;
}

function normalizeChoice(value, choices, fallback) {
  const lowered = String(value || "").toLowerCase();
  return choices[lowered] || choices[value] || fallback;
}

async function initProject(root) {
  const scanResult = updateScan(root);
  const paths = bridgePaths(root);

  if (!process.stdin.isTTY) {
    console.log("Fob initialized with defaults.");
    console.log("Run: fob start");
    return;
  }

  const existingProject = exists(paths.project) ? readJson(paths.project, defaultProjectConfig(scanResult.scan)) : {};
  const existingPermissions = exists(paths.permissions) ? readJson(paths.permissions, defaultPermissions(scanResult.scan)) : {};

  console.log("Welcome to Fob.");
  console.log("");
  console.log("Recommended setup:");
  console.log("- Mode: mixed");
  console.log("- Claude: strategy, UX, planning, critique");
  console.log("- Codex: feasibility, implementation, code review");
  console.log("- Files: ask before editing");
  console.log(`- Git: ${scanResult.scan.git ? "human pushes" : "no git actions"}`);
  console.log("- Memory: ask before saving durable notes");
  console.log("");

  const rl = readline.createInterface({ input, output });
  try {
    const useRecommended = await ask(rl, "Use recommended setup? (Y/n)", "y");

    if (useRecommended.toLowerCase().startsWith("n")) {
      const modeAnswer = await ask(
        rl,
        "Project mode: 1 ideas, 2 UI/product, 3 code, 4 mixed? [4]",
        "4"
      );
      const editAnswer = await ask(
        rl,
        "File edits: 1 advice only, 2 ask first, 3 edit with approval? [2]",
        "2"
      );
      const gitAnswer = await ask(
        rl,
        "Git: 1 no git, 2 local commits, 3 human pushes, 4 push after approval? [3]",
        scanResult.scan.git ? "3" : "1"
      );

      existingProject.mode = normalizeChoice(
        modeAnswer,
        {
          1: "ideas",
          2: "ui-product",
          3: "code",
          4: "mixed",
          ideas: "ideas",
          ui: "ui-product",
          code: "code",
          mixed: "mixed"
        },
        "mixed"
      );
      existingPermissions.fileEdits = normalizeChoice(
        editAnswer,
        {
          1: "advice-only",
          2: "ask-first",
          3: "approve-before-apply"
        },
        "ask-first"
      );
      existingPermissions.git = normalizeChoice(
        gitAnswer,
        {
          1: "no-git",
          2: "local-commits",
          3: "human-pushes",
          4: "push-after-approval"
        },
        scanResult.scan.git ? "human-pushes" : "no-git"
      );
    } else {
      existingProject.mode = existingProject.mode || "mixed";
      existingPermissions.fileEdits = existingPermissions.fileEdits || "ask-first";
      existingPermissions.git = existingPermissions.git || (scanResult.scan.git ? "human-pushes" : "no-git");
    }

    existingProject.name = existingProject.name || scanResult.scan.name;
    existingProject.updatedAt = new Date().toISOString();
    existingProject.scan = scanResult.scan;
    existingPermissions.memorySaving = existingPermissions.memorySaving || "ask-first";

    ensureBridgeFiles(root, scanResult.scan);
    writeJson(paths.project, existingProject);
    writeJson(paths.permissions, existingPermissions);

    console.log("");
    console.log("Fob initialized.");
    console.log("Run: fob start");
  } finally {
    rl.close();
  }
}

module.exports = { initProject };
