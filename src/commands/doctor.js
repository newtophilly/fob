const { printDiagnostics } = require("../diagnostics");

async function doctorCommand(root) {
  printDiagnostics(root);
}

module.exports = { doctorCommand };

