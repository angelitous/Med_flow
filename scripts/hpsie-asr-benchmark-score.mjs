import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  parseHpsiePredictionJsonl,
  scoreHpsieAsrBenchmark
} from "../src/research/hpsie-asr-benchmark.js";

function parseArgs(argv) {
  const args = new Map();
  const allowed = new Set(["help", "manifest", "predictions", "audio-root", "output"]);
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) throw new TypeError("Unexpected argument");
    const separator = token.indexOf("=");
    if (separator >= 0) {
      const key = token.slice(2, separator);
      if (!allowed.has(key) || args.has(key)) throw new TypeError("Unsupported or duplicate argument");
      args.set(key, token.slice(separator + 1));
    } else {
      const key = token.slice(2);
      if (!allowed.has(key) || args.has(key)) throw new TypeError("Unsupported or duplicate argument");
      const value = argv[index + 1];
      if (value && !value.startsWith("--")) {
        args.set(key, value);
        index += 1;
      } else {
        args.set(key, true);
      }
    }
  }
  return args;
}

function printSafe(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}

function isWithin(rootPath, childPath) {
  const relative = path.relative(rootPath, childPath);
  return relative === "" || (!relative.startsWith(".." + path.sep) && relative !== ".." && !path.isAbsolute(relative));
}

async function writeAtomically(targetPath, content) {
  const directory = path.dirname(targetPath);
  await mkdir(directory, { recursive: true });
  const temporaryPath = path.join(directory, "." + path.basename(targetPath) + "." + randomUUID() + ".tmp");
  try {
    await writeFile(temporaryPath, content, { encoding: "utf8", mode: 0o600, flag: "wx" });
    await rename(temporaryPath, targetPath);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.has("help")) {
    process.stdout.write(
      "MEDFLOW HPSIE offline ASR benchmark scorer\n\n" +
      "Usage:\n" +
      "  node scripts/hpsie-asr-benchmark-score.mjs \\\n" +
      "    --manifest=/absolute/path/benchmark.json \\\n" +
      "    --predictions=/absolute/path/predictions.jsonl \\\n" +
      "    --audio-root=/absolute/path/audio \\\n" +
      "    --output=/absolute/path/report.json\n\n" +
      "The scorer does not download data or models, does not execute inference, and does not call network APIs. " +
      "Model adapters must be run separately in an offline environment. The scorer verifies local audio byte hashes and evaluates only supplied prediction text.\n"
    );
    return;
  }

  const required = ["manifest", "predictions", "audio-root", "output"];
  const missing = required.filter(key => typeof args.get(key) !== "string" || args.get(key).trim() === "");
  if (missing.length > 0) {
    printSafe({
      status: "BLOCKED",
      issues: missing.map(key => ({
        code: "ARGUMENT_REQUIRED",
        path: key,
        message: "Required CLI argument is missing"
      }))
    });
    process.exitCode = 2;
    return;
  }

  const manifestPath = path.resolve(args.get("manifest"));
  const predictionsPath = path.resolve(args.get("predictions"));
  const audioRoot = path.resolve(args.get("audio-root"));
  const outputPath = path.resolve(args.get("output"));
  const [manifestStat, predictionsStat] = await Promise.all([lstat(manifestPath), lstat(predictionsPath)]);
  if (manifestStat.isSymbolicLink() || predictionsStat.isSymbolicLink() ||
      !manifestStat.isFile() || !predictionsStat.isFile()) {
    printSafe({ status: "BLOCKED", issues: [{ code: "INPUT_REGULAR_FILES_REQUIRED", path: "inputs", message: "Manifest and predictions must be regular non-symlink files" }] });
    process.exitCode = 2;
    return;
  }
  if (manifestStat.size > 10_485_760 || predictionsStat.size > 104_857_600) {
    printSafe({ status: "BLOCKED", issues: [{ code: "INPUT_SIZE_LIMIT", path: "inputs", message: "Manifest exceeds 10 MiB or predictions exceed 100 MiB" }] });
    process.exitCode = 2;
    return;
  }
  if (outputPath === manifestPath || outputPath === predictionsPath) {
    printSafe({ status: "BLOCKED", issues: [{ code: "OUTPUT_OVERWRITES_INPUT", path: "output", message: "Report output cannot overwrite manifest or predictions input" }] });
    process.exitCode = 2;
    return;
  }
  const manifestBytes = await readFile(manifestPath);
  const predictionsBytes = await readFile(predictionsPath);
  const manifest = JSON.parse(manifestBytes.toString("utf8"));
  const parsedPredictions = parseHpsiePredictionJsonl(predictionsBytes.toString("utf8"));

  if (parsedPredictions.issues.length > 0) {
    printSafe({ status: "BLOCKED", issues: parsedPredictions.issues });
    process.exitCode = 2;
    return;
  }

  if (isWithin(audioRoot, outputPath)) {
    printSafe({
      status: "BLOCKED",
      issues: [{
        code: "OUTPUT_INSIDE_AUDIO_ROOT",
        path: "output",
        message: "Report output must be outside the corpus audio directory"
      }]
    });
    process.exitCode = 2;
    return;
  }

  const result = await scoreHpsieAsrBenchmark({
    manifest,
    predictions: parsedPredictions.predictions,
    audioRoot,
    manifestBytes,
    predictionBytes: predictionsBytes
  });
  if (result.status !== "PASSED") {
    printSafe({ status: result.status, issues: result.issues });
    process.exitCode = 2;
    return;
  }

  const reportText = JSON.stringify(result.report, null, 2) + "\n";
  await writeAtomically(outputPath, reportText);
  const reportSha256 = createHash("sha256").update(reportText).digest("hex");
  printSafe({
    status: "PASSED",
    reportFileName: path.basename(outputPath),
    reportSha256,
    benchmarkId: result.report.benchmarkId,
    sampleCount: result.report.sampleCount,
    modelCount: result.report.modelCount,
    networkCallsByScorer: 0
  });
}

main().catch(error => {
  const code = error?.code === "ENOENT" ? "INPUT_NOT_FOUND"
    : error instanceof SyntaxError ? "JSON_INVALID"
      : "BENCHMARK_SCORER_FAILED";
  printSafe({
    status: "BLOCKED",
    issues: [{ code, message: "Benchmark scoring stopped; inspect input paths and manifest syntax without sharing transcript content" }]
  });
  process.exitCode = 2;
});
