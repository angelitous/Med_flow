import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildQueretaroGovernmentConfig } from "./queretaro-config.js";
import {
  buildCitizenDemandStressCases,
  buildCitizenDemandStressCsvRows,
  buildCitizenDemandMunicipalCapacityCsvRows,
  runCitizenDemandStressStudy
} from "./citizen-demand-stress.js";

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

function writeCsv(headers, rows) {
  const matrix = rows.map(row => Array.isArray(row) ? row : headers.map(header => row[header]));
  return [headers, ...matrix].map(row => row.map(csvValue).join(",")).join("\n") + "\n";
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

const args = parseArgs(process.argv.slice(2));
const baseYear = numberArgument(args, "base-year", 2025);
const years = numberArgument(args, "years", 5);
const replications = numberArgument(args, "replications", 20);
const seed = numberArgument(args, "seed", 20270102);
const outputDirectory = resolve(args.get("out") ?? resolve(process.cwd(), "artifacts/medflow-citizen-demand-stress"));
const profileIds = args.has("profiles")
  ? args.get("profiles").split(",").map(value => value.trim()).filter(Boolean)
  : null;
const template = JSON.parse(await readFile(templatePath, "utf8"));
const config = buildQueretaroGovernmentConfig(template, { baseYear, horizonYears: years });
const study = runCitizenDemandStressStudy(config, {
  seed,
  replications,
  profileIds,
  sourceCommit: process.env.GITHUB_SHA ?? process.env.MEDFLOW_GIT_COMMIT ?? "not-provided"
});
const rows = buildCitizenDemandStressCsvRows(study);
const csvHeaders = Object.keys(rows[0] ?? {});
const municipalCapacityRows = buildCitizenDemandMunicipalCapacityCsvRows(study);
const municipalCapacityHeaders = Object.keys(municipalCapacityRows[0] ?? {});
const evidenceCases = buildCitizenDemandStressCases({ profileIds });
const caseCatalog = {
  metadata: study.metadata,
  cases: evidenceCases
};
const summary = study.cases.map(item => {
  const finalYear = item.annualMetrics.at(-1);
  return {
    case_id: item.caseId,
    profile_id: item.profileId,
    source_scenario_id: item.sourceScenarioId ?? "",
    intensity: item.intensity,
    final_year: finalYear.year,
    maximum_capacity_utilization_p95: finalYear.maximumCapacityUtilizationP95,
    total_capacity_gap_units_p95: finalYear.totalCapacityGapUnitsP95,
    supply_shortage_units_p95: finalYear.supplyShortageUnitsP95,
    critical_stockout_months_p95: finalYear.criticalStockoutMonthsP95,
    workforce_gap_fte_p95: finalYear.workforceGapFteP95,
    equipment_availability_p05: finalYear.equipmentAvailabilityP05,
    first_breach: JSON.stringify(item.firstBreach),
    delta_supply_shortage_units_p95: finalYear.deltaSupplyShortageUnitsP95,
    delta_supply_shortage_pct_vs_reference: finalYear.deltaSupplyShortagePctVsReference,
    delta_fill_rate_pp_vs_reference: finalYear.deltaSupplyFillRatePpVsReference,
    delta_max_capacity_utilization_pp_vs_reference: finalYear.deltaMaximumCapacityUtilizationPpVsReference,
    delta_capacity_gap_units_p95: finalYear.deltaCapacityGapUnitsP95,
    delta_equipment_availability_pp_vs_reference: finalYear.deltaEquipmentAvailabilityPpVsReference,
    delta_workforce_gap_fte_p95: finalYear.deltaWorkforceGapFteP95,
    affected_municipalities: item.affectedMunicipalityCodes.join("|")
  };
});
const manifest = {
  ...study.metadata,
  baseConfigSha256: sha256(JSON.stringify(config)),
  caseCatalogSha256: sha256(JSON.stringify(caseCatalog)),
  outputsSha256: {
    "annual-stress-results.csv": sha256(writeCsv(csvHeaders, rows)),
    "municipal-capacity-stress.csv": sha256(writeCsv(municipalCapacityHeaders, municipalCapacityRows)),
    "stress-summary.csv": sha256(writeCsv(Object.keys(summary[0] ?? {}), summary))
  },
  generatedAt: new Date().toISOString(),
  nodeVersion: process.version
};
await mkdir(outputDirectory, { recursive: true });
await Promise.all([
  writeFile(resolve(outputDirectory, "citizen-demand-stress-study.json"), JSON.stringify(study, null, 2) + "\n"),
  writeFile(resolve(outputDirectory, "stress-case-catalog.json"), JSON.stringify(caseCatalog, null, 2) + "\n"),
  writeFile(resolve(outputDirectory, "annual-stress-results.csv"), writeCsv(csvHeaders, rows)),
  writeFile(resolve(outputDirectory, "municipal-capacity-stress.csv"), writeCsv(municipalCapacityHeaders, municipalCapacityRows)),
  writeFile(resolve(outputDirectory, "stress-summary.csv"), writeCsv(Object.keys(summary[0] ?? {}), summary)),
  writeFile(resolve(outputDirectory, "reproduction-manifest.json"), JSON.stringify(manifest, null, 2) + "\n")
]);
console.log(JSON.stringify({
  outputDirectory,
  classification: study.metadata.classification,
  cases: study.cases.length,
  profileCount: new Set(study.cases.map(item => item.profileId)).size - 1,
  municipalCapacityRows: municipalCapacityRows.length,
  years,
  replications,
  seed,
  calibrationStatus: study.metadata.calibrationStatus
}, null, 2));
