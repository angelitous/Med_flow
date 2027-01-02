import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { calibrateInventoryPolicy } from "./inventory-calibration.js";
import { validateStrategicConfig } from "./engine.js";

function parseArgs(argv) {
  const args = new Map();
  for (const raw of argv) {
    const match = /^--([a-z-]+)=(.*)$/.exec(raw);
    if (!match) throw new Error("Invalid argument: " + raw);
    if (args.has(match[1])) throw new Error("Duplicate argument: --" + match[1]);
    args.set(match[1], match[2]);
  }
  return args;
}

function stableStringify(value) {
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ":" + stableStringify(value[key])
    ).join(",") + "}";
  }
  return JSON.stringify(value);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function csvCell(value) {
  const raw = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(raw) ? '"' + raw.replaceAll('"', '""') + '"' : raw;
}

const args = parseArgs(process.argv.slice(2));
for (const key of ["config", "dataset", "policy", "out"]) {
  if (!args.has(key)) {
    throw new Error(
      "Usage: node calibrate-inventory.js --config=simulation-config.json " +
      "--dataset=historical-inventory.json --policy=calibration-policy.json --out=output-directory"
    );
  }
}

const configPath = resolve(args.get("config"));
const datasetPath = resolve(args.get("dataset"));
const policyPath = resolve(args.get("policy"));
const outputDir = resolve(args.get("out"));
const [configText, datasetText, policyText] = await Promise.all([
  readFile(configPath, "utf8"),
  readFile(datasetPath, "utf8"),
  readFile(policyPath, "utf8")
]);
const config = JSON.parse(configText);
const dataset = JSON.parse(datasetText);
const policy = JSON.parse(policyText);
validateStrategicConfig(config);
const input = { config, dataset, policy };
const report = calibrateInventoryPolicy(input);

const reportText = JSON.stringify(report, null, 2) + "\n";
const patchHeaders = [
  "item_code", "status", "eligible_for_human_review", "safety_stock_units",
  "reorder_point_units", "mean_monthly_demand_units", "mean_lead_time_months",
  "lead_time_std_dev_months", "supplier_full_delivery_reliability",
  "weighted_mean_unit_cost_mxn", "holdout_wape", "lead_time_fit_window_end",
  "training_completed_lead_time_events", "all_completed_lead_time_events",
  "supplier_reliability_observation_scope", "weighted_unit_cost_observation_scope",
  "empirical_diagnostic_status",
  "empirical_reorder_point_units", "parametric_rop_empirical_cycle_service_level",
  "empirical_diagnostic_warnings", "joint_diagnostic_status",
  "joint_monthly_regime_count", "joint_demand_lead_time_correlation",
  "joint_empirical_reorder_point_units", "joint_minus_independent_reorder_point_units",
  "parametric_rop_joint_empirical_cycle_service_level", "joint_diagnostic_warnings",
  "problems", "proposed_config_patch"
];
const patchRows = [patchHeaders.join(",")];
for (const item of report.items) {
  const recommendation = item.recommendation;
  const empirical = item.diagnostics?.empiricalProtectionDemand;
  const joint = item.diagnostics?.jointDemandLeadTime;
  patchRows.push([
    item.itemCode,
    item.status,
    item.eligibleForHumanReview,
    recommendation?.safetyStockUnits,
    recommendation?.reorderPointUnits,
    item.demand.meanMonthlyDemandUnits,
    item.procurement.meanLeadTimeMonths,
    item.procurement.standardDeviationLeadTimeMonths,
    item.procurement.fullDeliveryReliability,
    item.procurement.weightedMeanUnitCostMxn,
    item.demand.holdoutWape,
    item.procurement.leadTimeFitWindowEnd,
    item.procurement.leadTimeEventCount,
    item.procurement.allCompletedLeadTimeEventCount,
    item.procurement.supplierReliabilityObservationScope,
    item.procurement.weightedUnitCostObservationScope,
    empirical?.status,
    empirical?.empiricalReorderPointUnits,
    empirical?.parametricEmpiricalCycleServiceLevel,
    empirical?.warnings?.join("|"),
    joint?.status,
    joint?.matchedRegimeMonths,
    joint?.monthlyDemandLeadTimePearsonCorrelation,
    joint?.jointEmpiricalReorderPointUnits,
    joint?.jointMinusIndependentReorderPointUnits,
    joint?.parametricJointEmpiricalCycleServiceLevel,
    joint?.warnings?.join("|"),
    item.problems.join("|"),
    recommendation?.proposedConfigPatch
      ? JSON.stringify(recommendation.proposedConfigPatch)
      : ""
  ].map(csvCell).join(","));
}
const csvText = patchRows.join("\n") + "\n";
const inputDigest = sha256(stableStringify(input));
const reportDigest = sha256(stableStringify(report));
const manifest = {
  status: "calibration_proposals_only",
  calibrationVersion: report.metadata.calibrationVersion,
  datasetId: report.metadata.datasetId,
  dataClassification: report.metadata.dataClassification,
  sourceIds: report.metadata.sourceIds,
  periodStart: report.metadata.periodStart,
  periodEnd: report.metadata.periodEnd,
  inputSha256: inputDigest,
  reportSha256: reportDigest,
  sourceCommit: process.env.GITHUB_SHA ?? process.env.MEDFLOW_GIT_COMMIT ?? "not-provided",
  nodeVersion: process.version,
  generatedAt: new Date().toISOString(),
  outputFiles: [
    "inventory-calibration-report.json",
    "inventory-calibration-proposals.csv",
    "inventory-calibration-manifest.json"
  ],
  configMutation: "none",
  operationalActions: "none"
};

await mkdir(outputDir, { recursive: true });
await Promise.all([
  writeFile(resolve(outputDir, "inventory-calibration-report.json"), reportText),
  writeFile(resolve(outputDir, "inventory-calibration-proposals.csv"), csvText),
  writeFile(resolve(outputDir, "inventory-calibration-manifest.json"), JSON.stringify(manifest, null, 2) + "\n")
]);

console.log(JSON.stringify({
  outputDir,
  datasetId: report.metadata.datasetId,
  dataClassification: report.metadata.dataClassification,
  readyForHumanReview: report.summary.readyForHumanReview,
  blocked: report.summary.blocked,
  inputSha256: inputDigest,
  reportSha256: reportDigest
}, null, 2));
