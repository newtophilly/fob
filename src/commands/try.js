const { updateScan } = require("../project");
const { serveCommand } = require("./serve");

async function tryCommand(root, argv = []) {
  const { scan } = updateScan(root);

  console.log("Fob is ready to try in this project.");
  console.log("");
  console.log(`Project: ${scan.name}`);
  console.log(`Framework: ${scan.framework || "not detected"}`);
  console.log(`Language: ${scan.language || "not detected"}`);
  console.log("");
  console.log("Open the browser page, then test three things:");
  console.log("1. Ask: What should I focus on next in this project?");
  console.log("2. Save one decision.");
  console.log("3. Search for that decision.");
  console.log("");

  await serveCommand(root, argv);
}

module.exports = { tryCommand };
