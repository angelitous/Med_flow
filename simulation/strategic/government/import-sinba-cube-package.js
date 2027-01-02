import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { importSinbaCubePackage } from "./sinba-cube-package.js";

function parseArgs(argv) {
  const args = new Map();
  for (const value of argv) {
    const match = /^--([a-z-]+)=(.*)$/.exec(value);
    if (!match || args.has(match[1])) throw new Error("Invalid or duplicate argument: " + value);
    args.set(match[1], match[2]);
  }
  return args;
}

function printHelp() {
  process.stdout.write([
    "MEDFLOW SINBA evidence-package intake (local, research-staging only)",
    "",
    "node simulation/strategic/government/import-sinba-cube-package.js --contract=./sinba-contract.json --path=./sinba-export.csv --dictionary=./variable-dictionary.xlsx --descriptor=./source-descriptor.pdf --institution-evidence=./institution-universe.pdf --clues-path=./ESTABLECIMIENTO_SALUD_202609.xlsx --clues-mapping=./clues-mapping.json --out=./artifacts/sinba-2025",
    "",
    "The contract pins exact source version, status, period, institution universe, file/dictionary/descriptor/evidence hashes, geography, exact columns and measure semantics.",
    "The separate CLUES mapping requires exact visible worksheet/header names and exact aliases for institution labels and the first five CLUES characters.",
    "Only municipality-level aggregates are emitted. Raw source rows, CLUES keys, facility names, addresses and contact fields are not retained.",
    "This command does not write to the MEDFLOW database, clinical Core or simulator calibration tables."
  ].join("\n") + "\n");
}

async function main(argv) {
  const args = parseArgs(argv);
  if (args.has("help")) {
    printHelp();
    return;
  }
  const required = [
    "contract", "path", "dictionary", "descriptor", "institution-evidence",
    "clues-path", "clues-mapping", "out"
  ];
  for (const key of required) if (!args.has(key)) throw new Error("--" + key + " is required");

  const [contract, cluesMapping] = await Promise.all([
    readFile(resolve(args.get("contract")), "utf8").then(JSON.parse),
    readFile(resolve(args.get("clues-mapping")), "utf8").then(JSON.parse)
  ]);
  const result = await importSinbaCubePackage({
    contract,
    sourcePath: resolve(args.get("path")),
    dictionaryPath: resolve(args.get("dictionary")),
    descriptorPath: resolve(args.get("descriptor")),
    institutionalUniverseEvidencePath: resolve(args.get("institution-evidence")),
    cluesPath: resolve(args.get("clues-path")),
    cluesMapping
  });
  const outputDir = resolve(args.get("out"));
  await mkdir(outputDir, { recursive: true });
  await writeFile(resolve(outputDir, result.outputName), result.outputCsv, { encoding: "utf8", flag: "wx" });
  await writeFile(resolve(outputDir, "sinba-cube-ingestion-manifest.json"),
    JSON.stringify(result.manifest, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
  await writeFile(resolve(outputDir, "sinba-cube-quality-report.json"),
    JSON.stringify(result.qualityReport, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
  process.stdout.write(JSON.stringify({
    status: result.manifest.status,
    qualityStatus: result.manifest.quality.status,
    sourceId: result.manifest.source.id,
    sourceVersion: result.manifest.source.sourceVersion,
    outputDirectory: outputDir,
    outputFile: result.outputName,
    outputRows: result.manifest.outputs[0].rowCount,
    municipalityCoverage: result.manifest.coverage.municipalityCountObserved + "/18",
    observedMonths: result.manifest.coverage.observedMonths,
    missingExpectedMonths: result.manifest.coverage.missingExpectedMonths,
    institutionCoverageComplete: result.manifest.coverage.institutionalCoverageComplete,
    calibrationEligible: false,
    databaseImportPerformed: false,
    clinicalCoreWritebackAllowed: false,
    rawCluesIdentifiersRetained: false
  }, null, 2) + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {
    process.stderr.write(JSON.stringify({
      error: { code: error.code || "SINBA_CUBE_IMPORT_FAILED", message: error.message || String(error) }
    }, null, 2) + "\n");
    process.exitCode = 1;
  });
}
