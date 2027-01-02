import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildStrategicLogisticsNetwork } from "../logistics-network.js";
import { buildQueretaroGovernmentConfig } from "./queretaro-config.js";
import { generateInegiRoadNetworkMatrix } from "../road-network-matrix.js";

const here = dirname(fileURLToPath(import.meta.url));
const templatePath = resolve(here, "../fixtures/synthetic-hospital.json");
const allowed = new Set(["out", "rnc-edition", "vehicle", "route-preferences"]);

function parseArgs(argv) {
  const args = new Map();
  for (const argument of argv) {
    const match = /^--([a-z-]+)=(.*)$/.exec(argument);
    if (!match) throw new Error("Invalid argument: " + argument);
    if (!allowed.has(match[1])) throw new Error("Unknown argument: --" + match[1]);
    if (args.has(match[1])) throw new Error("Duplicate argument: --" + match[1]);
    args.set(match[1], match[2]);
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const token = process.env.INEGI_SAKBE_TOKEN;
if (!token) {
  throw new Error(
    "INEGI_SAKBE_TOKEN is required. Register for the INEGI SAKBÉ v3.1 token; " +
    "never pass the token as a CLI argument or commit it to the repository."
  );
}
const expectedRncEdition = args.get("rnc-edition") ?? "2026";
if (!/^20\d{2}$/.test(expectedRncEdition)) throw new Error("--rnc-edition must be a four-digit year");
const vehicleType = Number(args.get("vehicle") ?? 5);
if (!Number.isInteger(vehicleType) || vehicleType < 0 || vehicleType > 12) {
  throw new RangeError("--vehicle must be an INEGI SAKBÉ vehicle code from 0 through 12");
}
const routePreferences = (args.get("route-preferences") ??
  "suggested,toll_preferred,toll_free").split(",").map(value => value.trim()).filter(Boolean);
const template = JSON.parse(await readFile(templatePath, "utf8"));
const config = buildQueretaroGovernmentConfig(template, { horizonYears: 1 });
const network = buildStrategicLogisticsNetwork(config);
const matrix = await generateInegiRoadNetworkMatrix({
  network,
  token,
  expectedRncEdition,
  vehicleType,
  routePreferences
});
const outputPath = resolve(args.get("out") ??
  resolve(process.cwd(), "artifacts/queretaro-road-network-matrix.json"));
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, JSON.stringify(matrix, null, 2) + "\n", { mode: 0o600 });

console.log(JSON.stringify({
  outputPath,
  provider: matrix.metadata.provider,
  roadNetworkEdition: matrix.metadata.roadNetworkEdition,
  source: matrix.metadata.source,
  retrievedAt: matrix.metadata.retrievedAt,
  vehicleType: matrix.metadata.vehicleType,
  nodeCount: matrix.nodes.length,
  routeCount: matrix.routes.length,
  routePreferences: matrix.metadata.routePreferences,
  matrixSha256: matrix.metadata.matrixSha256,
  dataClassification: matrix.metadata.dataClassification,
  facilityLocationsObserved: false,
  distributionFacilitiesInferred: false,
  operationalMovementsCreated: false
}, null, 2));
