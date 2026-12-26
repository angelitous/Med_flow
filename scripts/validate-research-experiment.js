import { readFile } from "node:fs/promises";
import { validateResearchExperiment } from "../src/research/experiment-contract.js";

function parseArgs(argv) {
  const args = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) throw new TypeError("Unexpected argument: " + token);
    const separator = token.indexOf("=");
    if (separator >= 0) {
      args.set(token.slice(2, separator), token.slice(separator + 1));
    } else {
      const key = token.slice(2);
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

function print(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.has("help")) {
    process.stdout.write(
      "MEDFLOW research experiment preflight\n\n" +
      "Usage: npm run medflow:experiment -- --manifest=<dataset-manifest.json> --experiment=<experiment.json>\n\n" +
      "Validates dataset identity, source tables, pinned DDL hashes, temporal predictors, patient-level splits, missingness and evaluation plans. Does not read or print patient rows.\n"
    );
    return;
  }
  if (typeof args.get("manifest") !== "string" || typeof args.get("experiment") !== "string") {
    throw new TypeError("Both --manifest and --experiment paths are required");
  }
  const [manifestText, experimentText] = await Promise.all([
    readFile(args.get("manifest"), "utf8"),
    readFile(args.get("experiment"), "utf8")
  ]);
  const datasetManifest = JSON.parse(manifestText);
  const experiment = JSON.parse(experimentText);
  const result = validateResearchExperiment({ experiment, datasetManifest });
  print(result);
  if (!result.trainingAllowed) process.exitCode = 2;
}

main().catch(error => {
  process.stderr.write(JSON.stringify({
    status: "ERROR",
    code: error.code ?? "EXPERIMENT_PREFLIGHT_ERROR",
    message: error.message
  }) + "\n");
  process.exitCode = 1;
});
