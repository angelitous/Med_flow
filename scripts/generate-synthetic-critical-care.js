import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { auditSyntheticCriticalCarePackage, generateSyntheticCriticalCare } from "../src/data-sources/synthetic-critical-care/generator.js";

function parseArguments(argv) {
  const result = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const item = argv[index];
    if (!item.startsWith("--")) continue;
    const separator = item.indexOf("=");
    if (separator >= 0) {
      result.set(item.slice(2, separator), item.slice(separator + 1));
    } else if (argv[index + 1] && !argv[index + 1].startsWith("--")) {
      result.set(item.slice(2), argv[index + 1]);
      index += 1;
    } else {
      result.set(item.slice(2), true);
    }
  }
  return result;
}

function numberOption(args, key, fallback) {
  if (!args.has(key)) return fallback;
  const value = Number(args.get(key));
  if (!Number.isSafeInteger(value)) throw new TypeError("--" + key + " must be an integer");
  return value;
}

function printHelp() {
  process.stdout.write([
    "MEDFLOW — synthetic critical-care dataset generator",
    "",
    "Usage:",
    "  npm run medflow:data-synthetic-critical-care -- [options]",
    "",
    "Options:",
    "  --profile=both|mimic|eicu          Default: both",
    "  --patients=INTEGER                 Default: 500 unique synthetic persons",
    "  --seed=INTEGER                     Default: 20261225",
    "  --hospitals=INTEGER                eICU profile; default: 208",
    "  --units=INTEGER                    eICU profile; default: 335",
    "  --periodic-minutes=5|10|15|30|60   eICU vitalPeriodic interval; default: 5",
    "  --interface-profile=source-default|complete|sparse|offline  Default: source-default",
    "  --output=PATH                     Default: .local/medflow-data-sources/synthetic-critical-care",
    "  --audit-only                       Verify existing manifests, gzip, headers, row counts and SHA-256 without generating data",
    "",
    "Creates selected MIMIC-IV 3.1 and/or eICU-CRD 2.0 table subsets as CSV.GZ.",
    "All identifiers and rows are generated locally. No provider data, credentials or",
    "restricted records are requested, downloaded, uploaded or written to the clinical Core.",
    "The resulting files are synthetic software-test fixtures, not clinical evidence."
  ].join("\n") + "\n");
}

export async function runSyntheticCriticalCareCommand(argv) {
  const args = parseArguments(argv);
  if (args.has("help") || args.has("h")) {
    printHelp();
    return;
  }
  const outputDir = resolve(args.get("output") || ".local/medflow-data-sources/synthetic-critical-care");
  const interfaceProfile = args.get("interface-profile") || "source-default";
  const interfaceProfiles = {
    complete: { lab: 1, vitalPeriodic: 1, medication: 1, intakeOutput: 1 },
    sparse: { lab: 0.25, vitalPeriodic: 0.4, medication: 0.3, intakeOutput: 0.35 },
    offline: { lab: 0, vitalPeriodic: 0, medication: 0, intakeOutput: 0 }
  };
  if (!["source-default", ...Object.keys(interfaceProfiles)].includes(interfaceProfile)) {
    throw new TypeError("--interface-profile must be source-default, complete, sparse or offline");
  }
  if (args.has("audit-only")) {
    const audit = await auditSyntheticCriticalCarePackage(outputDir);
    process.stdout.write(JSON.stringify(audit, null, 2) + "\n");
    if (!audit.valid) process.exitCode = 1;
    return;
  }
  const summary = await generateSyntheticCriticalCare({
    profile: args.get("profile") || "both",
    patients: numberOption(args, "patients", 500),
    seed: numberOption(args, "seed", 20261225),
    hospitalCount: numberOption(args, "hospitals", 208),
    unitCount: numberOption(args, "units", 335),
    periodicIntervalMinutes: numberOption(args, "periodic-minutes", 5),
    interfaceCoverage: interfaceProfile === "source-default" ? undefined : interfaceProfiles[interfaceProfile],
    outputDir
  });
  process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runSyntheticCriticalCareCommand(process.argv.slice(2)).catch(error => {
    process.stderr.write(JSON.stringify({
      error: { code: error.code || "SYNTHETIC_CRITICAL_CARE_GENERATION_FAILED", message: error.message || String(error) }
    }, null, 2) + "\n");
    process.exitCode = 1;
  });
}
