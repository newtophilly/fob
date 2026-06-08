const fs = require("fs");
const path = require("path");
const { exists, readJson, readText, toPosix } = require("./fs-utils");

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

function detectPackageManager(root) {
  if (exists(path.join(root, "pnpm-lock.yaml"))) return "pnpm";
  if (exists(path.join(root, "yarn.lock"))) return "yarn";
  if (exists(path.join(root, "package-lock.json"))) return "npm";
  if (exists(path.join(root, "bun.lockb")) || exists(path.join(root, "bun.lock"))) return "bun";
  return null;
}

function detectFramework(root, pkg) {
  const deps = {
    ...pkg.dependencies,
    ...pkg.devDependencies
  };

  if (deps.next || exists(path.join(root, "next.config.js")) || exists(path.join(root, "next.config.mjs"))) {
    return "Next.js";
  }
  if (deps["@remix-run/react"]) return "Remix";
  if (deps.astro || exists(path.join(root, "astro.config.mjs"))) return "Astro";
  if (deps.expo) return "Expo";
  if (deps["react-native"]) return "React Native";
  if (deps.vite || exists(path.join(root, "vite.config.js")) || exists(path.join(root, "vite.config.ts"))) {
    return deps.react ? "Vite + React" : "Vite";
  }
  if (deps.react) return "React";
  if (deps.vue) return "Vue";
  if (deps.svelte) return "Svelte";
  if (exists(path.join(root, "Cargo.toml"))) return "Rust";
  if (exists(path.join(root, "pyproject.toml"))) return "Python";
  return null;
}

function detectStyling(root, pkg) {
  const deps = {
    ...pkg.dependencies,
    ...pkg.devDependencies
  };

  const styling = [];
  if (deps.tailwindcss || exists(path.join(root, "tailwind.config.js")) || exists(path.join(root, "tailwind.config.ts"))) {
    styling.push("Tailwind CSS");
  }
  if (deps["styled-components"]) styling.push("styled-components");
  if (deps["@emotion/react"]) styling.push("Emotion");
  if (deps.sass) styling.push("Sass");
  return styling;
}

function detectTests(root, pkg) {
  const deps = {
    ...pkg.dependencies,
    ...pkg.devDependencies
  };

  const tests = [];
  for (const name of ["vitest", "jest", "playwright", "cypress", "mocha"]) {
    if (deps[name]) tests.push(name);
  }
  if (pkg.scripts && pkg.scripts.test) tests.push("test script");
  if (exists(path.join(root, "tests"))) tests.push("tests/");
  if (exists(path.join(root, "__tests__"))) tests.push("__tests__/");
  return [...new Set(tests)];
}

function listTopLevel(root) {
  const entries = fs.readdirSync(root, { withFileTypes: true });
  return entries
    .filter((entry) => !IGNORED_DIRS.has(entry.name))
    .filter((entry) => !entry.name.startsWith(".") || entry.name === ".env.example")
    .slice(0, 80)
    .map((entry) => ({
      name: entry.name,
      type: entry.isDirectory() ? "dir" : "file"
    }));
}

function walkStructure(root, maxEntries = 140) {
  const results = [];

  function visit(dir, depth) {
    if (results.length >= maxEntries || depth > 3) return;

    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }

    entries
      .filter((entry) => !IGNORED_DIRS.has(entry.name))
      .filter((entry) => !entry.name.startsWith(".") || entry.name === ".env.example")
      .sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
        return a.name.localeCompare(b.name);
      })
      .slice(0, 40)
      .forEach((entry) => {
        if (results.length >= maxEntries) return;
        const full = path.join(dir, entry.name);
        const rel = toPosix(path.relative(root, full));
        results.push(`${"  ".repeat(depth)}${entry.isDirectory() ? "- " : "- "}${rel}${entry.isDirectory() ? "/" : ""}`);
        if (entry.isDirectory()) visit(full, depth + 1);
      });
  }

  visit(root, 0);
  return results;
}

function readReadmeSummary(root) {
  const names = ["README.md", "readme.md", "README.txt"];
  const found = names.find((name) => exists(path.join(root, name)));
  if (!found) return null;
  const raw = readText(path.join(root, found), "");
  return raw.split("\n").slice(0, 40).join("\n").trim();
}

function scanProject(root) {
  const packagePath = path.join(root, "package.json");
  const pkg = exists(packagePath) ? readJson(packagePath, {}) : {};
  const hasPackage = Boolean(pkg.name || exists(packagePath));
  const framework = detectFramework(root, pkg);
  const styling = detectStyling(root, pkg);
  const tests = detectTests(root, pkg);
  const packageManager = detectPackageManager(root);
  const topLevel = listTopLevel(root);

  const scan = {
    scannedAt: new Date().toISOString(),
    name: pkg.name || path.basename(root),
    root,
    git: exists(path.join(root, ".git")),
    packageJson: hasPackage,
    packageManager,
    framework,
    language: exists(path.join(root, "tsconfig.json")) ? "TypeScript" : hasPackage ? "JavaScript" : null,
    styling,
    tests,
    scripts: pkg.scripts || {},
    topLevel,
    readmeExcerpt: readReadmeSummary(root)
  };

  if (exists(path.join(root, "app"))) scan.appDir = "app/";
  if (exists(path.join(root, "pages"))) scan.pagesDir = "pages/";
  if (exists(path.join(root, "src"))) scan.srcDir = "src/";
  if (exists(path.join(root, "components"))) scan.componentsDir = "components/";

  scan.confidence = scan.packageJson || scan.readmeExcerpt || scan.topLevel.length > 4 ? "medium" : "low";
  return scan;
}

function formatStackMarkdown(scan) {
  const lines = [
    "# Project Stack",
    "",
    `Scanned: ${scan.scannedAt}`,
    `Confidence: ${scan.confidence}`,
    "",
    "## Detected",
    "",
    `- Name: ${scan.name}`,
    `- Git: ${scan.git ? "yes" : "no"}`,
    `- Package JSON: ${scan.packageJson ? "yes" : "no"}`,
    `- Package manager: ${scan.packageManager || "not detected"}`,
    `- Framework: ${scan.framework || "not detected"}`,
    `- Language: ${scan.language || "not detected"}`,
    `- Styling: ${scan.styling.length ? scan.styling.join(", ") : "not detected"}`,
    `- Tests: ${scan.tests.length ? scan.tests.join(", ") : "not detected"}`,
    "",
    "## Scripts",
    ""
  ];

  const scripts = Object.entries(scan.scripts || {});
  if (scripts.length) {
    for (const [name, command] of scripts) lines.push(`- ${name}: \`${command}\``);
  } else {
    lines.push("- No package scripts detected.");
  }

  if (scan.readmeExcerpt) {
    lines.push("", "## README Excerpt", "", scan.readmeExcerpt);
  }

  return `${lines.join("\n")}\n`;
}

function formatStructureMarkdown(scan) {
  const lines = [
    "# Project Structure",
    "",
    "This is a bounded import scan. It intentionally skips build output, dependencies, git internals, and Fob files.",
    "",
    "## Top Level",
    ""
  ];

  if (scan.topLevel.length) {
    for (const entry of scan.topLevel) {
      lines.push(`- ${entry.name}${entry.type === "dir" ? "/" : ""}`);
    }
  } else {
    lines.push("- No visible top-level project files detected.");
  }

  lines.push("", "## Bounded Tree", "");
  const tree = walkStructure(scan.root);
  if (tree.length) {
    lines.push(...tree);
  } else {
    lines.push("- No project structure detected.");
  }

  return `${lines.join("\n")}\n`;
}

module.exports = {
  formatStackMarkdown,
  formatStructureMarkdown,
  scanProject
};
