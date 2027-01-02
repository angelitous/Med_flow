import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runStrategicBudgetAllocationOptimization } from "../budget-optimizer.js";
import { buildQueretaroGovernmentConfig } from "./queretaro-config.js";

const here = dirname(fileURLToPath(import.meta.url));
const templatePath = resolve(here, "../fixtures/synthetic-hospital.json");
const allowedArgs = new Set([
  "budget", "years", "step", "replications", "seed", "scenarios", "checkpoints", "out"
]);

function parseArgs(argv) {
  const args = new Map();
  for (const argument of argv) {
    const match = /^--([a-z-]+)=(.*)$/.exec(argument);
    if (!match) throw new Error("Invalid argument: " + argument);
    if (!allowedArgs.has(match[1])) throw new Error("Unknown argument: --" + match[1]);
    if (args.has(match[1])) throw new Error("Duplicate argument: --" + match[1]);
    args.set(match[1], match[2]);
  }
  return args;
}

function numberArgument(args, key, fallback) {
  if (!args.has(key)) return fallback;
  const value = Number(args.get(key));
  if (!Number.isFinite(value)) throw new Error("--" + key + " must be numeric");
  return value;
}

function csvValue(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function writeCsv(headers, rows) {
  return [headers, ...rows].map(row => row.map(csvValue).join(",")).join("\n") + "\n";
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

const args = parseArgs(process.argv.slice(2));
if (!args.has("budget")) throw new Error("--budget=<incremental annual MXN> is required");
const budget = numberArgument(args, "budget", 0);
const horizonYears = numberArgument(args, "years", 21);
const allocationStep = numberArgument(args, "step", 0.25);
const replications = numberArgument(args, "replications", 3);
const seed = numberArgument(args, "seed", 20270101);
const scenarioIds = args.has("scenarios")
  ? args.get("scenarios").split(",").map(value => value.trim()).filter(Boolean)
  : undefined;
const checkpointYearOffsets = args.has("checkpoints")
  ? args.get("checkpoints").split(",").map(value => Number(value.trim()))
  : null;
const outputDir = resolve(args.get("out") ?? resolve(process.cwd(), "artifacts/queretaro-budget-optimization"));
const template = JSON.parse(await readFile(templatePath, "utf8"));
const config = buildQueretaroGovernmentConfig(template, { horizonYears });
const result = runStrategicBudgetAllocationOptimization(config, {
  incrementalAnnualBudgetMxn: budget,
  allocationStep,
  seed,
  replications,
  ...(scenarioIds === undefined ? {} : { scenarioIds }),
  checkpointYearOffsets
});

const csvHeaders = [
  "rank", "candidate_id", "maintenance_services_increment_mxn",
  "capital_replacement_increment_mxn", "maintenance_spare_procurement_increment_mxn",
  "maintenance_share", "capital_share", "maintenance_spare_share",
  "worst_case_score", "mean_score"
];
const csvRows = result.ranking.map(candidate => [
  candidate.rank, candidate.id, candidate.maintenanceIncrementMxn,
  candidate.capitalReplacementIncrementMxn, candidate.maintenanceSpareProcurementIncrementMxn,
  candidate.maintenanceShare, candidate.capitalShare, candidate.spareProcurementShare,
  candidate.worstCaseScore, candidate.meanScore
]);
const filesToWrite = {
  "budget-optimization.json": JSON.stringify(result, null, 2) + "\n",
  "budget-allocation-ranking.csv": writeCsv(csvHeaders, csvRows)
};
const manifest = {
  status: "research_prototype_public_data_seeded_synthetic",
  model: "MEDFLOW Strategic Supply and Capacity Budget Allocation Optimizer",
  optimizerVersion: result.metadata.optimizerVersion,
  modelVersion: result.metadata.modelVersion,
  configurationVersion: config.metadata.configurationVersion,
  dataClassification: config.metadata.dataClassification,
  seed,
  replications,
  scenarioIds: result.metadata.scenarioIds,
  checkpointYearOffsets: result.metadata.checkpointYearOffsets,
  incrementalAnnualBudgetMxn: result.metadata.incrementalAnnualBudgetMxn,
  allocationStep,
  candidateCount: result.metadata.candidateCount,
  selectedCandidateId: result.selectedCandidate.id,
  startingConfigSha256: result.metadata.startingConfigSha256,
  evidenceBoundary: {
    institutionalValidation: "not_assessed",
    siteCalibration: "not_performed",
    allocationIsOfficialRecommendation: false,
    purchasesOrWorkOrdersExecuted: false,
    payrollModified: false
  },
  limitations: result.limitations,
  outputSha256: Object.fromEntries(
    Object.entries(filesToWrite).map(([name, content]) => [name, sha256(content)])
  ),
  generatedAt: new Date().toISOString(),
  nodeVersion: process.version
};
filesToWrite["reproduction-manifest.json"] = JSON.stringify(manifest, null, 2) + "\n";
await mkdir(outputDir, { recursive: true });
await Promise.all(Object.entries(filesToWrite).map(([name, content]) =>
  writeFile(resolve(outputDir, name), content)
));

console.log(JSON.stringify({
  outputDir,
  dataClassification: config.metadata.dataClassification,
  candidateCount: result.metadata.candidateCount,
  selectedCandidate: {
    id: result.selectedCandidate.id,
    maintenanceIncrementMxn: result.selectedCandidate.maintenanceIncrementMxn,
    capitalReplacementIncrementMxn: result.selectedCandidate.capitalReplacementIncrementMxn,
    maintenanceSpareProcurementIncrementMxn:
      result.selectedCandidate.maintenanceSpareProcurementIncrementMxn,
    worstCaseScore: result.selectedCandidate.worstCaseScore,
    meanScore: result.selectedCandidate.meanScore
  },
  evidenceBoundary: manifest.evidenceBoundary
}, null, 2));
