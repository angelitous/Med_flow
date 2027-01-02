import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { inspectDgisResourcePackage } from "./dgis-resource-package.js";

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
  const outputDir = args.get("out");
  if (!sourceId || !inputPath || !sourceVersion || !outputDir) {
    throw new Error("--source, --path, --version and --out are required");
  }
  const result = await inspectDgisResourcePackage({
    sourceId,
    inputPath: resolve(inputPath),
    sourceVersion
  });
  await mkdir(resolve(outputDir), { recursive: true });
  const outputPath = resolve(outputDir, "dgis-resource-package-inspection.json");
  await writeFile(outputPath, JSON.stringify(result, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
  process.stdout.write(JSON.stringify({
    status: result.status,
    sourceId,
    sourceVersion,
    archiveSha256: result.provenance.archiveSha256,
    fileCount: result.provenance.fileCount,
    workbookCount: result.provenance.workbookCount,
    csvCount: result.provenance.csvCount,
    outputPath
  }, null, 2) + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {
    process.stderr.write(JSON.stringify({
      error: { code: error.code || "DGIS_RESOURCE_INSPECTION_FAILED", message: error.message || String(error) }
    }, null, 2) + "\n");
    process.exitCode = 1;
  });
}
