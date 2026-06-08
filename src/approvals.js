const { readJson, writeJson } = require("./fs-utils");
const { bridgePaths } = require("./paths");
const { ensureBridgeFiles } = require("./project");

function loadApprovals(root) {
  const paths = ensureBridgeFiles(root);
  const approvals = readJson(paths.approvals, []);
  return Array.isArray(approvals) ? approvals : [];
}

function saveApprovals(root, approvals) {
  const paths = bridgePaths(root);
  writeJson(paths.approvals, approvals);
}

function findApproval(approvals, id) {
  return approvals.find((item) => item.id === id);
}

function createApproval(root, input) {
  const approvals = loadApprovals(root);
  const files = Array.isArray(input.files)
    ? input.files.map((file) => String(file).trim()).filter(Boolean)
    : String(input.files || "").split(/\n|,/).map((file) => file.trim()).filter(Boolean);
  const approval = {
    id: `approval-${Date.now()}`,
    status: "pending",
    intent: String(input.intent || "").trim(),
    files,
    risk: String(input.risk || "medium").trim(),
    note: String(input.note || "").trim(),
    patch: "",
    patchStatus: "none",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  if (!approval.intent) throw new Error("Approval intent is required.");
  approvals.unshift(approval);
  saveApprovals(root, approvals);
  return approval;
}

function updateApproval(root, id, status) {
  const allowed = new Set(["approved", "rejected", "pending"]);
  if (!allowed.has(status)) throw new Error("Status must be approved, rejected, or pending.");
  const approvals = loadApprovals(root);
  const approval = findApproval(approvals, id);
  if (!approval) throw new Error("Approval request not found.");
  approval.status = status;
  approval.updatedAt = new Date().toISOString();
  saveApprovals(root, approvals);
  return approval;
}

function attachPatch(root, id, patch) {
  const text = String(patch || "").trimEnd();
  if (!text.trim()) throw new Error("Patch text is required.");
  const approvals = loadApprovals(root);
  const approval = findApproval(approvals, id);
  if (!approval) throw new Error("Approval request not found.");
  approval.patch = text;
  approval.patchStatus = "proposed";
  approval.patchAttachedAt = new Date().toISOString();
  approval.updatedAt = approval.patchAttachedAt;
  saveApprovals(root, approvals);
  return approval;
}

function updatePatchStatus(root, id, status) {
  const allowed = new Set(["none", "proposed", "applied", "rejected"]);
  if (!allowed.has(status)) throw new Error("Patch status must be none, proposed, applied, or rejected.");
  const approvals = loadApprovals(root);
  const approval = findApproval(approvals, id);
  if (!approval) throw new Error("Approval request not found.");
  approval.patchStatus = status;
  approval.updatedAt = new Date().toISOString();
  saveApprovals(root, approvals);
  return approval;
}

function getApproval(root, id) {
  const approval = findApproval(loadApprovals(root), id);
  if (!approval) throw new Error("Approval request not found.");
  return approval;
}

module.exports = {
  attachPatch,
  createApproval,
  getApproval,
  loadApprovals,
  updateApproval,
  updatePatchStatus
};
