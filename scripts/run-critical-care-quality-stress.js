import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { runCriticalCareQualityStressCampaign } from "../src/data-sources/synthetic-critical-care/quality-stress.js";

function readInteger(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw new TypeError(name + " must be an integer");
  return value;
}

const patientScales = (process.env.MEDFLOW_QUALITY_PATIENT_SCALES ?? "32,100,250")
  .split(",")
  .map(value => Number(value.trim()));
const report = runCriticalCareQualityStressCampaign({
  seed: readInteger("MEDFLOW_QUALITY_SEED", 20261226),
  patients: readInteger("MEDFLOW_QUALITY_PATIENTS", 96),
  hospitalCount: readInteger("MEDFLOW_QUALITY_HOSPITALS", 8),
  unitCount: readInteger("MEDFLOW_QUALITY_UNITS", 16),
  periodicIntervalMinutes: readInteger("MEDFLOW_QUALITY_INTERVAL_MINUTES", 5),
  patientScales
});
const output = JSON.stringify({ ...report, generatedAt: new Date().toISOString() }, null, 2) + "\n";
const outputPath = process.env.MEDFLOW_QUALITY_OUTPUT;
if (outputPath) {
  const destination = resolve(outputPath);
  await writeFile(destination, output, { flag: "wx" });
  process.stdout.write(JSON.stringify({ outputPath: destination, classification: report.classification, scenarios: report.scenarioSummary }, null, 2) + "\n");
} else {
  process.stdout.write(output);
}
