import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { validateStrategicConfig } from "./engine.js";
import { importInventoryHistory } from "./inventory-history-import.js";

process.umask(0o077);

function parseArgs(argv) {
  const args = new Map();
  for (const raw of argv) {
    const match = /^--([a-z-]+)=(.*)$/.exec(raw);
    if (!match) throw new Error("Invalid argument: " + raw);
    if (args.has(match[1])) throw new Error("Duplicate argument: --" + match[1]);
    args.set(match[1], match[2]);
  }
  return args;
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function stableStringify(value) {
  if (Array.isArray(value)) return "[" + value.map(stableStringify).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ":" + stableStringify(value[key])
    ).join(",") + "}";
  }
  return JSON.stringify(value);
}

function decodeUtf8(bytes, label) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new TypeError(label + " must be valid UTF-8");
  }
}

function parseJson(bytes, label) {
  try {
    return JSON.parse(decodeUtf8(bytes, label));
  } catch (error) {
    if (error instanceof TypeError && error.message.includes("valid UTF-8")) throw error;
    throw new TypeError(label + " must contain valid JSON");
  }
}

const args = parseArgs(process.argv.slice(2));
const required = ["config", "profile", "sku-map", "demand", "procurement", "out"];
for (const key of required) {
  if (!args.has(key)) {
    throw new Error(
      "Usage: node import-inventory-history.js --config=simulation-config.json " +
      "--profile=import-profile.json --sku-map=sku-map.csv --demand=monthly-demand.csv " +
      "--procurement=procurement-events.csv [--receipts=receipt-events.csv] --out=new-private-output-directory"
    );
  }
}

const inputPaths = {
  config: resolve(args.get("config")),
  profile: resolve(args.get("profile")),
  skuMap: resolve(args.get("sku-map")),
  demand: resolve(args.get("demand")),
  procurement: resolve(args.get("procurement"))
};
if (args.has("receipts")) inputPaths.receipts = resolve(args.get("receipts"));
const inputBytes = {};
for (const [key, path] of Object.entries(inputPaths)) {
  inputBytes[key] = await readFile(path);
  if (inputBytes[key].byteLength > 25 * 1024 * 1024) {
    throw new RangeError(key + " input exceeds 25 MiB");
  }
}
const config = parseJson(inputBytes.config, "config");
const profile = parseJson(inputBytes.profile, "profile");
validateStrategicConfig(config);

const { dataset, report } = importInventoryHistory({
  config,
  profile,
  skuMapCsv: decodeUtf8(inputBytes.skuMap, "sku-map.csv"),
  demandCsv: decodeUtf8(inputBytes.demand, "monthly-demand.csv"),
  procurementCsv: decodeUtf8(inputBytes.procurement, "procurement-events.csv"),
  ...(inputBytes.receipts === undefined
    ? {}
    : { receiptEventsCsv: decodeUtf8(inputBytes.receipts, "receipt-events.csv") })
});

const outputDir = resolve(args.get("out"));
const datasetText = JSON.stringify(dataset, null, 2) + "\n";
const reportText = JSON.stringify(report, null, 2) + "\n";
const manifest = {
  status: "local_inventory_history_import",
  importerVersion: report.importerVersion,
  datasetId: report.datasetId,
  dataClassification: report.dataClassification,
  periodStart: report.periodStart,
  periodEnd: report.periodEnd,
  inputs: Object.entries(inputBytes).map(([key, bytes]) => ({
    logicalName: key,
    sha256: sha256(bytes)
  })),
  outputs: {
    "calibration-dataset.json": sha256(datasetText),
    "import-report.json": sha256(reportText)
  },
  configSha256: sha256(stableStringify(config)),
  sourceCommit: process.env.GITHUB_SHA ?? process.env.MEDFLOW_GIT_COMMIT ?? "not-provided",
  nodeVersion: process.version,
  generatedAt: new Date().toISOString(),
  storageBoundary: "local_filesystem_only",
  inputFilesUploaded: false,
  outputFilesUploaded: false,
  sourceRowsCopiedToLogs: false
};

await mkdir(outputDir, { recursive: false, mode: 0o700 });
await Promise.all([
  writeFile(resolve(outputDir, "calibration-dataset.json"), datasetText, { mode: 0o600, flag: "wx" }),
  writeFile(resolve(outputDir, "import-report.json"), reportText, { mode: 0o600, flag: "wx" }),
  writeFile(resolve(outputDir, "import-manifest.json"), JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600, flag: "wx" })
]);

console.log(JSON.stringify({
  outputDir,
  datasetId: report.datasetId,
  dataClassification: report.dataClassification,
  status: report.status,
  configuredSkus: report.summary.configuredSkus,
  mappedConfiguredSkus: report.summary.mappedConfiguredSkus,
  demandObservationRows: report.summary.demandObservationRows,
  calibrationProcurementEvents: report.summary.calibrationProcurementEvents,
  excludedOpenOrders: report.summary.excludedOpenOrders,
  skusWithCompleteMonthlyCoverage: report.summary.skusWithCompleteMonthlyCoverage,
  ...(report.summary.receiptEventRows === undefined ? {} : {
    receiptEventRows: report.summary.receiptEventRows,
    reconciledProcurementOrders: report.summary.reconciledProcurementOrders
  })
}, null, 2));
