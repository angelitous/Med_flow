import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const baselinePath = "docs/research/hpsie/contract-compatibility-baseline.v1.json";
const errors = [];

function fail(message) {
  errors.push(message);
}

let baseline;
try {
  baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
} catch (error) {
  console.error(`Unable to read compatibility baseline: ${error.message}`);
  process.exit(1);
}

if (baseline.schema_version !== "1.0.0" || !Array.isArray(baseline.contracts)) {
  fail("Compatibility baseline must use schema_version 1.0.0 and contain contracts[]");
}

for (const contract of baseline.contracts ?? []) {
  if (contract.status !== "frozen") {
    fail(`${contract.path}: contract baseline status must remain frozen`);
    continue;
  }

  let actualBlobSha;
  try {
    actualBlobSha = execFileSync("git", ["hash-object", contract.path], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    }).trim();
  } catch (error) {
    fail(`${contract.path}: unable to hash contract: ${error.message}`);
    continue;
  }

  if (actualBlobSha !== contract.git_blob_sha) {
    fail(
      `${contract.path}: v1 contract changed (expected ${contract.git_blob_sha}, got ${actualBlobSha}). Do not update this baseline without a new ADR, compatibility analysis, migration/consumer plan and independent review.`
    );
    continue;
  }

  let schema;
  try {
    schema = JSON.parse(readFileSync(contract.path, "utf8"));
  } catch (error) {
    fail(`${contract.path}: schema is invalid JSON: ${error.message}`);
    continue;
  }

  if (schema.additionalProperties !== false) {
    fail(`${contract.path}: additionalProperties must remain false`);
  }
  if (schema.$schema !== "https://json-schema.org/draft/2020-12/schema") {
    fail(`${contract.path}: unexpected JSON Schema dialect`);
  }
  if (schema.title !== contract.contract_title) {
    fail(`${contract.path}: contract title changed unexpectedly`);
  }
}

const candidatePath = "contracts/v1/voice-extraction-candidate.schema.json";
try {
  const candidate = JSON.parse(readFileSync(candidatePath, "utf8"));
  if (candidate.properties?.review_state?.const !== "pending_human_review") {
    fail(`${candidatePath}: review_state must remain pending_human_review`);
  }
  if (candidate.properties?.human_approval_required?.const !== true) {
    fail(`${candidatePath}: human_approval_required must remain true`);
  }
} catch (error) {
  fail(`Unable to verify mandatory human-review invariants: ${error.message}`);
}

if (errors.length > 0) {
  for (const error of errors) console.error(`HPSIE CONTRACT COMPATIBILITY ERROR: ${error}`);
  process.exitCode = 1;
} else {
  console.log(`HPSIE CONTRACT COMPATIBILITY: PASS (${baseline.contracts.length} frozen voice v1 contracts)`);
}
