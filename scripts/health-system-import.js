import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { buildHealthSystemRegistry, parseDelimitedText } from "../src/health-system/normalization.js";

function parseArgs(argv) {
  const result = new Map();
  for (const item of argv) {
    if (!item.startsWith("--")) continue;
    const parts = item.slice(2).split("=");
    result.set(parts.shift(), parts.join("=") || true);
  }
  return result;
}
async function readInput(path, key, manifest) {
  if (!path) return null;
  const content = await readFile(resolve(path));
  manifest[key] = {
    path: String(path),
    bytes: content.byteLength,
    sha256: createHash("sha256").update(content).digest("hex")
  };
  return content;
}
async function readRows(path, key, manifest) {
  const content = await readInput(path, key, manifest);
  return content ? parseDelimitedText(content.toString("utf8")) : [];
}
async function readJson(path, key, manifest) {
  const content = await readInput(path, key, manifest);
  return content ? JSON.parse(content.toString("utf8")) : [];
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.has("help")) {
    process.stdout.write("Uso: node scripts/health-system-import.js --clues=CLUES.csv --seseq=SESEQ.csv --iter=ITER.csv --assignments=areas.json --capacity=capacity.json --referrals=referrals.json --out=registry.json\n");
    return;
  }
  const inputManifest = {};
  const cluesRows = await readRows(args.get("clues"), "clues", inputManifest);
  const seseqRows = await readRows(args.get("seseq"), "seseq", inputManifest);
  const iterRows = await readRows(args.get("iter"), "iter", inputManifest);
  const assignments = await readJson(args.get("assignments"), "assignments", inputManifest);
  const capacityObservations = await readJson(args.get("capacity"), "capacity", inputManifest);
  const referralRelationships = await readJson(args.get("referrals"), "referrals", inputManifest);
  const registry = buildHealthSystemRegistry({ cluesRows, seseqRows, iterRows, areaAssignments: assignments, capacityObservations, referralRelationships });
  const outputPath = resolve(args.get("out") || "data/health-system/queretaro-registry.imported.json");
  await writeFile(outputPath, JSON.stringify({
    generatedAt: new Date().toISOString(),
    inputs: inputManifest,
    registry
  }, null, 2) + "\n", "utf8");
  process.stdout.write(JSON.stringify({
    output: outputPath,
    inputFiles: Object.keys(inputManifest),
    inputSha256: Object.fromEntries(Object.entries(inputManifest).map(([key, value]) => [key, value.sha256])),
    facilities: registry.establishments.length,
    cluesRecords: registry.reconciliation.cluesCount,
    seseqRecords: registry.reconciliation.seseqDirectoryCount,
    matched: registry.reconciliation.matchedCount,
    matchedSeedReferences: registry.reconciliation.matchedSeedReferenceCount,
    conflicts: registry.reconciliation.conflictCount,
    localities: registry.localities.length,
    assignments: registry.areaAssignments.length,
    capacityObservations: registry.infrastructureObservations.length,
    referrals: registry.referrals.length,
    completeness: registry.reconciliation.completenessStatus
  }, null, 2) + "\n");
}

main().catch(error => {
  process.stderr.write((error.stack || error.message || String(error)) + "\n");
  process.exitCode = 1;
});
