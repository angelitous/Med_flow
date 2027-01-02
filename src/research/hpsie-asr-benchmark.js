import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, realpath, stat } from "node:fs/promises";
import pathModule from "node:path";

export const HPSIE_ASR_BENCHMARK_SCHEMA = "medflow.hpsie-asr-benchmark.v1";
export const HPSIE_ASR_PREDICTIONS_SCHEMA = "medflow.hpsie-asr-predictions.v1";
export const HPSIE_ASR_REPORT_SCHEMA = "medflow.hpsie-asr-report.v1";

export const MAX_AUDIO_BYTES = 52_428_800;
export const MAX_MANIFEST_BYTES = 10_485_760;
export const MAX_PREDICTION_FILE_BYTES = 104_857_600;
export const MAX_SAMPLES = 50_000;
export const MAX_MODELS = 8;
export const MAX_TEXT_LENGTH = 20_000;
export const MAX_TOKENS_PER_UTTERANCE = 2_048;
export const MAX_ALIGNMENT_CELLS = 10_000_000;

const HASH_PATTERN = /^[a-f0-9]{64}$/;
const MODEL_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const RISK_TAGS = new Set([
  "allergy",
  "dose",
  "frequency",
  "laterality",
  "medication",
  "negation",
  "number_unit",
  "route",
  "speaker_turn",
  "temporality",
  "uncertainty",
  "unsupported_addition"
]);
const TASK_CLASSES = new Set([
  "public_read",
  "public_spontaneous",
  "synthetic_dialogue",
  "synthetic_stress"
]);
const SPLITS = new Set(["development", "test"]);
const CLASSIFICATIONS = new Set(["PUBLIC_NON_PATIENT", "SYNTHETIC_ONLY"]);
const ASR_MODEL_FAMILIES = new Set(["whisper", "qwen3_asr"]);
const AUDIO_MEDIA_TYPES = new Set(["audio/wav", "audio/mpeg", "audio/flac", "audio/ogg"]);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function rejectUnknownProperties(value, allowed, path, issues) {
  if (!isObject(value)) return;
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) {
      addIssue(issues, "UNSUPPORTED_PROPERTY", path + "." + key, "Property is not allowed by the benchmark contract");
    }
  }
}

const TOP_LEVEL_KEYS = new Set(["schemaVersion", "benchmarkId", "classification", "patientDataIncluded", "networkAccessAllowed", "dataset", "splitPolicy", "models", "samples"]);
const DATASET_KEYS = new Set(["id", "version", "sourceUrl", "releaseManifestSha256", "license"]);
const LICENSE_KEYS = new Set(["status", "identifier", "termsUrl", "evidenceUrl", "verifiedAt"]);
const SPLIT_KEYS = new Set(["kind", "seed"]);
const MODEL_KEYS = new Set(["id", "family", "checkpoint", "revision", "runtime", "runtimeVersion", "checkpointSha256", "configurationSha256", "weightsLicense"]);
const WEIGHTS_LICENSE_KEYS = new Set(["status", "identifier", "termsUrl", "evidenceUrl"]);
const SAMPLE_KEYS = new Set(["id", "split", "locale", "taskClass", "speakerGroupId", "audio", "reference", "riskTags", "criticalSpans"]);
const AUDIO_KEYS = new Set(["path", "mediaType", "bytes", "sha256"]);
const CRITICAL_SPAN_KEYS = new Set(["tag", "text"]);
const PREDICTION_KEYS = new Set(["modelId", "sampleId", "hypothesis", "latencyMs", "peakMemoryMb"]);

function addIssue(issues, code, path, message) {
  issues.push({ code, path, message });
}

function requireText(value, path, issues, { allowEmpty = false, max = 512 } = {}) {
  if (typeof value !== "string" || (!allowEmpty && value.trim() === "") || value.length > max) {
    addIssue(issues, "INVALID_TEXT", path, path + " must be a " +
      (allowEmpty ? "string" : "non-empty string") + " no longer than " + max + " characters");
    return false;
  }
  return true;
}

function requireSafeIdentifier(value, path, issues, pattern = /^[a-z0-9][a-z0-9._-]{0,127}$/) {
  if (typeof value !== "string" || !pattern.test(value) || value.includes("..")) {
    addIssue(issues, "UNSAFE_IDENTIFIER", path, path + " must be a bounded technical identifier without personal data or path traversal");
    return false;
  }
  return true;
}

function requireHash(value, path, issues) {
  if (typeof value !== "string" || !HASH_PATTERN.test(value)) {
    addIssue(issues, "INVALID_SHA256", path, path + " must be a lowercase SHA-256 hex digest");
    return false;
  }
  return true;
}

function requireHttpsUrl(value, path, issues) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
      throw new Error("safe https URL required");
    }
    return true;
  } catch {
    addIssue(issues, "HTTPS_URL_REQUIRED", path, path + " must be an HTTPS URL");
    return false;
  }
}

function normalizeText(value) {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("es-MX")
    .replace(/[’']/gu, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
}

function tokenSequenceContains(haystackText, needleText) {
  const haystack = normalizeText(haystackText).split(" ").filter(Boolean);
  const needle = normalizeText(needleText).split(" ").filter(Boolean);
  if (needle.length === 0 || needle.length > haystack.length) return false;
  outer: for (let start = 0; start <= haystack.length - needle.length; start += 1) {
    for (let index = 0; index < needle.length; index += 1) {
      if (haystack[start + index] !== needle[index]) continue outer;
    }
    return true;
  }
  return false;
}

function editCounts(reference, hypothesis) {
  const rows = reference.length + 1;
  const columns = hypothesis.length + 1;
  const matrix = Array.from({ length: rows }, () => new Uint32Array(columns));
  for (let row = 0; row < rows; row += 1) matrix[row][0] = row;
  for (let column = 0; column < columns; column += 1) matrix[0][column] = column;

  for (let row = 1; row < rows; row += 1) {
    for (let column = 1; column < columns; column += 1) {
      const substitutionCost = reference[row - 1] === hypothesis[column - 1] ? 0 : 1;
      matrix[row][column] = Math.min(
        matrix[row - 1][column] + 1,
        matrix[row][column - 1] + 1,
        matrix[row - 1][column - 1] + substitutionCost
      );
    }
  }

  let row = rows - 1;
  let column = columns - 1;
  let substitutions = 0;
  let deletions = 0;
  let insertions = 0;
  while (row > 0 || column > 0) {
    if (row > 0 && column > 0 &&
        reference[row - 1] === hypothesis[column - 1] &&
        matrix[row][column] === matrix[row - 1][column - 1]) {
      row -= 1;
      column -= 1;
      continue;
    }
    if (row > 0 && column > 0 &&
        matrix[row][column] === matrix[row - 1][column - 1] + 1) {
      substitutions += 1;
      row -= 1;
      column -= 1;
      continue;
    }
    if (row > 0 && matrix[row][column] === matrix[row - 1][column] + 1) {
      deletions += 1;
      row -= 1;
      continue;
    }
    if (column > 0 && matrix[row][column] === matrix[row][column - 1] + 1) {
      insertions += 1;
      column -= 1;
      continue;
    }
    throw new Error("EDIT_DISTANCE_BACKTRACE_FAILED");
  }
  return { substitutions, deletions, insertions, errors: substitutions + deletions + insertions };
}

function editDistance(reference, hypothesis) {
  let previous = new Uint32Array(hypothesis.length + 1);
  let current = new Uint32Array(hypothesis.length + 1);
  for (let column = 0; column <= hypothesis.length; column += 1) previous[column] = column;
  for (let row = 1; row <= reference.length; row += 1) {
    current[0] = row;
    for (let column = 1; column <= hypothesis.length; column += 1) {
      const cost = reference[row - 1] === hypothesis[column - 1] ? 0 : 1;
      current[column] = Math.min(
        previous[column] + 1,
        current[column - 1] + 1,
        previous[column - 1] + cost
      );
    }
    [previous, current] = [current, previous];
  }
  return previous[hypothesis.length];
}

function validateLicense(license, classification, path, issues) {
  if (!isObject(license)) {
    addIssue(issues, "DATASET_LICENSE_REQUIRED", path, "A dataset licence declaration is required");
    return;
  }
  if (classification === "PUBLIC_NON_PATIENT") {
    if (license.status !== "VERIFIED") {
      addIssue(issues, "DATASET_LICENSE_UNVERIFIED", path + ".status", "Public data requires a verified package-specific licence");
    }
    requireText(license.identifier, path + ".identifier", issues);
    requireHttpsUrl(license.termsUrl, path + ".termsUrl", issues);
    requireHttpsUrl(license.evidenceUrl, path + ".evidenceUrl", issues);
    requireText(license.verifiedAt, path + ".verifiedAt", issues);
    if (license.verifiedAt && Number.isNaN(Date.parse(license.verifiedAt))) {
      addIssue(issues, "DATASET_LICENSE_TIMESTAMP_INVALID", path + ".verifiedAt", "verifiedAt must be an ISO-compatible timestamp");
    }
  } else if (license.status !== "NOT_APPLICABLE" ||
      license.identifier !== undefined ||
      license.termsUrl !== undefined ||
      license.evidenceUrl !== undefined ||
      license.verifiedAt !== undefined) {
    addIssue(issues, "SYNTHETIC_LICENSE_STATUS_INVALID", path, "Synthetic fixtures must use NOT_APPLICABLE without third-party licence identifiers or evidence");
  }
}

export function validateHpsieAsrBenchmark(manifest) {
  const issues = [];
  if (!isObject(manifest)) {
    addIssue(issues, "MANIFEST_REQUIRED", "manifest", "A benchmark manifest object is required");
    return { valid: false, issues };
  }
  rejectUnknownProperties(manifest, TOP_LEVEL_KEYS, "manifest", issues);
  if (manifest.schemaVersion !== HPSIE_ASR_BENCHMARK_SCHEMA) {
    addIssue(issues, "SCHEMA_VERSION_UNSUPPORTED", "schemaVersion", "Unsupported HPSIE ASR benchmark schema");
  }
  requireSafeIdentifier(manifest.benchmarkId, "benchmarkId", issues);
  if (!CLASSIFICATIONS.has(manifest.classification)) {
    addIssue(issues, "CLASSIFICATION_UNSUPPORTED", "classification", "classification must be PUBLIC_NON_PATIENT or SYNTHETIC_ONLY");
  }
  if (manifest.patientDataIncluded !== false) {
    addIssue(issues, "PATIENT_DATA_PROHIBITED", "patientDataIncluded", "This benchmark accepts no patient data or PHI");
  }
  if (manifest.networkAccessAllowed !== false) {
    addIssue(issues, "NETWORK_ACCESS_PROHIBITED", "networkAccessAllowed", "The benchmark manifest must explicitly prohibit network access");
  }
  if (!isObject(manifest.dataset)) {
    addIssue(issues, "DATASET_REQUIRED", "dataset", "Dataset provenance is required");
  } else {
    rejectUnknownProperties(manifest.dataset, DATASET_KEYS, "dataset", issues);
    requireSafeIdentifier(manifest.dataset.id, "dataset.id", issues);
    requireSafeIdentifier(manifest.dataset.version, "dataset.version", issues);
    requireText(manifest.dataset.sourceUrl, "dataset.sourceUrl", issues);
    if (manifest.classification === "PUBLIC_NON_PATIENT") {
      requireHttpsUrl(manifest.dataset.sourceUrl, "dataset.sourceUrl", issues);
      requireHash(manifest.dataset.releaseManifestSha256, "dataset.releaseManifestSha256", issues);
    }
    rejectUnknownProperties(manifest.dataset.license, LICENSE_KEYS, "dataset.license", issues);
    validateLicense(manifest.dataset.license, manifest.classification, "dataset.license", issues);
    if (manifest.dataset.releaseManifestSha256 !== undefined) requireHash(manifest.dataset.releaseManifestSha256, "dataset.releaseManifestSha256", issues);
  }
  if (!isObject(manifest.splitPolicy) || manifest.splitPolicy.kind !== "SPEAKER_DISJOINT") {
    addIssue(issues, "SPEAKER_DISJOINT_SPLIT_REQUIRED", "splitPolicy", "Evaluation requires speaker-disjoint development/test partitions");
  } else {
    rejectUnknownProperties(manifest.splitPolicy, SPLIT_KEYS, "splitPolicy", issues);
    requireText(manifest.splitPolicy.seed, "splitPolicy.seed", issues);
  }
  if (!Array.isArray(manifest.models) || manifest.models.length < 2 || manifest.models.length > MAX_MODELS) {
    addIssue(issues, "MODEL_COUNT_INVALID", "models", "Provide between two and eight frozen model configurations");
  } else {
    const modelIds = new Set();
    const families = new Set();
    for (let index = 0; index < manifest.models.length; index += 1) {
      const model = manifest.models[index];
      const path = "models[" + index + "]";
      if (!isObject(model)) {
        addIssue(issues, "MODEL_INVALID", path, "Model configuration must be an object");
        continue;
      }
      rejectUnknownProperties(model, MODEL_KEYS, path, issues);
      rejectUnknownProperties(model.weightsLicense, WEIGHTS_LICENSE_KEYS, path + ".weightsLicense", issues);
      if (typeof model.id !== "string" || !MODEL_ID_PATTERN.test(model.id)) {
        addIssue(issues, "MODEL_ID_INVALID", path + ".id", "Model id must be a stable lowercase slug");
      }
      if (modelIds.has(model.id)) addIssue(issues, "MODEL_ID_DUPLICATE", path + ".id", "Model ids must be unique");
      modelIds.add(model.id);
      requireSafeIdentifier(model.family, path + ".family", issues);
      if (!ASR_MODEL_FAMILIES.has(model.family)) {
        addIssue(issues, "MODEL_FAMILY_NOT_REGISTERED", path + ".family", "First benchmark phase permits only registered Whisper and Qwen3-ASR model families");
      }
      if (model.family) families.add(model.family);
      requireSafeIdentifier(model.checkpoint, path + ".checkpoint", issues, /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}(\/[A-Za-z0-9][A-Za-z0-9._-]{0,63})?$/);
      requireSafeIdentifier(model.revision, path + ".revision", issues);
      requireSafeIdentifier(model.runtime, path + ".runtime", issues);
      requireSafeIdentifier(model.runtimeVersion, path + ".runtimeVersion", issues);
      requireHash(model.checkpointSha256, path + ".checkpointSha256", issues);
      requireHash(model.configurationSha256, path + ".configurationSha256", issues);
      if (manifest.classification === "PUBLIC_NON_PATIENT") {
        if (model.weightsLicense?.status !== "VERIFIED") {
          addIssue(issues, "MODEL_WEIGHTS_LICENSE_UNVERIFIED", path + ".weightsLicense.status", "Each exact public benchmark checkpoint requires a verified weights licence");
        }
        requireSafeIdentifier(model.weightsLicense?.identifier, path + ".weightsLicense.identifier", issues);
        requireHttpsUrl(model.weightsLicense?.termsUrl, path + ".weightsLicense.termsUrl", issues);
        requireHttpsUrl(model.weightsLicense?.evidenceUrl, path + ".weightsLicense.evidenceUrl", issues);
      } else if (model.weightsLicense?.status !== "NOT_APPLICABLE" ||
          model.weightsLicense.identifier !== undefined ||
          model.weightsLicense.termsUrl !== undefined ||
          model.weightsLicense.evidenceUrl !== undefined) {
        addIssue(issues, "SYNTHETIC_WEIGHTS_LICENSE_MUST_BE_NOT_APPLICABLE", path + ".weightsLicense", "Synthetic fixtures do not contain model weights and must not claim a checkpoint licence");
      }
    }
    if (families.size < 2) {
      addIssue(issues, "INDEPENDENT_MODEL_FAMILIES_REQUIRED", "models", "At least two distinct ASR model families are required; runtime variants do not count as independent models");
    }
  }

  if (!Array.isArray(manifest.samples) || manifest.samples.length === 0 || manifest.samples.length > MAX_SAMPLES) {
    addIssue(issues, "SAMPLE_COUNT_INVALID", "samples", "Provide between one and " + MAX_SAMPLES + " samples");
    return { valid: issues.length === 0, issues };
  }

  const sampleIds = new Set();
  const audioPaths = new Set();
  const audioHashes = new Map();
  const speakerSplits = new Map();
  for (let index = 0; index < manifest.samples.length; index += 1) {
    const sample = manifest.samples[index];
    const path = "samples[" + index + "]";
    if (!isObject(sample)) {
      addIssue(issues, "SAMPLE_INVALID", path, "Sample must be an object");
      continue;
    }
    rejectUnknownProperties(sample, SAMPLE_KEYS, path, issues);
    rejectUnknownProperties(sample.audio, AUDIO_KEYS, path + ".audio", issues);
    requireSafeIdentifier(sample.id, path + ".id", issues);
    if (sampleIds.has(sample.id)) addIssue(issues, "SAMPLE_ID_DUPLICATE", path + ".id", "Sample ids must be unique");
    sampleIds.add(sample.id);
    if (!SPLITS.has(sample.split)) addIssue(issues, "SPLIT_UNSUPPORTED", path + ".split", "split must be development or test");
    if (sample.locale !== "es-MX") addIssue(issues, "LOCALE_UNSUPPORTED", path + ".locale", "This benchmark protocol is scoped to es-MX");
    if (!TASK_CLASSES.has(sample.taskClass)) addIssue(issues, "TASK_CLASS_UNSUPPORTED", path + ".taskClass", "Unsupported taskClass");
    if (manifest.classification === "SYNTHETIC_ONLY" && !sample.taskClass?.startsWith("synthetic_")) {
      addIssue(issues, "SYNTHETIC_TASK_CLASS_REQUIRED", path + ".taskClass", "Synthetic-only manifest samples must use synthetic task classes");
    }
    if (manifest.classification === "PUBLIC_NON_PATIENT" && sample.taskClass?.startsWith("synthetic_")) {
      addIssue(issues, "PUBLIC_TASK_CLASS_MISMATCH", path + ".taskClass", "Public datasets cannot claim synthetic task classes");
    }
    if (typeof sample.speakerGroupId !== "string" || !/^sg_[a-f0-9]{16,64}$/.test(sample.speakerGroupId)) {
      addIssue(issues, "OPAQUE_SPEAKER_GROUP_REQUIRED", path + ".speakerGroupId", "speakerGroupId must be an opaque sg_ token with 16-64 hexadecimal characters");
    }
    if (sample.speakerGroupId && SPLITS.has(sample.split)) {
      const previousSplit = speakerSplits.get(sample.speakerGroupId);
      if (previousSplit && previousSplit !== sample.split) {
        addIssue(issues, "SPEAKER_SPLIT_LEAKAGE", path + ".speakerGroupId", "A speaker group appears in more than one split");
      }
      speakerSplits.set(sample.speakerGroupId, sample.split);
    }
    if (!isObject(sample.audio)) {
      addIssue(issues, "AUDIO_REFERENCE_REQUIRED", path + ".audio", "Audio path, media type, size and SHA-256 are required");
    } else {
      requireText(sample.audio.path, path + ".audio.path", issues);
      if (typeof sample.audio.path === "string" && audioPaths.has(sample.audio.path)) {
        addIssue(issues, "AUDIO_PATH_DUPLICATE", path + ".audio.path", "Audio paths must be unique");
      }
      audioPaths.add(sample.audio.path);
      if (!AUDIO_MEDIA_TYPES.has(sample.audio.mediaType)) {
        addIssue(issues, "AUDIO_MEDIA_TYPE_UNSUPPORTED", path + ".audio.mediaType", "Unsupported audio media type");
      }
      if (!Number.isSafeInteger(sample.audio.bytes) || sample.audio.bytes < 1 || sample.audio.bytes > MAX_AUDIO_BYTES) {
        addIssue(issues, "AUDIO_SIZE_INVALID", path + ".audio.bytes", "Audio size must be between one byte and 50 MiB");
      }
      requireHash(sample.audio.sha256, path + ".audio.sha256", issues);
      if (sample.audio.sha256 && HASH_PATTERN.test(sample.audio.sha256)) {
        const previous = audioHashes.get(sample.audio.sha256);
        if (previous) {
          addIssue(issues, "AUDIO_DUPLICATE_HASH", path + ".audio.sha256", "Duplicate audio content detected; sample " + previous + " has the same hash");
        } else {
          audioHashes.set(sample.audio.sha256, sample.id);
        }
      }
    }
    if (!requireText(sample.reference, path + ".reference", issues, { allowEmpty: true, max: MAX_TEXT_LENGTH })) continue;
    if (normalizeText(sample.reference).split(" ").filter(Boolean).length > MAX_TOKENS_PER_UTTERANCE) {
      addIssue(issues, "REFERENCE_TOO_LONG", path + ".reference", "Reference exceeds the token limit");
    }
    if (sample.reference === "" && sample.taskClass !== "synthetic_stress") {
      addIssue(issues, "EMPTY_REFERENCE_PROHIBITED", path + ".reference", "Empty references are allowed only for explicit synthetic stress samples");
    }
    if (sample.riskTags !== undefined) {
      if (!Array.isArray(sample.riskTags) || sample.riskTags.some(tag => !RISK_TAGS.has(tag)) || new Set(sample.riskTags).size !== sample.riskTags.length) {
        addIssue(issues, "RISK_TAG_INVALID", path + ".riskTags", "riskTags contains an unsupported error category");
      }
      if (manifest.classification !== "SYNTHETIC_ONLY" && sample.riskTags?.length) {
        addIssue(issues, "CLINICAL_RISK_TAGS_SYNTHETIC_ONLY", path + ".riskTags", "Clinical-role-play risk tags are allowed only on synthetic fixtures");
      }
    }
    if (sample.criticalSpans !== undefined) {
      if (!Array.isArray(sample.criticalSpans)) {
        addIssue(issues, "CRITICAL_SPANS_INVALID", path + ".criticalSpans", "criticalSpans must be an array");
      } else {
        for (let spanIndex = 0; spanIndex < sample.criticalSpans.length; spanIndex += 1) {
          const span = sample.criticalSpans[spanIndex];
          const spanPath = path + ".criticalSpans[" + spanIndex + "]";
          if (!isObject(span) || !RISK_TAGS.has(span.tag)) {
            addIssue(issues, "CRITICAL_SPAN_INVALID", spanPath, "Critical span requires a supported risk tag");
            continue;
          }
          rejectUnknownProperties(span, CRITICAL_SPAN_KEYS, spanPath, issues);
          requireText(span.text, spanPath + ".text", issues);
          if (typeof span.text === "string" && !tokenSequenceContains(sample.reference, span.text)) {
            addIssue(issues, "CRITICAL_SPAN_NOT_IN_REFERENCE", spanPath + ".text", "Critical spans must exactly occur in the reference transcript");
          }
          if (manifest.classification !== "SYNTHETIC_ONLY") {
            addIssue(issues, "CLINICAL_CRITICAL_SPANS_SYNTHETIC_ONLY", spanPath, "Clinical critical spans are allowed only on synthetic fixtures");
          }
        }
      }
    }
  }
  return { valid: issues.length === 0, issues };
}

function audioSignatureMatches(prefix, mediaType) {
  if (mediaType === "audio/wav") {
    return prefix.length >= 12 &&
      prefix.toString("ascii", 0, 4) === "RIFF" &&
      prefix.toString("ascii", 8, 12) === "WAVE";
  }
  if (mediaType === "audio/flac") return prefix.length >= 4 && prefix.toString("ascii", 0, 4) === "fLaC";
  if (mediaType === "audio/ogg") return prefix.length >= 4 && prefix.toString("ascii", 0, 4) === "OggS";
  if (mediaType === "audio/mpeg") {
    return (prefix.length >= 3 && prefix.toString("ascii", 0, 3) === "ID3") ||
      (prefix.length >= 2 && prefix[0] === 0xff && (prefix[1] & 0xe0) === 0xe0);
  }
  return false;
}

async function sha256File(filePath, mediaType, expectedBytes) {
  const hash = createHash("sha256");
  let totalBytes = 0;
  let prefix = Buffer.alloc(0);
  for await (const chunk of createReadStream(filePath)) {
    totalBytes += chunk.length;
    if (totalBytes > expectedBytes || totalBytes > MAX_AUDIO_BYTES) {
      throw new Error("AUDIO_STREAM_SIZE_LIMIT");
    }
    if (prefix.length < 12) {
      prefix = Buffer.concat([prefix, chunk.subarray(0, 12 - prefix.length)]);
    }
    hash.update(chunk);
  }
  if (totalBytes !== expectedBytes) throw new Error("AUDIO_STREAM_SIZE_MISMATCH");
  if (!audioSignatureMatches(prefix, mediaType)) throw new Error("AUDIO_MEDIA_SIGNATURE_MISMATCH");
  return hash.digest("hex");
}

function isWithin(rootPath, childPath) {
  const relative = pathModule.relative(rootPath, childPath);
  return relative === "" || (!relative.startsWith(".." + pathModule.sep) && relative !== ".." && !pathModule.isAbsolute(relative));
}

async function verifyAudioSamples(manifest, audioRoot) {
  const issues = [];
  const suppliedRootStat = await lstat(audioRoot);
  if (suppliedRootStat.isSymbolicLink()) {
    return [{ code: "AUDIO_ROOT_SYMLINK_PROHIBITED", path: "audioRoot", message: "Audio root must not be a symbolic link" }];
  }
  const root = await realpath(audioRoot);
  const rootStat = await stat(root);
  if (!rootStat.isDirectory()) {
    return [{ code: "AUDIO_ROOT_NOT_DIRECTORY", path: "audioRoot", message: "Audio root must be a directory" }];
  }
  for (const [index, sample] of manifest.samples.entries()) {
    const relativePath = sample.audio.path;
    if (typeof relativePath !== "string" || relativePath.trim() === "" || pathModule.isAbsolute(relativePath)) {
      addIssue(issues, "AUDIO_PATH_NOT_RELATIVE", "samples[" + index + "].audio.path", "Audio paths must be relative to audioRoot");
      continue;
    }
    const lexicalPath = pathModule.resolve(root, relativePath);
    if (!isWithin(root, lexicalPath)) {
      addIssue(issues, "AUDIO_PATH_TRAVERSAL", "samples[" + index + "].audio.path", "Audio path escapes audioRoot");
      continue;
    }
    try {
      let cursor = root;
      let symlinkFound = false;
      for (const segment of pathModule.relative(root, lexicalPath).split(pathModule.sep)) {
        cursor = pathModule.join(cursor, segment);
        const componentStat = await lstat(cursor);
        if (componentStat.isSymbolicLink()) {
          symlinkFound = true;
          break;
        }
      }
      if (symlinkFound) {
        addIssue(issues, "AUDIO_SYMLINK_PROHIBITED", "samples[" + index + "].audio.path", "Audio paths containing any symbolic-link component are prohibited");
        continue;
      }
      const resolvedPath = await realpath(lexicalPath);
      if (!isWithin(root, resolvedPath)) {
        addIssue(issues, "AUDIO_PATH_ESCAPES_ROOT", "samples[" + index + "].audio.path", "Resolved audio path escapes audioRoot");
        continue;
      }
      const fileStat = await stat(resolvedPath);
      if (!fileStat.isFile()) {
        addIssue(issues, "AUDIO_FILE_REQUIRED", "samples[" + index + "].audio.path", "Audio path must resolve to a regular file");
        continue;
      }
      if (fileStat.size !== sample.audio.bytes) {
        addIssue(issues, "AUDIO_SIZE_MISMATCH", "samples[" + index + "].audio.bytes", "Audio file size differs from the pinned manifest");
        continue;
      }
      if (fileStat.size > MAX_AUDIO_BYTES) {
        addIssue(issues, "AUDIO_SIZE_LIMIT_EXCEEDED", "samples[" + index + "].audio.bytes", "Audio exceeds the 50 MiB benchmark bound");
        continue;
      }
      const actualHash = await sha256File(resolvedPath, sample.audio.mediaType, sample.audio.bytes);
      if (actualHash !== sample.audio.sha256) {
        addIssue(issues, "AUDIO_HASH_MISMATCH", "samples[" + index + "].audio.sha256", "Audio bytes do not match the pinned SHA-256");
      }
    } catch (error) {
      const code = error?.message === "AUDIO_MEDIA_SIGNATURE_MISMATCH" ? "AUDIO_MEDIA_SIGNATURE_MISMATCH"
        : error?.message === "AUDIO_STREAM_SIZE_LIMIT" ? "AUDIO_SIZE_LIMIT_EXCEEDED"
          : error?.message === "AUDIO_STREAM_SIZE_MISMATCH" ? "AUDIO_SIZE_MISMATCH"
            : "AUDIO_FILE_UNAVAILABLE";
      const message = code === "AUDIO_MEDIA_SIGNATURE_MISMATCH" ? "Audio bytes do not match the declared media type"
        : code === "AUDIO_SIZE_LIMIT_EXCEEDED" ? "Audio stream exceeded the configured byte bound"
          : code === "AUDIO_SIZE_MISMATCH" ? "Audio stream size differs from the pinned manifest"
            : "Audio file is missing or unreadable";
      addIssue(issues, code, "samples[" + index + "].audio", message);
    }
  }
  return issues;
}

export function parseHpsiePredictionJsonl(content) {
  const issues = [];
  if (typeof content !== "string") {
    return { predictions: [], issues: [{ code: "PREDICTION_CONTENT_INVALID", path: "predictions", message: "Prediction content must be UTF-8 text" }] };
  }
  if (Buffer.byteLength(content, "utf8") > MAX_PREDICTION_FILE_BYTES) {
    return { predictions: [], issues: [{ code: "PREDICTION_FILE_TOO_LARGE", path: "predictions", message: "Prediction file exceeds the 100 MiB bound" }] };
  }
  const lines = content.split(/\r?\n/u).filter(line => line.trim() !== "");
  if (lines.length > MAX_SAMPLES * MAX_MODELS) {
    return { predictions: [], issues: [{ code: "PREDICTION_FILE_TOO_LARGE", path: "predictions", message: "Prediction file exceeds the sample/model limit" }] };
  }
  const predictions = [];
  for (let index = 0; index < lines.length; index += 1) {
    try {
      predictions.push(JSON.parse(lines[index]));
    } catch {
      addIssue(issues, "PREDICTION_JSON_INVALID", "predictions[" + index + "]", "Prediction line is not valid JSON");
    }
  }
  return { predictions, issues };
}

function aggregate(rows) {
  const totals = {
    samples: rows.length,
    referenceWords: 0,
    wordSubstitutions: 0,
    wordDeletions: 0,
    wordInsertions: 0,
    referenceCharacters: 0,
    characterErrors: 0,
    exactMatches: 0,
    abstentions: 0,
    latencySamples: [],
    peakMemoryMb: null,
    criticalSpans: {}
  };
  for (const row of rows) {
    totals.referenceWords += row.referenceWords;
    totals.wordSubstitutions += row.word.substitutions;
    totals.wordDeletions += row.word.deletions;
    totals.wordInsertions += row.word.insertions;
    totals.referenceCharacters += row.referenceCharacters;
    totals.characterErrors += row.character.errors;
    if (row.exactMatch) totals.exactMatches += 1;
    if (row.abstained) totals.abstentions += 1;
    if (Number.isFinite(row.latencyMs)) totals.latencySamples.push(row.latencyMs);
    if (Number.isFinite(row.peakMemoryMb)) totals.peakMemoryMb = Math.max(totals.peakMemoryMb ?? 0, row.peakMemoryMb);
    for (const span of row.criticalSpans) {
      const current = totals.criticalSpans[span.tag] ?? { total: 0, preserved: 0, missed: 0 };
      current.total += 1;
      if (span.preserved) current.preserved += 1;
      else current.missed += 1;
      totals.criticalSpans[span.tag] = current;
    }
  }
  const wordErrors = totals.wordSubstitutions + totals.wordDeletions + totals.wordInsertions;
  totals.wer = totals.referenceWords > 0 ? wordErrors / totals.referenceWords : null;
  totals.cer = totals.referenceCharacters > 0 ? totals.characterErrors / totals.referenceCharacters : null;
  totals.exactMatchRate = totals.samples > 0 ? totals.exactMatches / totals.samples : null;
  totals.abstentionRate = totals.samples > 0 ? totals.abstentions / totals.samples : null;
  totals.medianLatencyMs = median(totals.latencySamples);
  totals.p95LatencyMs = percentile(totals.latencySamples, 0.95);
  delete totals.latencySamples;
  return totals;
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function percentile(values, quantile) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.max(0, Math.ceil(quantile * sorted.length) - 1);
  return sorted[index];
}

function groupRows(rows, selector) {
  const grouped = new Map();
  for (const row of rows) {
    const key = selector(row);
    const current = grouped.get(key) ?? [];
    current.push(row);
    grouped.set(key, current);
  }
  return Object.fromEntries([...grouped.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([key, values]) => [key, aggregate(values)]));
}

export async function scoreHpsieAsrBenchmark({
  manifest,
  predictions,
  audioRoot,
  manifestBytes = Buffer.from(JSON.stringify(manifest)),
  predictionBytes = Buffer.from(JSON.stringify(predictions))
} = {}) {
  const manifestByteLength = Buffer.isBuffer(manifestBytes) ? manifestBytes.length : Buffer.byteLength(String(manifestBytes));
  const predictionByteLength = Buffer.isBuffer(predictionBytes) ? predictionBytes.length : Buffer.byteLength(String(predictionBytes));
  if (manifestByteLength > MAX_MANIFEST_BYTES || predictionByteLength > MAX_PREDICTION_FILE_BYTES) {
    return {
      status: "BLOCKED",
      report: null,
      issues: [{ code: "BENCHMARK_INPUT_SIZE_LIMIT", path: "inputs", message: "Manifest or predictions input exceeds configured size limits" }]
    };
  }
  const validation = validateHpsieAsrBenchmark(manifest);
  if (!validation.valid) {
    return { status: "BLOCKED", issues: validation.issues, report: null };
  }
  if (!Array.isArray(predictions)) {
    return {
      status: "BLOCKED",
      report: null,
      issues: [{ code: "PREDICTIONS_REQUIRED", path: "predictions", message: "A parsed prediction array is required" }]
    };
  }
  if (typeof audioRoot !== "string" || audioRoot.trim() === "") {
    return {
      status: "BLOCKED",
      report: null,
      issues: [{ code: "AUDIO_ROOT_REQUIRED", path: "audioRoot", message: "A local audioRoot directory is required" }]
    };
  }

  const audioIssues = await verifyAudioSamples(manifest, audioRoot);
  const sampleById = new Map(manifest.samples.map(sample => [sample.id, sample]));
  const modelById = new Map(manifest.models.map(model => [model.id, model]));
  const seen = new Set();
  const predictionIssues = [];
  const rowsByModel = new Map(manifest.models.map(model => [model.id, []]));
  let totalAlignmentCells = 0;

  if (predictions.length > MAX_SAMPLES * MAX_MODELS) {
    addIssue(predictionIssues, "PREDICTION_COUNT_EXCEEDED", "predictions", "Prediction count exceeds configured limits");
  }
  for (let index = 0; index < predictions.length; index += 1) {
    const prediction = predictions[index];
    const path = "predictions[" + index + "]";
    if (!isObject(prediction)) {
      addIssue(predictionIssues, "PREDICTION_INVALID", path, "Prediction must be an object");
      continue;
    }
    rejectUnknownProperties(prediction, PREDICTION_KEYS, path, predictionIssues);
    const model = modelById.get(prediction.modelId);
    const sample = sampleById.get(prediction.sampleId);
    if (!model) addIssue(predictionIssues, "PREDICTION_MODEL_UNKNOWN", path + ".modelId", "Prediction references an unknown model id");
    if (!sample) addIssue(predictionIssues, "PREDICTION_SAMPLE_UNKNOWN", path + ".sampleId", "Prediction references an unknown sample id");
    if (!model || !sample) continue;
    const key = prediction.modelId + ":" + prediction.sampleId;
    if (seen.has(key)) {
      addIssue(predictionIssues, "PREDICTION_DUPLICATE", path, "Only one prediction is allowed per model/sample pair");
      continue;
    }
    seen.add(key);
    if (typeof prediction.hypothesis !== "string" || prediction.hypothesis.length > MAX_TEXT_LENGTH) {
      addIssue(predictionIssues, "HYPOTHESIS_INVALID", path + ".hypothesis", "hypothesis must be a string no longer than " + MAX_TEXT_LENGTH + " characters");
      continue;
    }
    if (prediction.latencyMs !== undefined && (!Number.isFinite(prediction.latencyMs) || prediction.latencyMs < 0)) {
      addIssue(predictionIssues, "LATENCY_INVALID", path + ".latencyMs", "latencyMs must be a non-negative finite number");
    }
    if (prediction.peakMemoryMb !== undefined && (!Number.isFinite(prediction.peakMemoryMb) || prediction.peakMemoryMb < 0)) {
      addIssue(predictionIssues, "MEMORY_INVALID", path + ".peakMemoryMb", "peakMemoryMb must be a non-negative finite number");
    }
    const referenceTokens = normalizeText(sample.reference).split(" ").filter(Boolean);
    const hypothesisTokens = normalizeText(prediction.hypothesis).split(" ").filter(Boolean);
    if (referenceTokens.length > MAX_TOKENS_PER_UTTERANCE || hypothesisTokens.length > MAX_TOKENS_PER_UTTERANCE) {
      addIssue(predictionIssues, "HYPOTHESIS_TOO_LONG", path + ".hypothesis", "Normalized utterance exceeds the token limit");
      continue;
    }
    const referenceCharacters = [...normalizeText(sample.reference).replace(/\s/gu, "")];
    const hypothesisCharacters = [...normalizeText(prediction.hypothesis).replace(/\s/gu, "")];
    totalAlignmentCells +=
      (referenceTokens.length + 1) * (hypothesisTokens.length + 1) +
      (referenceCharacters.length + 1) * (hypothesisCharacters.length + 1);
    if (totalAlignmentCells > MAX_ALIGNMENT_CELLS) {
      addIssue(predictionIssues, "BENCHMARK_COMPUTE_BUDGET_EXCEEDED", path, "Total word/character alignment work exceeds the configured 10-million-cell budget; split the corpus into reproducible shards");
      break;
    }
    const word = editCounts(referenceTokens, hypothesisTokens);
    const characterErrors = editDistance(referenceCharacters, hypothesisCharacters);
    const criticalSpans = (sample.criticalSpans ?? []).map(span => ({
      tag: span.tag,
      preserved: tokenSequenceContains(prediction.hypothesis, span.text)
    }));
    rowsByModel.get(model.id).push({
      sampleId: sample.id,
      split: sample.split,
      taskClass: sample.taskClass,
      referenceWords: referenceTokens.length,
      referenceCharacters: referenceCharacters.length,
      word,
      character: { errors: characterErrors },
      exactMatch: word.errors === 0 && characterErrors === 0,
      abstained: hypothesisTokens.length === 0,
      latencyMs: prediction.latencyMs,
      peakMemoryMb: prediction.peakMemoryMb,
      criticalSpans
    });
  }

  const expectedPredictions = manifest.samples.length * manifest.models.length;
  if (seen.size !== expectedPredictions) {
    addIssue(predictionIssues, "PREDICTION_COVERAGE_INCOMPLETE", "predictions", "Expected exactly one prediction for every model/sample pair");
  }
  const issues = [...audioIssues, ...predictionIssues];
  if (issues.length) return { status: "BLOCKED", issues, report: null };

  const models = manifest.models.map(model => {
    const rows = rowsByModel.get(model.id);
    return {
      id: model.id,
      family: model.family,
      checkpoint: model.checkpoint,
      revision: model.revision,
      runtime: model.runtime,
      runtimeVersion: model.runtimeVersion,
      checkpointSha256: model.checkpointSha256,
      configurationSha256: model.configurationSha256,
      weightsLicenseStatus: model.weightsLicense.status,
      weightsLicenseIdentifier: model.weightsLicense.identifier ?? null,
      weightsLicenseTermsUrl: model.weightsLicense.termsUrl ?? null,
      overall: aggregate(rows),
      bySplit: groupRows(rows, row => row.split),
      byTaskClass: groupRows(rows, row => row.taskClass)
    };
  });

  const report = {
    schemaVersion: HPSIE_ASR_REPORT_SCHEMA,
    benchmarkId: manifest.benchmarkId,
    createdAt: new Date().toISOString(),
    classification: manifest.classification,
    patientDataIncluded: false,
    networkAccessUsedByScorer: false,
    inferenceNetworkUse: "NOT_ATTESTED_BY_SCORER",
    modelCheckpointHashesVerifiedByScorer: false,
    dataset: {
      id: manifest.dataset.id,
      version: manifest.dataset.version,
      sourceUrl: manifest.dataset.sourceUrl,
      releaseManifestSha256: manifest.dataset.releaseManifestSha256 ?? null,
      licenceIdentifier: manifest.dataset.license.identifier ?? null,
      licenceStatus: manifest.dataset.license.status,
      licenceTermsUrl: manifest.dataset.license.termsUrl ?? null,
      licenceEvidenceUrl: manifest.dataset.license.evidenceUrl ?? null
    },
    manifestSha256: createHash("sha256").update(manifestBytes).digest("hex"),
    predictionsSha256: createHash("sha256").update(predictionBytes).digest("hex"),
    sampleCount: manifest.samples.length,
    modelCount: manifest.models.length,
    splitPolicy: manifest.splitPolicy.kind,
    normalization: "NFKC; es-MX lowercase; Unicode punctuation removal; whitespace collapse; accents preserved",
    metrics: ["WER", "CER", "substitutions", "deletions", "insertions", "critical-span preservation", "exact match", "abstention", "median/p95 latency", "peak memory"],
    models
  };
  return { status: "PASSED", issues: [], report };
}
