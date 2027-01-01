import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runStrategicSimulation } from "./engine.js";

const here = dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const result = new Map();
  for (const argument of argv) {
    const match = /^--([a-z-]+)=(.*)$/.exec(argument);
    if (!match) throw new Error("Invalid argument: " + argument);
    if (result.has(match[1])) throw new Error("Duplicate argument: --" + match[1]);
    result.set(match[1], match[2]);
  }
  return result;
}

function numberArgument(args, key, fallback) {
  if (!args.has(key)) return fallback;
  const value = Number(args.get(key));
  if (!Number.isFinite(value)) throw new Error("--" + key + " must be numeric");
  return value;
}

function csvValue(value) {
  if (value === null || value === undefined) return "";
  return String(value);
}

const args = parseArgs(process.argv.slice(2));
const seed = numberArgument(args, "seed", 20270101);
const replications = numberArgument(args, "replications", 30);
const configPath = resolve(args.get("config") ?? resolve(here, "fixtures/synthetic-hospital.json"));
const outputDir = resolve(args.get("out") ?? resolve(here, "output"));
const config = JSON.parse(await readFile(configPath, "utf8"));
if (args.has("years")) config.horizonYears = numberArgument(args, "years", config.horizonYears);
const scenarioIds = args.has("scenarios")
  ? args.get("scenarios").split(",").map(value => value.trim()).filter(Boolean)
  : undefined;

const result = runStrategicSimulation(config, {
  seed,
  replications,
  scenarioIds,
  sourceCommit: process.env.GITHUB_SHA ?? process.env.MEDFLOW_GIT_COMMIT ?? "not-provided"
});

const headers = [
  "scenario", "year",
  "supply_demand_units_p50", "supply_shortage_units_p95", "supply_fill_rate_p05",
  "critical_stockout_months_p95", "procurement_spend_mxn_p95",
  "hospital_worst_utilization_p95", "hospital_max_gap_units_p95",
  "workforce_available_fte_p50", "workforce_gap_fte_p95", "workforce_utilization_p95",
  "workforce_vacancy_rate_p95", "payroll_spend_mxn_p95", "payroll_budget_utilization_p95",
  "platform_annual_records_p50", "platform_cumulative_records_p50",
  "platform_storage_utilization_p95", "platform_write_utilization_p95",
  "platform_concurrent_utilization_p95", "risk_flags"
];
const rows = [headers.join(",")];
for (const scenario of result.scenarios) {
  for (const year of scenario.years) {
    rows.push([
      scenario.id,
      year.year,
      year.supply.demandUnits.p50,
      year.supply.shortageUnits.p95,
      year.supply.fillRate.p05,
      year.supply.criticalStockoutMonths.p95,
      year.supply.procurementSpendMxn.p95,
      Math.max(...year.hospitalCapacity.map(item => item.utilization.p95)),
      Math.max(...year.hospitalCapacity.map(item => item.gapUnits.p95)),
      year.workforce.availableFte.p50,
      year.workforce.gapFte.p95,
      year.workforce.utilization.p95,
      year.workforce.vacancyRate.p95,
      year.workforce.payrollSpendMxn.p95,
      year.workforce.payrollBudgetUtilization.p95,
      year.platform.annualRecords.p50,
      year.platform.cumulativeRecords.p50,
      year.platform.storageUtilization.p95,
      year.platform.writeUtilization.p95,
      year.platform.concurrentUtilization.p95,
      year.riskFlags.map(flag => flag.domain + ":" + flag.code + ":" + flag.status).join("|")
    ].map(csvValue).join(","));
  }
}

const manifest = {
  status: "synthetic_or_configured_scenario_only",
  dataClassification: result.metadata.dataClassification,
  modelName: result.metadata.modelName,
  modelVersion: result.metadata.modelVersion,
  configurationVersion: result.metadata.configurationVersion,
  configSha256: result.metadata.configSha256,
  seed,
  replications,
  sourceCommit: result.metadata.sourceCommit,
  nodeVersion: process.version,
  generatedAt: new Date().toISOString(),
  outputFiles: ["projection.json", "annual-metrics.csv", "reproduction-manifest.json"],
  institutionalValidation: "not_assessed"
};

await mkdir(outputDir, { recursive: true });
await Promise.all([
  writeFile(resolve(outputDir, "projection.json"), JSON.stringify(result, null, 2) + "\n"),
  writeFile(resolve(outputDir, "annual-metrics.csv"), rows.join("\n") + "\n"),
  writeFile(resolve(outputDir, "reproduction-manifest.json"), JSON.stringify(manifest, null, 2) + "\n")
]);

console.log(JSON.stringify({
  outputDir,
  dataClassification: result.metadata.dataClassification,
  modelVersion: result.metadata.modelVersion,
  scenarios: result.scenarios.map(scenario => ({
    id: scenario.id,
    firstBreach: scenario.firstBreach,
    riskYears: scenario.years.filter(year => year.riskFlags.length > 0).map(year => year.year)
  }))
}, null, 2));
