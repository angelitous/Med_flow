import { createHash, createHmac, createPrivateKey, sign as cryptoSign, verify as cryptoVerify } from "node:crypto";
import { assertEligibleClinicalRecord } from "./eligibility.js";
import { validateDatasetSourceSelection } from "./dataset-registry.js";

const SPLIT_NAMES = Object.freeze(["train", "validation", "test"]);
const OPAQUE_REF = /^[a-z][a-z0-9_-]{1,31}:[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/i;
const DEFAULT_SPLITS = Object.freeze({ train: 0.70, validation: 0.15, test: 0.15 });

export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  return "{" + Object.keys(value).sort().map(key =>
    JSON.stringify(key) + ":" + canonicalJson(value[key])
  ).join(",") + "}";
}
export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}
function validateSplitRatios(ratios) {
  const selected = ratios ?? DEFAULT_SPLITS;
  const values = SPLIT_NAMES.map(name => selected[name]);
  if (values.some(value => !Number.isFinite(value) || value <= 0) ||
      Math.abs(values.reduce((sum, value) => sum + value, 0) - 1) > 1e-9) {
    throw new Error("Split ratios must be positive and sum to 1");
  }
  return selected;
}
function requireSplitSecret(secret) {
  if (!(typeof secret === "string" && secret.length >= 32) &&
      !(Buffer.isBuffer(secret) && secret.length >= 32)) {
    throw new Error("A dedicated split secret of at least 32 bytes is required");
  }
}
export function assignPatientSplit(patientPartitionKey, splitSecret, ratios = DEFAULT_SPLITS) {
  requireSplitSecret(splitSecret);
  const selected = validateSplitRatios(ratios);
  const digest = createHmac("sha256", splitSecret).update(patientPartitionKey).digest();
  const bucket = digest.readUInt32BE(0) / 0x1_0000_0000;
  if (bucket < selected.train) return "train";
  if (bucket < selected.train + selected.validation) return "validation";
  return "test";
}
function normalizeRecord(record, split, splitSecret, dataClass) {
  const reference = record.recordRef ?? record.syntheticRef;
  return {
    exampleRefHash: sha256(String(reference)),
    patientGroupRef: "hmac-sha256:" + createHmac("sha256", splitSecret).update(record.patientPartitionKey).digest("hex"),
    split,
    features: Object.freeze(Object.fromEntries(Object.keys(record.features).sort().map(name => [name, record.features[name]]))),
    label: record.label,
    dataClass
  };
}
function assertConsistentFeatureSchema(records) {
  const schemas = records.map(record => Object.keys(record.features).sort().join("|"));
  if (new Set(schemas).size !== 1) throw new Error("Feature schema mismatch within frozen dataset");
  return Object.keys(records[0].features).sort();
}
function countLabels(rows) {
  return {
    negative: rows.filter(row => row.label === 0).length,
    positive: rows.filter(row => row.label === 1).length
  };
}
function buildSnapshot(records, {
  dataClass, splitSecret, splitRatios, snapshotAt, sourceManifestRefs = [], signingKeyId = null,
  sourceDatasetSelection = null
}) {
  requireSplitSecret(splitSecret);
  const ratios = validateSplitRatios(splitRatios);
  if (!Array.isArray(records) || records.length === 0) throw new Error("Dataset requires at least one eligible record");
  if (!Array.isArray(sourceManifestRefs) ||
      sourceManifestRefs.some(ref => typeof ref !== "string" || !OPAQUE_REF.test(ref))) {
    throw new Error("Source manifest references must be namespaced opaque references");
  }
  if (dataClass === "clinical") {
    const selectionCheck = validateDatasetSourceSelection(sourceDatasetSelection);
    if (!selectionCheck.valid || sourceDatasetSelection.purpose !== "scientific_research") {
      throw new Error("Clinical dataset snapshots require a valid registered source selection for scientific research");
    }
  } else if (sourceDatasetSelection !== null) {
    throw new Error("Synthetic dataset snapshots cannot carry clinical source selections");
  }
  const registeredManifestRefs = dataClass === "clinical"
    ? sourceDatasetSelection.sources.map(source => source.sourceManifestRef) : [];
  const uniqueSourceManifestRefs = [...new Set([...sourceManifestRefs, ...registeredManifestRefs])].sort();
  if (dataClass === "clinical" && uniqueSourceManifestRefs.length === 0) {
    throw new Error("Clinical dataset snapshots require source manifest provenance");
  }
  if (dataClass === "clinical" && (typeof signingKeyId !== "string" || !OPAQUE_REF.test(signingKeyId))) {
    throw new Error("Clinical dataset signing key id must be a namespaced opaque reference");
  }
  const patientSplits = new Map();
  const seenExamples = new Set();
  for (const record of records) {
    const patientKey = record.patientPartitionKey;
    if (typeof patientKey !== "string" || patientKey.length < 32) {
      throw new Error("Every example requires a pseudonymous patient partition key");
    }
    const reference = record.recordRef ?? record.syntheticRef;
    if (typeof reference !== "string" || seenExamples.has(reference)) {
      throw new Error("Missing or duplicate source record reference in dataset snapshot");
    }
    seenExamples.add(reference);
    const split = assignPatientSplit(patientKey, splitSecret, ratios);
    const previous = patientSplits.get(patientKey);
    if (previous && previous !== split) throw new Error("Patient-level split leakage detected");
    patientSplits.set(patientKey, split);
  }
  const orderedRecords = [...records].sort((left, right) =>
    String(left.recordRef ?? left.syntheticRef).localeCompare(String(right.recordRef ?? right.syntheticRef))
  );
  const featureNames = assertConsistentFeatureSchema(orderedRecords);
  const rows = orderedRecords.map(record => normalizeRecord(
    record, patientSplits.get(record.patientPartitionKey), splitSecret, dataClass
  ));
  const splits = Object.fromEntries(SPLIT_NAMES.map(name => [
    name, rows.filter(row => row.split === name).map(({ split, ...row }) => row)
  ]));
  for (const name of SPLIT_NAMES) {
    if (splits[name].length === 0) throw new Error("Dataset split is empty: " + name);
  }
  const splitContentSha256 = Object.fromEntries(SPLIT_NAMES.map(name => [
    name, sha256(canonicalJson(splits[name]))
  ]));
  const maturityAttestations = dataClass === "clinical"
    ? orderedRecords.map(record => ({
        exampleRefHash: sha256(String(record.recordRef)),
        subjectPartitionKey: record.diagnosticEvidenceMaturity.subjectPartitionKey,
        evidenceDigest: record.diagnosticEvidenceMaturity.evidenceDigest,
        policyVersion: record.diagnosticEvidenceMaturity.policyVersion,
        policyApprovedBy: record.diagnosticEvidenceMaturity.policyApprovedBy,
        policyApprovedAt: record.diagnosticEvidenceMaturity.policyApprovedAt
      })).sort((left, right) => left.exampleRefHash.localeCompare(right.exampleRefHash))
    : [];
  const maturityPolicyVersions = [...new Set(maturityAttestations.map(item => item.policyVersion))].sort();
  const manifest = {
    schemaVersion: "medflow.dataset-manifest.v1",
    snapshotAt,
    dataClass,
    useType: dataClass === "clinical" ? "model_development" : "synthetic_demonstration",
    sourceManifestRefs: uniqueSourceManifestRefs,
    sourceDatasetSelection: dataClass === "clinical" ? sourceDatasetSelection : null,
    signingKeyId: dataClass === "clinical" ? signingKeyId : null,
    exampleCount: rows.length,
    patientCount: patientSplits.size,
    featureNames,
    splitPolicy: {
      algorithm: "HMAC-SHA256(patient_partition_key, secret)",
      version: "patient-split-v1",
      ratios,
      splitSecretSha256: sha256(Buffer.isBuffer(splitSecret) ? splitSecret : Buffer.from(splitSecret))
    },
    splitCounts: Object.fromEntries(SPLIT_NAMES.map(name => [name, {
      examples: splits[name].length, labels: countLabels(splits[name])
    }])),
    splitContentSha256,
    diagnosticEvidenceMaturity: dataClass === "clinical" ? {
      requiredStatus: "review_ready",
      assessmentCount: maturityAttestations.length,
      policyVersions: maturityPolicyVersions,
      attestationsSha256: sha256(canonicalJson(maturityAttestations))
    } : null,
    modelDevelopmentEligible: true,
    clinicalUseEligible: false,
    releaseAllowed: false
  };
  const manifestHash = sha256(canonicalJson(manifest));
  return {
    manifest: Object.freeze({ ...manifest, manifestHash }),
    splits: Object.freeze(Object.fromEntries(SPLIT_NAMES.map(name => [
      name, Object.freeze(splits[name].map(row => Object.freeze(row)))
    ])))
  };
}

export function buildClinicalDataset(records, {
  splitSecret, splitRatios = DEFAULT_SPLITS, snapshotAt = new Date().toISOString(),
  signingKeyPem, signingKeyId, sourceManifestRefs = [], sourceDatasetSelection
}) {
  if (!signingKeyPem || !signingKeyId) {
    throw new Error("Clinical dataset snapshots require an institutional signing key and key id");
  }
  const sourceSelectionCheck = validateDatasetSourceSelection(sourceDatasetSelection);
  if (!sourceSelectionCheck.valid || sourceDatasetSelection.purpose !== "scientific_research") {
    throw new Error("Clinical dataset snapshots require a registered and authorized research dataset source selection");
  }
  const eligible = [];
  const excluded = [];
  for (const record of records ?? []) {
    let result;
    try { result = assertEligibleClinicalRecord(record, { snapshotAt }); }
    catch (error) { result = { eligible: false, reasons: error.reasons ?? ["eligibility_evaluation_failed"] }; }
    if (result.eligible) eligible.push(record);
    else excluded.push({ recordRefHash: record?.recordRef ? sha256(String(record.recordRef)) : null, reasons: result.reasons });
  }
  if (eligible.length === 0) throw new Error("No clinically eligible records remain after curation");
  const eligibleSourceManifestRefs = [...new Set([
    ...sourceManifestRefs,
    ...eligible.flatMap(record => record.sourceManifestRefs ?? [])
  ])].sort();
  const snapshot = buildSnapshot(eligible, {
    dataClass: "clinical", splitSecret, splitRatios, snapshotAt,
    sourceManifestRefs: eligibleSourceManifestRefs, signingKeyId, sourceDatasetSelection
  });
  const signedPayload = canonicalJson(snapshot.manifest);
  const signature = cryptoSign(null, Buffer.from(signedPayload), createPrivateKey(signingKeyPem)).toString("base64");
  return Object.freeze({
    ...snapshot,
    manifest: Object.freeze({
      ...snapshot.manifest,
      signature: Object.freeze({ algorithm: "Ed25519", keyId: signingKeyId, value: signature })
    }),
    curation: Object.freeze({
      acceptedCount: eligible.length,
      excludedCount: excluded.length,
      exclusionReasonCounts: excluded.reduce((counts, item) => {
        for (const reason of item.reasons) counts[reason] = (counts[reason] ?? 0) + 1;
        return counts;
      }, {})
    })
  });
}

/** Synthetic examples are isolated from clinical eligibility and are never releasable. */
export function buildSyntheticDataset(records, {
  splitSecret, splitRatios = DEFAULT_SPLITS, snapshotAt = new Date().toISOString()
}) {
  if (!Array.isArray(records) || records.length === 0) throw new Error("Synthetic dataset is empty");
  for (const record of records) {
    if (record?.dataClass !== "synthetic" || record?.syntheticLabelSource !== "scenario_generator") {
      throw new Error("Synthetic dataset accepts only explicitly generated synthetic examples");
    }
    if (!record.syntheticRef || !Number.isInteger(record.label) || ![0, 1].includes(record.label)) {
      throw new Error("Malformed synthetic example");
    }
    if (!record.features || Object.keys(record.features).length === 0 ||
        Object.values(record.features).some(value => !Number.isFinite(value))) {
      throw new Error("Synthetic features must be finite numeric values");
    }
  }
  return buildSnapshot(records, { dataClass: "synthetic", splitSecret, splitRatios, snapshotAt });
}

export function verifyDatasetManifestSignature(manifest, signature, publicKeyPem) {
  if (!manifest || !signature || signature.algorithm !== "Ed25519" ||
      typeof signature.value !== "string" || typeof signature.keyId !== "string" ||
      signature.keyId !== manifest.signingKeyId) return false;
  const { signature: ignoredSignature, ...signedManifest } = manifest;
  const { manifestHash, ...manifestPayload } = signedManifest;
  if (sha256(canonicalJson(manifestPayload)) !== manifestHash) return false;
  try {
    return cryptoVerify(null, Buffer.from(canonicalJson(signedManifest)), publicKeyPem,
      Buffer.from(signature.value, "base64"));
  } catch {
    return false;
  }
}
