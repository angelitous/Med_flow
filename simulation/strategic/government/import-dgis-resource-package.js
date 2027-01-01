import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { importDgisResourcePackage } from "./dgis-resource-package.js";

function parseArgs(argv) {
  const args = new Map();
  for (const arg of argv) {
    const match = /^--([a-z-]+)=(.*)$/.exec(arg);
    if (!match || args.has(match[1])) throw new Error("Invalid or duplicate argument: " + arg);
    args.set(match[1], match[2]);
  }
  return args;
}

async function main(argv) {
  const args = parseArgs(argv);
  const sourceId = args.get("source");
  const inputPath = args.get("path");
  const sourceVersion = args.get("version");
  const mappingPath = args.get("mapping");
  const outputDir = args.get("out");
  if (!sourceId || !inputPath || !sourceVersion || !mappingPath || !outputDir) {
    throw new Error("--source, --path, --version, --mapping and --out are required");
  }
  const mapping = JSON.parse(await readFile(resolve(mappingPath), "utf8"));
  const result = await importDgisResourcePackage({
    sourceId,
    inputPath: resolve(inputPath),
    sourceVersion,
    mapping
  });
  await mkdir(resolve(outputDir), { recursive: true });
  const csvPath = resolve(outputDir, result.outputName);
  const manifestPath = resolve(outputDir, "dgis-resource-evidence-manifest.json");
  await writeFile(csvPath, result.outputCsv, { encoding: "utf8", flag: "wx" });
  await writeFile(manifestPath, JSON.stringify(result.manifest, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
  process.stdout.write(JSON.stringify({
    status: "DGIS_RESOURCE_AGGREGATES_WRITTEN",
    sourceId,
    sourceVersion,
    outputFile: csvPath,
    manifestFile: manifestPath,
    outputRows: result.manifest.provenance.outputRowCount,
    includedQuerétaroRows: result.manifest.provenance.includedQuerétaroRowCount,
    excludedOtherEntityRows: result.manifest.provenance.excludedOtherEntityRowCount,
    institutionalUniverse: result.manifest.source.institutionalUniverse,
    institutionalImportAllowed: false,
    clinicalCoreWritebackAllowed: false,
    rawRowsRetained: false
  }, null, 2) + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {
    process.stderr.write(JSON.stringify({
      error: { code: error.code || "DGIS_RESOURCE_IMPORT_FAILED", message: error.message || String(error) }
    }, null, 2) + "\n");
    process.exitCode = 1;
  });
}
