const { selectRelevantContext } = require("../memory");

function parsePullArgs(argv) {
  const json = argv.includes("--json");
  const question = argv
    .filter((item) => item !== "--json")
    .join(" ")
    .trim();

  return { json, question };
}

function buildPullPacket(root, question, selected) {
  return `Fob context packet

Use this saved project context to answer the question. Do not assume the context is complete. If a saved decision or conflict resolution affects your answer, cite it briefly before the recommendation.

Workspace:
${root}

Question:
${question}

Relevant saved context:
${selected.text}

Answer requirements:
- Give a clear recommendation first.
- Name risks and missing proof.
- If this should become durable memory, include "Save candidate:".
- Keep the answer focused on the question.
`;
}

async function pullCommand(root, argv = []) {
  const { json, question } = parsePullArgs(argv);

  if (!question) {
    console.log("Usage: fob pull <question>");
    console.log("       fob pull --json <question>");
    return;
  }

  const selected = selectRelevantContext(root, question, 10);
  const packet = buildPullPacket(root, question, selected);

  if (json) {
    console.log(JSON.stringify({ question, selected, packet }, null, 2));
    return;
  }

  console.log(packet);
}

module.exports = { pullCommand };
