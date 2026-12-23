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
async function readRows(path) {
  if (!path) return [];
  return parseDelimitedText(await readFile(resolve(path), "utf8"));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.has("help")) {
    process.stdout.write("Uso: node scripts/health-system-import.js --clues=CLUES.csv --seseq=SESEQ.csv --iter=ITER.csv --assignments=areas.json --capacity=capacity.json --referrals=referrals.json --out=registry.json\n");
    return;
  }
  const cluesRows = await readRows(args.get("clues"));
  const seseqRows = await readRows(args.get("seseq"));
  const iterRows = await readRows(args.get("iter"));
  const assignments = args.get("assignments") ? JSON.parse(await readFile(resolve(args.get("assignments")), "utf8")) : [];
  const capacityObservations = args.get("capacity") ? JSON.parse(await readFile(resolve(args.get("capacity")), "utf8")) : [];
  const referralRelationships = args.get("referrals") ? JSON.parse(await readFile(resolve(args.get("referrals")), "utf8")) : [];
  const registry = buildHealthSystemRegistry({ cluesRows, seseqRows, iterRows, areaAssignments: assignments, capacityObservations, referralRelationships });
  const outputPath = resolve(args.get("out") || "data/health-system/queretaro-registry.imported.json");
  await writeFile(outputPath, JSON.stringify({
    generatedAt: new Date().toISOString(),
    inputs: { clues: args.get("clues") || null, seseq: args.get("seseq") || null, iter: args.get("iter") || null, assignments: args.get("assignments") || null, capacity: args.get("capacity") || null, referrals: args.get("referrals") || null },
    registry
  }, null, 2) + "\n", "utf8");
  process.stdout.write(JSON.stringify({
    output: outputPath,
    facilities: registry.establishments.length,
    cluesRecords: registry.reconciliation.cluesCount,
    seseqRecords: registry.reconciliation.seseqDirectoryCount,
    matched: registry.reconciliation.matchedCount,
    conflicts: registry.reconciliation.conflictCount,
    localities: registry.localities.length,
    assignments: registry.areaAssignments.length,
    capacityObservations: registry.infrastructureObservations.length,
    referrals: registry.referrals.length,
    completeness: registry.reconciliation.completeStateCatalogImported ? "IMPORT_PRESENT_REQUIRES_RECONCILIATION" : "PARTIAL_SEED_ONLY"
  }, null, 2) + "\n");
}

main().catch(error => {
  process.stderr.write((error.stack || error.message || String(error)) + "\n");
  process.exitCode = 1;
});
