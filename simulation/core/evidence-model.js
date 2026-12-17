import { createHash } from "node:crypto";

const sha256 = value => createHash("sha256").update(value).digest("hex");

/** Synthetic evidence lifecycle; in-memory and non-tamper-proof by design. */
export class EvidenceSimulation {
  assets = new Map();
  candidates = new Map();
  approvals = new Map();
  revisions = new Map();
  usedAttestations = new Set();

  constructor({ verifyAttestation = () => false } = {}) {
    if (typeof verifyAttestation !== "function") throw new TypeError("verifyAttestation must be a function");
    // Verification is injected by the trusted composition root, not supplied by a command field.
    this.verifyAttestation = verifyAttestation;
  }

  capture({ id, bytes, sourceSystem, sourceRecordId, capturedAt, capturedBy }) {
    if (!id || !sourceSystem || !sourceRecordId || !capturedAt || !capturedBy) throw new TypeError("capture metadata is incomplete");
    if (this.assets.has(id)) throw new Error("duplicate_asset_id");
    const original = Buffer.isBuffer(bytes) ? Buffer.from(bytes) : Buffer.from(String(bytes ?? ""));
    if (original.length === 0) throw new Error("empty_source_asset");
    const asset = {
      id, sourceSystem, sourceRecordId, capturedAt, capturedBy,
      bytes: original, sourceHash: sha256(original), state: "captured", revision: 1
    };
    this.assets.set(id, asset);
    return this.describeAsset(id);
  }

  extract({ assetId, candidateId, extractionVersion, candidateValue }) {
    const asset = this.assets.get(assetId);
    if (!asset || asset.state === "corrupted") throw new Error("source_not_integrity_verified");
    if (!candidateId || !extractionVersion) throw new TypeError("candidateId and extractionVersion are required");
    if (this.candidates.has(candidateId)) throw new Error("duplicate_candidate_id");
    const candidate = {
      id: candidateId, assetId, sourceHash: asset.sourceHash,
      extractionVersion, candidateValue: structuredClone(candidateValue),
      status: "candidate", reviewStatus: "not_reviewed"
    };
    this.candidates.set(candidateId, candidate);
    asset.state = "extracted";
    return structuredClone(candidate);
  }

  approve({ candidateId, reviewerId, attestationId, approvedAt }) {
    const candidate = this.candidates.get(candidateId);
    if (!candidate) throw new Error("candidate_not_found");
    if (!reviewerId || !attestationId || !Number.isFinite(Date.parse(approvedAt ?? ""))) {
      throw new Error("authorized_human_attestation_required");
    }
    if (candidate.reviewStatus !== "not_reviewed") throw new Error("candidate_already_reviewed");
    if (this.usedAttestations.has(attestationId)) throw new Error("attestation_replay_rejected");
    const verified = this.verifyAttestation({ candidateId, reviewerId, attestationId, approvedAt, sourceHash: candidate.sourceHash });
    if (verified !== true && verified?.verified !== true) throw new Error("authorized_human_attestation_required");
    const approval = { candidateId, reviewerId, attestationId, approvedAt, decision: "approved", sourceHash: candidate.sourceHash, verificationRef: verified?.verificationRef ?? "synthetic-verifier" };
    candidate.reviewStatus = "approved";
    candidate.status = "approved_record";
    this.approvals.set(attestationId, approval);
    this.usedAttestations.add(attestationId);
    return structuredClone(approval);
  }

  amend({ candidateId, newCandidateId, amendmentReason, amendedBy, amendedAt, amendmentAttestationId, correctedValue }) {
    const previous = this.candidates.get(candidateId);
    if (!previous || previous.status !== "approved_record") throw new Error("only_approved_record_can_be_amended");
    if (!newCandidateId || !amendmentReason || !amendedBy || !amendmentAttestationId || !Number.isFinite(Date.parse(amendedAt ?? ""))) {
      throw new TypeError("amendment lineage and attestation are incomplete");
    }
    if (this.candidates.has(newCandidateId)) throw new Error("duplicate_candidate_id");
    if (this.usedAttestations.has(amendmentAttestationId)) throw new Error("attestation_replay_rejected");
    const verification = this.verifyAttestation({ candidateId, reviewerId: amendedBy, attestationId: amendmentAttestationId, approvedAt: amendedAt, sourceHash: previous.sourceHash });
    if (verification !== true && verification?.verified !== true) throw new Error("authorized_amendment_attestation_required");
    const next = {
      id: newCandidateId, assetId: previous.assetId, sourceHash: previous.sourceHash,
      extractionVersion: previous.extractionVersion, candidateValue: structuredClone(correctedValue),
      status: "amended_pending_review", reviewStatus: "not_reviewed",
      supersedes: previous.id, amendmentReason, amendedBy, amendedAt
    };
    this.candidates.set(newCandidateId, next);
    this.usedAttestations.add(amendmentAttestationId);
    this.revisions.set(newCandidateId, { previousCandidateId: previous.id, reason: amendmentReason, amendedBy, amendedAt, attestationId: amendmentAttestationId, verificationRef: verification?.verificationRef ?? "synthetic-verifier" });
    return structuredClone(next);
  }

  verifyAsset(assetId) {
    const asset = this.assets.get(assetId);
    if (!asset) return { valid: false, reason: "asset_not_found" };
    const actual = sha256(asset.bytes);
    const valid = actual === asset.sourceHash;
    if (!valid) asset.state = "corrupted";
    return { valid, expectedHash: asset.sourceHash, actualHash: actual };
  }

  describeAsset(id) {
    const asset = this.assets.get(id);
    if (!asset) return null;
    const { bytes, ...metadata } = asset;
    return { ...metadata, sizeBytes: bytes.length };
  }
}

/** Keep absent, unknown, unassessed, undocumented and conflicting distinct. */
export function normalizeEvidenceState(input) {
  const allowed = new Set(["present", "absent", "unknown", "not_assessed", "not_documented", "conflicting", "not_applicable"]);
  if (!allowed.has(input)) throw new TypeError(`invalid_evidence_state:${input}`);
  return input;
}
