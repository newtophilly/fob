const { updateScan } = require("../project");

async function scanCommand(root) {
  const { scan } = updateScan(root);
  console.log(`Fob scan complete.`);
  console.log(`Project: ${scan.name}`);
  console.log(`Git: ${scan.git ? "yes" : "no"}`);
  console.log(`Framework: ${scan.framework || "not detected"}`);
  console.log(`Language: ${scan.language || "not detected"}`);
  console.log(`Confidence: ${scan.confidence}`);
  console.log(`Saved local scan and structure files.`);
}

module.exports = { scanCommand };
