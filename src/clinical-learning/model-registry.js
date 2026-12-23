import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { canonicalJson } from "./dataset-builder.js";

function digest(content) {
  return createHash("sha256").update(content).digest("hex");
}
function safeSegment(value, field) {
  if (typeof value !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(value)) {
    throw new Error("Invalid " + field);
  }
  return value;
}

/**
 * Minimal write-once local artifact registry for non-PHI model candidates.
 * Dataset rows, patient identifiers and clinical narratives must never be stored here.
 */
export function createLocalModelArtifactRegistry({ directory }) {
  if (typeof directory !== "string" || !directory.trim()) throw new Error("Registry directory is required");
  const root = resolve(directory);
  return Object.freeze({
    async saveCandidate(candidate) {
      if (!candidate || candidate.releaseAllowed !== false || candidate.deploymentPerformed !== false) {
        throw new Error("Only non-deployable candidate artifacts can be stored");
      }
      if (!candidate.model || !candidate.artifactSha256 || !candidate.candidateId) {
        throw new Error("Candidate artifact is incomplete");
      }
      const modelId = safeSegment(candidate.model.modelId, "model id");
      const version = safeSegment(candidate.candidateVersion, "candidate version");
      const candidateId = safeSegment(candidate.candidateId, "candidate id");
      const target = resolve(root, modelId, version + "-" + candidateId + ".json");
      if (!target.startsWith(root + sep)) throw new Error("Artifact path escaped registry root");
      await mkdir(dirname(target), { recursive: true, mode: 0o700 });
      const modelJson = canonicalJson(candidate.model);
      const actualHash = digest(modelJson);
      if (actualHash !== candidate.artifactSha256) throw new Error("Candidate model artifact hash mismatch");
      const payload = {
        schemaVersion: "medflow.model-candidate-artifact.v1",
        candidateId,
        model: candidate.model,
        artifactSha256: actualHash,
        datasetManifestHash: candidate.datasetManifestHash,
        dataClass: candidate.dataClass,
        releaseAllowed: false
      };
      const envelope = {
        payload,
        payloadSha256: digest(canonicalJson(payload))
      };
      const body = JSON.stringify(envelope, null, 2);
      await writeFile(target, body, { flag: "wx", mode: 0o600 });
      return Object.freeze({ path: target, sha256: digest(body), artifactSha256: actualHash });
    },
    async readCandidate(modelIdInput, versionInput, candidateIdInput) {
      const modelId = safeSegment(modelIdInput, "model id");
      const version = safeSegment(versionInput, "candidate version");
      const candidateId = safeSegment(candidateIdInput, "candidate id");
      const target = resolve(root, modelId, version + "-" + candidateId + ".json");
      if (!target.startsWith(root + sep)) throw new Error("Artifact path escaped registry root");
      const body = await readFile(target, "utf8");
      const envelope = JSON.parse(body);
      const artifact = envelope.payload;
      if (!artifact || envelope.payloadSha256 !== digest(canonicalJson(artifact)) ||
          artifact.releaseAllowed !== false ||
          digest(canonicalJson(artifact.model)) !== artifact.artifactSha256) {
        throw new Error("Stored candidate artifact failed integrity verification");
      }
      return artifact;
    }
  });
}
