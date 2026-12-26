import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildVersionedDataset, runDatasetBatchAudit } from "../src/data-sources/versioned-dataset.js";

function parseArguments(argv) {
  const args = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const equals = token.indexOf("=");
    if (equals >= 0) args.set(token.slice(2, equals), token.slice(equals + 1));
    else if (argv[index + 1] && !argv[index + 1].startsWith("--")) args.set(token.slice(2), argv[++index]);
    else args.set(token.slice(2), true);
  }
  return args;
}

function required(args, name) {
  const value = args.get(name);
  if (typeof value !== "string" || !value.trim()) throw new TypeError("--" + name + " is required");
  return value;
}

function print(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}

function help() {
  process.stdout.write([
    "MEDFLOW — reproducible, local-first research datasets",
    "",
    "Build a content-addressed dataset manifest without copying original CSV.GZ files:",
    "  npm run medflow:dataset -- build --source=mimic_iv --version=3.1 --path=<LOCAL_SOURCE_ROOT> \\",
    "    --staging-manifest=<LOCAL_STAGING_MANIFEST> --tables=hosp.admissions,icu.icustays --seed=20261226",
    "",
    "Synthetic pipeline fixture (not clinical training evidence):",
    "  npm run medflow:dataset -- build --source=mimic_iv --version=3.1 --path=<SYNTHETIC_PROFILE_ROOT> \\",
    "    --synthetic-only --tables=hosp.admissions,icu.icustays",
    "",
    "Stream patient-grouped mini-batches from the immutable source files:",
    "  npm run medflow:dataset -- batch --manifest=<DATASET_DIR>/dataset-manifest.json \\",
    "    --path=<SAME_SOURCE_ROOT> --table=icu.icustays --split=train --batch-size=128",
    "",
    "The batch command reports counts and source integrity; it never prints patient rows.",
    "The library API exports iterateMiniBatches() for model/research consumers.",
    "No raw dataset files are duplicated, uploaded or written to the clinical Core."
  ].join("\n") + "\n");
}

export async function runVersionedDatasetCommand(argv) {
  const [command] = argv;
  const args = parseArguments(argv.slice(1));
  if (!command || command === "help" || args.has("help")) {
    help();
    return;
  }
  if (command === "build") {
    const selected = required(args, "tables").split(",").map(value => value.trim()).filter(Boolean);
    const split = {
      train: Number(args.get("train-ratio") ?? 0.8),
      validation: Number(args.get("validation-ratio") ?? 0.1),
      test: Number(args.get("test-ratio") ?? 0.1)
    };
    const result = await buildVersionedDataset({
      sourceId: required(args, "source"),
      sourceVersion: required(args, "version"),
      sourceRoot: required(args, "path"),
      tables: selected,
      datasetOutputRoot: resolve(args.get("output-dir") || ".local/medflow-datasets"),
      seed: Number(args.get("seed") ?? 20261226),
      split,
      stagingManifestPath: args.get("staging-manifest") || null,
      syntheticOnly: args.has("synthetic-only"),
      maxIdentityIndexEntries: Number(args.get("max-identity-index-entries") ?? 2_000_000)
    });
    print({
      status: result.status,
      datasetVersion: result.datasetVersion,
      datasetDirectory: result.datasetDirectory,
      sourceFilesCopied: false,
      clinicalCoreWritebackAllowed: false,
      quality: result.manifest.quality,
      tables: result.manifest.tables.map(item => ({
        table: item.key,
        rowCount: item.rowCount,
        splitCounts: item.splitCounts,
        quality: item.quality.gate
      })),
      governance: result.manifest.governance
    });
    return result;
  }
  if (command === "batch") {
    const result = await runDatasetBatchAudit({
      manifestPath: required(args, "manifest"),
      sourceRoot: required(args, "path"),
      table: required(args, "table"),
      split: args.get("split") || "train",
      batchSize: Number(args.get("batch-size") ?? 128),
      allowQualityFailures: args.has("allow-quality-failures")
    });
    print(result);
    if (!result.sourceSha256Verified) {
      throw new Error("DataLoader did not reach a verified end-of-file state");
    }
    return result;
  }
  throw new TypeError("Unknown data command. Use build, batch or help.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runVersionedDatasetCommand(process.argv.slice(2)).catch(error => {
    process.stderr.write(JSON.stringify({
      error: {
        code: error.code || "VERSIONED_DATASET_COMMAND_FAILED",
        message: error.message || String(error),
        details: error.details ?? null
      }
    }, null, 2) + "\n");
    process.exitCode = 1;
  });
}
