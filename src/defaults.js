function defaultProjectConfig(scan = {}) {
  return {
    name: scan.name || "Untitled Project",
    mode: "mixed",
    version: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    defaultRouting: {
      claude: "planning, product thinking, UX critique, writing, review",
      codex: "technical feasibility, implementation, debugging, code review"
    },
    performance: {
      profile: "balanced"
    },
    scan
  };
}

function defaultPermissions(scan = {}) {
  return {
    fileEdits: "ask-first",
    git: scan.git ? "human-pushes" : "no-git",
    shellCommands: "ask-first",
    packageInstalls: "ask-first",
    destructiveActions: "deny-by-default",
    memorySaving: "ask-first"
  };
}

const defaultAgentsMarkdown = `# Fob Agents

## Claude

Default role:

- Planning
- Product thinking
- UX critique
- Writing and positioning
- Review and risk finding

Style:

- Be direct and structured.
- Prefer decisions and next actions over long open-ended brainstorming.
- Flag assumptions and unresolved uncertainty.

## Codex

Default role:

- Technical feasibility
- Implementation planning
- Debugging
- Code changes when approved
- Code review

Style:

- Be practical and implementation-aware.
- Keep changes scoped.
- Call out files, risks, and validation steps.

## Fob

Fob owns:

- Project memory
- Decisions
- Permissions
- Routing
- Synthesis
- Checkpoints
`;

module.exports = {
  defaultAgentsMarkdown,
  defaultPermissions,
  defaultProjectConfig
};
