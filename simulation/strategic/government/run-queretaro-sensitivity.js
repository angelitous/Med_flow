import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runStrategicSensitivityAnalysis } from "../sensitivity.js";
import { buildQueretaroGovernmentConfig } from "./queretaro-config.js";

const here = dirname(fileURLToPath(import.meta.url));
const templatePath = resolve(here, "../fixtures/synthetic-hospital.json");

function parseArgs(argv) {
  const args = new Map();
  for (const argument of argv) {
    const match = /^--([a-z-]+)=(.*)$/.exec(argument);
    if (!match) throw new Error("Invalid argument: " + argument);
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

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

const args = parseArgs(process.argv.slice(2));
const seed = numberArgument(args, "seed", 20270101);
const replications = numberArgument(args, "replications", 10);
const horizonYears = numberArgument(args, "years", 21);
const outputDir = resolve(args.get("out") ?? resolve(process.cwd(), "artifacts/medflow-government-queretaro-sensitivity"));
const template = JSON.parse(await readFile(templatePath, "utf8"));
const config = buildQueretaroGovernmentConfig(template, { horizonYears });
const scenarioIds = args.has("scenarios")
  ? args.get("scenarios").split(",").map(value => value.trim()).filter(Boolean)
  : ["baseline", "combined_stress"];
const checkpointsYears = (args.has("checkpoints")
  ? args.get("checkpoints").split(",").map(value => Number(value.trim()))
  : [5, 10, 15, 20]).filter(value => value <= horizonYears);

if (checkpointsYears.length === 0) {
  throw new Error("At least one --checkpoints offset must fall within the configured --years horizon");
}

const generatedAt = new Date().toISOString();
const result = runStrategicSensitivityAnalysis(config, {
  seed,
  replications,
  scenarioIds,
  checkpointsYears,
  sourceCommit: process.env.GITHUB_SHA ?? process.env.MEDFLOW_GIT_COMMIT ?? "not-provided",
  generatedAt
});

const headers = [
  "scenario", "years_from_base", "year", "factor_id", "factor_label", "factor_unit",
  "factor_low_value", "factor_base_value", "factor_high_value",
  "metric_id", "metric_unit", "metric_low", "metric_base", "metric_high",
  "metric_low_delta", "metric_high_delta", "metric_absolute_range"
];
const rows = [headers.join(",")];
for (const scenario of result.scenarios) {
  for (const factor of scenario.factors) {
    for (const checkpoint of factor.checkpoints) {
      for (const [metricId, metric] of Object.entries(checkpoint.metrics)) {
        rows.push([
          scenario.id,
          checkpoint.yearsFromBase,
          checkpoint.year,
          factor.id,
          factor.label,
          factor.unit,
          factor.lowValue,
          factor.baseValue,
          factor.highValue,
          metricId,
          metric.unit,
          metric.low,
          metric.base,
          metric.high,
          metric.lowDelta,
          metric.highDelta,
          metric.absoluteRange
        ].map(csvValue).join(","));
      }
    }
  }
}
const csv = rows.join("\n") + "\n";
const json = JSON.stringify(result, null, 2) + "\n";
const outputFiles = {
  "sensitivity-analysis.json": sha256(json),
  "sensitivity-tornado.csv": sha256(csv)
};
const manifest = {
  schemaVersion: "medflow.strategic-sensitivity-manifest.v1",
  generatedAt,
  analysisVersion: result.metadata.analysisVersion,
  method: result.metadata.method,
  modelVersion: result.metadata.modelVersion,
  configurationVersion: result.metadata.configurationVersion,
  dataClassification: result.metadata.dataClassification,
  inputConfigSha256: result.metadata.configSha256,
  seed,
  replications,
  scenarioIds,
  checkpointsYears: result.metadata.checkpointsYears,
  factorCount: result.metadata.factorCount,
  metricCount: result.metadata.metricCount,
  sourceCommit: result.metadata.sourceCommit,
  nodeVersion: process.version,
  evidenceBoundary: {
    publicPopulationBaselineRetained: true,
    capacityDemandSupplierAndFiscalPerturbationsAreExploratory: true,
    perturbationsAreEmpiricalConfidenceIntervals: false,
    interactionEffectsMeasured: false,
    institutionalValidation: "not_assessed",
    institutionalWritebackAllowed: false,
    clinicalCoreWritebackAllowed: false
  },
  outputSha256: outputFiles
};

await mkdir(outputDir, { recursive: true });
await Promise.all([
  writeFile(resolve(outputDir, "sensitivity-analysis.json"), json),
  writeFile(resolve(outputDir, "sensitivity-tornado.csv"), csv),
  writeFile(resolve(outputDir, "reproduction-manifest.json"), JSON.stringify(manifest, null, 2) + "\n")
]);

console.log(JSON.stringify({
  outputDir,
  dataClassification: result.metadata.dataClassification,
  method: result.metadata.method,
  scenarioIds,
  checkpointsYears,
  factorCount: result.metadata.factorCount,
  metricCount: result.metadata.metricCount,
  outputs: Object.keys(outputFiles),
  institutionalValidation: "not_assessed"
}, null, 2));
