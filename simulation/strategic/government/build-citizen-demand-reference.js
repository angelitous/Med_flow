import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  buildCitizenDemandCalibrationPack,
  buildCrossStateCitizenDemandScenarioCsvRows,
  buildStateComparatorCsvRows
} from "./citizen-demand-reference.js";

function csvValue(value) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\n\r]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

function writeCsv(headers, rows) {
  return [headers, ...rows].map(row => row.map(csvValue).join(",")).join("\n") + "\n";
}

const args = new Map();
for (const argument of process.argv.slice(2)) {
  const match = /^--([a-z-]+)=(.*)$/.exec(argument);
  if (!match) throw new Error("Invalid argument: " + argument);
  if (args.has(match[1])) throw new Error("Duplicate argument: --" + match[1]);
  args.set(match[1], match[2]);
}
const outputDirectory = resolve(args.get("out") ?? resolve(process.cwd(), "artifacts/medflow-citizen-demand-reference"));
const pack = buildCitizenDemandCalibrationPack();
const comparatorRows = buildStateComparatorCsvRows(pack);
const comparatorHeaders = Object.keys(comparatorRows[0] ?? {});
const demandScenarioRows = buildCrossStateCitizenDemandScenarioCsvRows(pack);
const demandScenarioHeaders = Object.keys(demandScenarioRows[0] ?? {});
const priorityRows = pack.citizenPriorityReference.priorities.map(item => ({
  priority_id: item.id,
  label: item.label,
  priority_weight_pct: item.priorityWeightPct,
  service_domains: item.serviceDomains.join("|"),
  target_age_min: item.targetAgeMin ?? "",
  target_age_max: item.targetAgeMax ?? "",
  evidence_boundary: item.modelingUse
}));
const priorityHeaders = Object.keys(priorityRows[0] ?? {});
await mkdir(outputDirectory, { recursive: true });
await Promise.all([
  writeFile(resolve(outputDirectory, "citizen-demand-calibration-pack.json"), JSON.stringify(pack, null, 2) + "\n"),
  writeFile(resolve(outputDirectory, "state-comparators.csv"), writeCsv(comparatorHeaders, comparatorRows)),
  writeFile(resolve(outputDirectory, "citizen-priorities.csv"), writeCsv(priorityHeaders, priorityRows)),
  writeFile(resolve(outputDirectory, "cross-state-citizen-demand-scenarios.csv"), writeCsv(demandScenarioHeaders, demandScenarioRows))
]);
console.log(JSON.stringify({
  outputDirectory,
  classification: pack.metadata.classification,
  citizenPriorityWeightsPct: pack.citizenPriorityReference.priorities.map(item => item.priorityWeightPct),
  comparatorStates: pack.stateComparators.length,
  qualitativeDemandScenarios: demandScenarioRows.length,
  serviceDemandMultipliersAdded: false,
  institutionalCalibration: "not_performed"
}, null, 2));
