import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { importQueretaroPublicHealthEvidence } from "./public-health-evidence.js";

function parseArgs(argv) {
  const args = new Map();
  for (const value of argv) {
    const match = /^--([a-z-]+)=(.*)$/.exec(value);
    if (!match) throw new Error("Invalid argument: " + value);
    if (args.has(match[1])) throw new Error("Duplicate argument: --" + match[1]);
    args.set(match[1], match[2]);
  }
  return args;
}

function printHelp() {
  process.stdout.write([
    "MEDFLOW public-health evidence importer",
    "",
    "CONAPO municipal cohort CSV:",
    "  node simulation/strategic/government/import-public-health-evidence.js --source=conapo_municipal_projections_2020_2040 --path=./CONAPO.csv --version=2024.05.09 --mapping=./conapo-mapping.json --out=./artifacts/conapo",
    "",
    "Official CLUES September 2026 XLSX:",
    "  node simulation/strategic/government/import-public-health-evidence.js --source=clues_official_catalog_2026_09 --path=./ESTABLECIMIENTO_SALUD_202609.xlsx --version=2026-10-27 --mapping=./clues-2026-09-mapping.json --out=./artifacts/clues-2026-09",
    "",
        "CLUES monthly November 2026 XLSX:",
    "  node simulation/strategic/government/import-public-health-evidence.js --source=clues_monthly_2026_11 --path=./ESTABLECIMIENTO_SALUD_202611.xlsx --version=2026-11 --mapping=./clues-monthly-mapping.json --out=./artifacts/clues-2026-11",
    "",
    "CLUES annual 2025 CSV:",
    "  node simulation/strategic/government/import-public-health-evidence.js --source=clues_annual_2025 --path=./CLUES_2025.csv --version=2025-annual-close-v2026.05.12 --mapping=./clues-mapping.json --out=./artifacts/clues-2025",
    "",
    "The mapping JSON must name exact source headers. Monthly XLSX requires headerRow and, for multi-sheet workbooks, exact sheetName. The importer filters state code 22 and writes municipal aggregates only.",
    "No source rows, facility IDs, facility names, addresses or contact fields are copied to the output.",
    "It does not connect to institutional APIs, write to the clinical Core or claim a real import until a local source file is supplied."
  ].join("\n") + "\n");
}

async function main(argv) {
  const args = parseArgs(argv);
  if (args.has("help")) {
    printHelp();
    return;
  }
  const sourceId = args.get("source");
  const inputPath = args.get("path");
  const sourceVersion = args.get("version");
  const mappingPath = args.get("mapping");
  const outputDir = args.get("out");
  if (!sourceId || !inputPath || !sourceVersion || !mappingPath || !outputDir) {
    throw new Error("--source, --path, --version, --mapping and --out are required");
  }
  const mapping = JSON.parse(await readFile(resolve(mappingPath), "utf8"));
  const result = await importQueretaroPublicHealthEvidence({
    sourceId,
    inputPath: resolve(inputPath),
    sourceVersion,
    mapping,
    outputDir: resolve(outputDir)
  });
  await mkdir(result.outputDir, { recursive: true });
  await writeFile(resolve(result.outputDir, result.outputName), result.outputCsv, { encoding: "utf8", flag: "wx" });
  await writeFile(resolve(result.outputDir, "public-health-evidence-manifest.json"),
    JSON.stringify(result.manifest, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
  process.stdout.write(JSON.stringify({
    status: "QUERETARO_PUBLIC_EVIDENCE_AGGREGATED",
    sourceId,
    sourceVersion,
    outputDirectory: result.outputDir,
    outputFile: result.outputName,
    outputRows: result.manifest.provenance.outputRowCount,
    municipalityCoverage: result.manifest.coverage.municipalityCount + "/18",
    inputSha256: result.manifest.provenance.inputSha256,
    institutionalImportAllowed: false,
    clinicalCoreWritebackAllowed: false,
    rawRowsRetained: false
  }, null, 2) + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {
    process.stderr.write(JSON.stringify({
      error: { code: error.code || "PUBLIC_HEALTH_EVIDENCE_IMPORT_FAILED", message: error.message || String(error) }
    }, null, 2) + "\n");
    process.exitCode = 1;
  });
}
