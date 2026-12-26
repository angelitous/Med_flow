import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildDataSourceRegistry, getDataSourceDefinition } from "../src/data-sources/catalog.js";
import { buildStagingManifest, inventoryDataDirectory } from "../src/data-sources/manifest.js";
import { auditPackageFiles, buildProvenanceChain } from "../src/data-sources/acquisition-resilience.js";

function parseArgs(argv) {
  const result = new Map();
  for (const item of argv) {
    if (!item.startsWith("--")) continue;
    const separator = item.indexOf("=");
    if (separator === -1) result.set(item.slice(2), true);
    else result.set(item.slice(2, separator), item.slice(separator + 1));
  }
  return result;
}
const print = value => process.stdout.write(JSON.stringify(value, null, 2) + "\n");

function printHelp() {
  process.stdout.write([
    "MEDFLOW data-source connector preparation",
    "",
    "Commands:",
    "  node scripts/data-source-connect.js list",
    "  node scripts/data-source-connect.js check --source=SOURCE_ID",
    "  node scripts/data-source-connect.js stage --source=SOURCE_ID --path=LOCAL_DIRECTORY --version=PINNED_VERSION",
    "",
    "Restricted PhysioNet staging additionally requires:",
    "  --authorization-attestation=LOCAL_JSON",
    "",
    "Optional: --output=MANIFEST_PATH",
    "",
    "This command inventories files and writes a local SHA-256 manifest. It does not upload,",
    "copy, extract, parse, query or import row-level data into the clinical Core.",
    "See docs/runbooks/data-source-access-and-staging.md."
  ].join("\n") + "\n");
}

async function readAttestation(path) {
  if (!path) return null;
  return JSON.parse(await readFile(resolve(path), "utf8"));
}

async function stage(args) {
  const sourceId = args.get("source");
  const source = getDataSourceDefinition(sourceId);
  if (!source) throw new Error("Unknown source. Run the list command to see valid IDs.");
  const inputPath = args.get("path");
  const sourceVersion = args.get("version");
  if (typeof inputPath !== "string" || !inputPath.trim()) throw new Error("--path is required");
  if (typeof sourceVersion !== "string" || !sourceVersion.trim()) throw new Error("--version is required; pin the exact source release");
  const attestation = await readAttestation(args.get("authorization-attestation"));
  const inventory = await inventoryDataDirectory(inputPath, { maxBytes: source.maxPackageBytes });
  const integrity = await auditPackageFiles(inputPath, inventory.files);
  if (!integrity.valid) {
    const error = new Error("Package integrity audit failed; no staging manifest was published: " + integrity.errors.map(item => item.code).join(", "));
    error.code = "PACKAGE_INTEGRITY_REJECTED";
    throw error;
  }
  const manifest = buildStagingManifest({ sourceId, sourceVersion, inventory, authorizationAttestation: attestation });
  manifest.package.integrityAudit = {
    filesInspected: integrity.filesInspected,
    corruptFiles: 0,
    duplicateContentGroups: integrity.duplicateContentGroups.map(item => ({ sha256: item.sha256, count: item.fileIndices.length,
      classification: item.classification }))
  };
  // Persist one immutable provenance root per original file. Future parsers and
  // normalizers append output nodes whose parentNodeId points to this root.
  manifest.provenance.artifactLineage = manifest.package.files.map(file => ({
    fileIndex: file.fileIndex,
    sourceFileSha256: file.sha256,
    nodes: buildProvenanceChain({
      sourceId,
      sourceVersion,
      sourceFileSha256: file.sha256,
      sourceExecutedAt: manifest.provenance.extractedAt,
      transformations: []
    })
  }));
  const outputPath = resolve(args.get("output") || ".local/medflow-data-sources/" + sourceId + ".manifest.json");
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, JSON.stringify(manifest, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
  print({
    status: "STAGED_LOCAL_METADATA_ONLY",
    sourceId,
    manifestPath: outputPath,
    fileCount: manifest.package.fileCount,
    totalBytes: manifest.package.totalBytes,
    packageSha256: manifest.package.packageSha256,
    authorizationStatus: manifest.provenance.authorizationStatus,
    institutionalImportAllowed: false,
    clinicalCoreWritebackAllowed: false
  });
}

export async function runDataSourceCommand(argv) {
  const [command] = argv;
  const args = parseArgs(argv.slice(1));
  if (!command || command === "help" || args.has("help")) {
    printHelp();
    return;
  }
  if (command === "list") {
    print(buildDataSourceRegistry());
    return;
  }
  if (command === "check") {
    const sourceId = args.get("source");
    const source = getDataSourceDefinition(sourceId);
    if (!source) throw new Error("--source must identify a registered data source");
    print({
      sourceId,
      name: source.name,
      accessClass: source.accessClass,
      dataPlane: source.dataPlane,
      accessStatus: source.accessClass === "CREDENTIALLED_RESEARCH" ? "CREDENTIALS_AND_DUA_REQUIRED" : "PUBLIC_SOURCE_ACCESS",
      connectionStatus: "NOT_CONNECTED",
      nextStep: source.accessClass === "CREDENTIALLED_RESEARCH"
        ? "Complete provider credentialing, CITI training and DUA; then download locally and stage with an operator attestation."
        : "Download or generate the pinned release locally, then stage the package to create a SHA-256 manifest.",
      sourceUrl: source.sourceUrl,
      documentationUrl: source.documentationUrl
    });
    return;
  }
  if (command === "stage") {
    await stage(args);
    return;
  }
  throw new Error("Unknown command: " + command);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runDataSourceCommand(process.argv.slice(2)).catch(error => {
    process.stderr.write(JSON.stringify({
      error: { code: error.code || "DATA_SOURCE_COMMAND_FAILED", message: error.message || String(error) }
    }, null, 2) + "\n");
    process.exitCode = 1;
  });
}
