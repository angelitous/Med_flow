import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const ledgerPath = "docs/research/hpsie/evidence-claims.v1.json";
const errors = [];
const notices = [];

function fail(message) {
  errors.push(message);
}

function requireFile(relativePath, label) {
  if (typeof relativePath !== "string" || relativePath.length === 0) {
    fail(`${label}: expected a non-empty repository path`);
    return false;
  }

  const absolutePath = path.resolve(root, relativePath);
  if (!absolutePath.startsWith(root + path.sep) || !existsSync(absolutePath)) {
    fail(`${label}: repository path does not exist or escapes the repository: ${relativePath}`);
    return false;
  }

  return true;
}

function readText(relativePath, label) {
  if (!requireFile(relativePath, label)) return "";
  return readFileSync(path.resolve(root, relativePath), "utf8");
}

function requireArray(value, label) {
  if (!Array.isArray(value)) {
    fail(`${label}: expected an array`);
    return [];
  }
  return value;
}

const ledgerText = readText(ledgerPath, "Evidence ledger");
let ledger;

try {
  ledger = JSON.parse(ledgerText);
} catch (error) {
  fail(`Evidence ledger is not valid JSON: ${error.message}`);
}

if (ledger) {
  if (ledger.schema_version !== "1.0.0") {
    fail("Evidence ledger schema_version must be 1.0.0");
  }

  const requiredDocuments = [
    ["review", ledger.review],
    ["ADR", ledger.adr],
    ["requirements", ledger.requirements],
    ["architecture", ledger.architecture]
  ];

  for (const [label, relativePath] of requiredDocuments) {
    requireFile(relativePath, `Ledger ${label}`);
  }

  const adrPaths = {
    "ADR-014": "docs/adr/ADR-014-governed-agentic-and-institution-controlled-ai.md",
    "ADR-015": "docs/adr/ADR-015-capture-media-object-custody-boundary.md",
    "ADR-020": "docs/adr/ADR-020-supervised-voice-first-clinical-capture.md",
    "ADR-021": "docs/adr/ADR-021-clinical-evolution-and-contextual-intelligence.md",
    "ADR-024": "docs/adr/ADR-024-hpsie-voice-intelligence-engineering-governance.md"
  };

  const requirementsText = readText(ledger.requirements, "Requirements document");
  const claims = requireArray(ledger.claims, "ledger.claims");
  const catalog = ledger.evidence_catalog;

  if (!catalog || typeof catalog !== "object" || Array.isArray(catalog)) {
    fail("ledger.evidence_catalog must be an object");
  }

  const seenIds = new Set();
  const allowedMaturity = new Set([
    "research",
    "specified",
    "implemented",
    "experimentally_validated",
    "institutionally_approved"
  ]);

  let researchCount = 0;
  let specifiedCount = 0;
  let implementedCount = 0;
  let experimentallyValidatedCount = 0;
  let institutionallyApprovedCount = 0;

  for (const [index, claim] of claims.entries()) {
    const label = `claim[${index}]`;

    if (!claim || typeof claim !== "object" || Array.isArray(claim)) {
      fail(`${label}: expected an object`);
      continue;
    }

    if (typeof claim.id !== "string" || !/^HPSIE-CLM-[0-9]{3}$/.test(claim.id)) {
      fail(`${label}: invalid claim id`);
    } else if (seenIds.has(claim.id)) {
      fail(`duplicate claim id: ${claim.id}`);
    } else {
      seenIds.add(claim.id);
    }

    if (typeof claim.statement !== "string" || claim.statement.trim().length < 20) {
      fail(`${claim.id ?? label}: statement is missing or too short`);
    }

    if (!allowedMaturity.has(claim.maturity)) {
      fail(`${claim.id ?? label}: unsupported maturity ${claim.maturity}`);
    }

    const evidenceRefs = requireArray(claim.evidence, `${claim.id}.evidence`);
    const adrRefs = requireArray(claim.adr, `${claim.id}.adr`);
    const requirementRefs = requireArray(claim.requirements, `${claim.id}.requirements`);
    const contractRefs = requireArray(claim.contracts, `${claim.id}.contracts`);
    const implementationRefs = requireArray(claim.implementation, `${claim.id}.implementation`);
    const testRefs = requireArray(claim.tests, `${claim.id}.tests`);
    const experimentRefs = requireArray(claim.experiments, `${claim.id}.experiments`);
    const validationRefs = requireArray(claim.validation_reports, `${claim.id}.validation_reports`);

    if (evidenceRefs.length === 0) fail(`${claim.id}: at least one evidence reference is required`);
    if (adrRefs.length === 0) fail(`${claim.id}: at least one ADR reference is required`);
    if (requirementRefs.length === 0) fail(`${claim.id}: at least one requirement reference is required`);

    for (const evidenceId of evidenceRefs) {
      if (typeof evidenceId !== "string" || !Object.hasOwn(catalog ?? {}, evidenceId)) {
        fail(`${claim.id}: unknown evidence catalog entry ${String(evidenceId)}`);
      }
    }

    for (const adrId of adrRefs) {
      if (!Object.hasOwn(adrPaths, adrId)) {
        fail(`${claim.id}: ADR reference is not mapped to a governed MEDFLOW ADR: ${adrId}`);
      } else {
        requireFile(adrPaths[adrId], `${claim.id} ADR ${adrId}`);
      }
    }

    for (const requirementId of requirementRefs) {
      if (typeof requirementId !== "string" || !requirementsText.includes(requirementId)) {
        fail(`${claim.id}: requirement not found in requirements baseline: ${String(requirementId)}`);
      }
    }

    for (const relativePath of contractRefs) {
      requireFile(relativePath, `${claim.id} contract`);
    }

    for (const [kind, references] of [
      ["implementation", implementationRefs],
      ["test", testRefs],
      ["experiment", experimentRefs],
      ["validation report", validationRefs]
    ]) {
      for (const relativePath of references) {
        requireFile(relativePath, `${claim.id} ${kind}`);
      }
    }

    switch (claim.maturity) {
      case "research":
        researchCount += 1;
        break;
      case "specified":
        specifiedCount += 1;
        break;
      case "implemented":
        implementedCount += 1;
        if (implementationRefs.length === 0 || testRefs.length === 0) {
          fail(`${claim.id}: implemented maturity requires implementation and test references`);
        }
        break;
      case "experimentally_validated":
        experimentallyValidatedCount += 1;
        if (
          implementationRefs.length === 0 ||
          testRefs.length === 0 ||
          experimentRefs.length === 0 ||
          validationRefs.length === 0
        ) {
          fail(`${claim.id}: experimentally_validated maturity requires implementation, tests, experiment and validation report references`);
        }
        break;
      case "institutionally_approved":
        institutionallyApprovedCount += 1;
        if (
          implementationRefs.length === 0 ||
          testRefs.length === 0 ||
          experimentRefs.length === 0 ||
          validationRefs.length === 0
        ) {
          fail(`${claim.id}: institutionally_approved maturity requires the full implementation-to-validation chain`);
        }
        break;
    }
  }

  if (claims.length === 0) fail("Evidence ledger must contain at least one claim");

  const unvalidated = claims.filter((claim) =>
    ["research", "specified", "implemented"].includes(claim.maturity)
  ).length;

  notices.push(`Claims: ${claims.length} total; ${researchCount} research; ${specifiedCount} specified; ${implementedCount} implemented; ${experimentallyValidatedCount} experimentally validated; ${institutionallyApprovedCount} institutionally approved.`);

  if (unvalidated > 0) {
    notices.push(`${unvalidated} claim(s) are not experimentally/institutionally validated and remain visibly gated.`);
  }
}

for (const notice of notices) console.log(`HPSIE TRACEABILITY: ${notice}`);

if (errors.length > 0) {
  for (const error of errors) console.error(`HPSIE TRACEABILITY ERROR: ${error}`);
  process.exitCode = 1;
} else {
  console.log("HPSIE TRACEABILITY: PASS");
}
