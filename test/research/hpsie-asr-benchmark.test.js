import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import os from "node:os";
import path from "node:path";
import {
  parseHpsiePredictionJsonl,
  scoreHpsieAsrBenchmark,
  validateHpsieAsrBenchmark
} from "../../src/research/hpsie-asr-benchmark.js";

const sha256 = value => createHash("sha256").update(value).digest("hex");

async function makeFixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "medflow-hpsie-benchmark-"));
  const audioRoot = path.join(root, "audio");
  await mkdir(audioRoot, { recursive: true });

  const createSyntheticPcmWav = seed => {
    const header = Buffer.alloc(48);
    const sampleRate = 8000;
    const dataBytes = 4;
    header.write("RIFF", 0, "ascii");
    header.writeUInt32LE(36 + dataBytes, 4);
    header.write("WAVE", 8, "ascii");
    header.write("fmt ", 12, "ascii");
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(sampleRate * 2, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write("data", 36, "ascii");
    header.writeUInt32LE(dataBytes, 40);
    header.writeInt16LE(seed, 44);
    header.writeInt16LE(-seed, 46);
    return header;
  };
  const firstAudio = createSyntheticPcmWav(120);
  const secondAudio = createSyntheticPcmWav(240);
  await writeFile(path.join(audioRoot, "one.wav"), firstAudio);
  await writeFile(path.join(audioRoot, "two.wav"), secondAudio);

  const manifest = {
    schemaVersion: "medflow.hpsie-asr-benchmark.v1",
    benchmarkId: "es-mx-synthetic-regression-v1",
    classification: "SYNTHETIC_ONLY",
    patientDataIncluded: false,
    networkAccessAllowed: false,
    dataset: {
      id: "medflow-synthetic-roleplay-fixtures",
      version: "1.0.0",
      sourceUrl: "urn:medflow:synthetic-fixture",
      license: { status: "NOT_APPLICABLE" }
    },
    splitPolicy: {
      kind: "SPEAKER_DISJOINT",
      seed: "synthetic-speaker-split-v1"
    },
    models: [
      {
        id: "whisper-local",
        family: "whisper",
        checkpoint: "whisper-multilingual-fixture",
        revision: "sha-pinned-fixture-1",
        runtime: "faster-whisper",
        runtimeVersion: "fixture-1",
        checkpointSha256: "a".repeat(64),
        configurationSha256: "b".repeat(64),
        weightsLicense: { status: "NOT_APPLICABLE" }
      },
      {
        id: "qwen-local",
        family: "qwen3_asr",
        checkpoint: "qwen3-asr-0.6b-fixture",
        revision: "sha-pinned-fixture-1",
        runtime: "local-qwen-adapter",
        runtimeVersion: "fixture-1",
        checkpointSha256: "c".repeat(64),
        configurationSha256: "d".repeat(64),
        weightsLicense: { status: "NOT_APPLICABLE" }
      }
    ],
    samples: [
      {
        id: "sample-one",
        split: "development",
        locale: "es-MX",
        taskClass: "synthetic_dialogue",
        speakerGroupId: "sg_aaaaaaaaaaaaaaaa",
        audio: {
          path: "one.wav",
          mediaType: "audio/wav",
          bytes: firstAudio.length,
          sha256: sha256(firstAudio)
        },
        reference: "No administrar 5 mg de warfarina.",
        riskTags: ["negation", "dose", "medication"],
        criticalSpans: [
          { tag: "negation", text: "No administrar" },
          { tag: "dose", text: "5 mg" },
          { tag: "medication", text: "warfarina" }
        ]
      },
      {
        id: "sample-two",
        split: "test",
        locale: "es-MX",
        taskClass: "synthetic_stress",
        speakerGroupId: "sg_bbbbbbbbbbbbbbbb",
        audio: {
          path: "two.wav",
          mediaType: "audio/wav",
          bytes: secondAudio.length,
          sha256: sha256(secondAudio)
        },
        reference: "Paciente niega tos nocturna.",
        riskTags: ["negation", "temporality"],
        criticalSpans: [
          { tag: "negation", text: "niega" },
          { tag: "temporality", text: "nocturna" }
        ]
      }
    ]
  };

  const predictions = [
    { modelId: "whisper-local", sampleId: "sample-one", hypothesis: "No administrar 5 mg de warfarina.", latencyMs: 320, peakMemoryMb: 850 },
    { modelId: "whisper-local", sampleId: "sample-two", hypothesis: "Paciente niega tos nocturna.", latencyMs: 290, peakMemoryMb: 840 },
    { modelId: "qwen-local", sampleId: "sample-one", hypothesis: "Administrar 5 mg de warfarina.", latencyMs: 210, peakMemoryMb: 610 },
    { modelId: "qwen-local", sampleId: "sample-two", hypothesis: "Paciente niega tos nocturna.", latencyMs: 205, peakMemoryMb: 615 }
  ];

  return {
    root,
    audioRoot,
    manifest,
    predictions,
    cleanup: () => rm(root, { recursive: true, force: true })
  };
}



test("benchmark enforces a deterministic total alignment-work budget", async () => {
  const fixture = await makeFixture();
  try {
    const moduleSource = await readFile(
      new URL("../../src/research/hpsie-asr-benchmark.js", import.meta.url),
      "utf8"
    );
    assert.match(moduleSource, /MAX_ALIGNMENT_CELLS = 10_000_000/);
    assert.match(moduleSource, /BENCHMARK_COMPUTE_BUDGET_EXCEEDED/);
    assert.ok(fixture.manifest.samples.length <= 50000);
  } finally {
    await fixture.cleanup();
  }
});


test("benchmark blocks total word-plus-character alignment work above the fixed budget", async () => {
  const fixture = await makeFixture();
  try {
    const longReference = Array(2048).fill("a").join(" ");
    fixture.manifest.samples[0].reference = longReference;
    fixture.manifest.samples[1].reference = longReference;
    delete fixture.manifest.samples[0].criticalSpans;
    delete fixture.manifest.samples[1].criticalSpans;
    const predictions = fixture.predictions.map(prediction => ({
      ...prediction,
      hypothesis: longReference
    }));
    const result = await scoreHpsieAsrBenchmark({
      manifest: fixture.manifest,
      predictions,
      audioRoot: fixture.audioRoot
    });
    assert.equal(result.status, "BLOCKED");
    assert.ok(result.issues.some(issue => issue.code === "BENCHMARK_COMPUTE_BUDGET_EXCEEDED"));
  } finally {
    await fixture.cleanup();
  }
});

test("benchmark manifest and prediction JSON Schemas accept the synthetic protocol fixture", async () => {
  const fixture = await makeFixture();
  try {
    const manifestSchema = JSON.parse(await readFile(
      new URL("../../contracts/research/hpsie-asr-benchmark.v1.schema.json", import.meta.url),
      "utf8"
    ));
    const predictionSchema = JSON.parse(await readFile(
      new URL("../../contracts/research/hpsie-asr-prediction.v1.schema.json", import.meta.url),
      "utf8"
    ));
    const ajv = new Ajv2020({ allErrors: true, strict: true });
    addFormats(ajv);
    const validateManifest = ajv.compile(manifestSchema);
    const validatePrediction = ajv.compile(predictionSchema);
    assert.equal(validateManifest(fixture.manifest), true, JSON.stringify(validateManifest.errors));
    assert.equal(validatePrediction(fixture.predictions[0]), true, JSON.stringify(validatePrediction.errors));
    const publicManifest = structuredClone(fixture.manifest);
    publicManifest.classification = "PUBLIC_NON_PATIENT";
    publicManifest.dataset.sourceUrl = "https://example.org/corpus";
    publicManifest.dataset.releaseManifestSha256 = "9".repeat(64);
    publicManifest.dataset.license = {
      status: "VERIFIED",
      identifier: "CC0-1.0",
      termsUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
      evidenceUrl: "https://example.org/licence-evidence",
      verifiedAt: "2026-12-30T00:00:00.000Z"
    };
    for (const sample of publicManifest.samples) {
      sample.taskClass = "public_read";
      delete sample.riskTags;
      delete sample.criticalSpans;
    }
    // Synthetic model fixtures have no real weight licence and must fail the public-checkpoint gate.
    assert.equal(validateManifest(publicManifest), false);
    const invalid = structuredClone(fixture.manifest);
    invalid.patientDataIncluded = true;
    assert.equal(validateManifest(invalid), false);
    const syntheticLicenceLeak = structuredClone(fixture.manifest);
    syntheticLicenceLeak.dataset.license.identifier = "CC0-1.0";
    assert.equal(validateManifest(syntheticLicenceLeak), false);
    const syntheticWeightLicenceLeak = structuredClone(fixture.manifest);
    syntheticWeightLicenceLeak.models[0].weightsLicense.identifier = "MIT";
    assert.equal(validateManifest(syntheticWeightLicenceLeak), false);
  } finally {
    await fixture.cleanup();
  }
});

test("HPSIE benchmark scores independent model families without exposing transcript text", async () => {
  const fixture = await makeFixture();
  try {
    const result = await scoreHpsieAsrBenchmark({
      manifest: fixture.manifest,
      predictions: fixture.predictions,
      audioRoot: fixture.audioRoot
    });
    assert.equal(result.status, "PASSED");
    assert.equal(result.report.sampleCount, 2);
    assert.equal(result.report.modelCount, 2);
    const whisper = result.report.models.find(model => model.id === "whisper-local");
    const qwen = result.report.models.find(model => model.id === "qwen-local");
    assert.equal(whisper.overall.wer, 0);
    assert.ok(qwen.overall.wer > whisper.overall.wer);
    assert.equal(whisper.overall.criticalSpans.negation.preserved, 2);
    assert.equal(qwen.overall.criticalSpans.negation.missed, 1);
    assert.equal(whisper.overall.medianLatencyMs, 305);
    assert.equal(qwen.overall.p95LatencyMs, 210);
    const reportText = JSON.stringify(result.report);
    assert.equal(reportText.includes("No administrar 5 mg de warfarina"), false);
    assert.equal(reportText.includes("Paciente niega tos nocturna"), false);
    assert.equal(result.report.patientDataIncluded, false);
    assert.equal(result.report.networkAccessUsedByScorer, false);
    assert.equal(result.report.inferenceNetworkUse, "NOT_ATTESTED_BY_SCORER");
  } finally {
    await fixture.cleanup();
  }
});

test("public non-patient datasets require package-specific verified licence evidence", () => {
  const manifest = {
    schemaVersion: "medflow.hpsie-asr-benchmark.v1",
    benchmarkId: "public-esmx",
    classification: "PUBLIC_NON_PATIENT",
    patientDataIncluded: false,
    networkAccessAllowed: false,
    dataset: {
      id: "common-voice-es-mx",
      version: "26.0",
      sourceUrl: "https://commonvoice.mozilla.org/",
      releaseManifestSha256: "9".repeat(64),
      license: {
        status: "VERIFIED",
        identifier: "CC0-1.0",
        termsUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
        evidenceUrl: "https://mozilladatacollective.com/",
        verifiedAt: "2026-12-30T00:00:00.000Z"
      }
    },
    splitPolicy: { kind: "SPEAKER_DISJOINT", seed: "seed-v1" },
    models: [
      { id: "whisper", family: "whisper", checkpoint: "w", revision: "1", runtime: "r", runtimeVersion: "1", checkpointSha256: "a".repeat(64), configurationSha256: "b".repeat(64), weightsLicense: { status: "NOT_APPLICABLE" } },
      { id: "qwen", family: "qwen3_asr", checkpoint: "q", revision: "1", runtime: "r", runtimeVersion: "1", checkpointSha256: "c".repeat(64), configurationSha256: "d".repeat(64), weightsLicense: { status: "NOT_APPLICABLE" } }
    ],
    samples: [
      { id: "one", split: "development", locale: "es-MX", taskClass: "public_read", speakerGroupId: "sg_1111111111111111", audio: { path: "one.wav", mediaType: "audio/wav", bytes: 1, sha256: "e".repeat(64) }, reference: "Hola." },
      { id: "two", split: "test", locale: "es-MX", taskClass: "public_read", speakerGroupId: "sg_2222222222222222", audio: { path: "two.wav", mediaType: "audio/wav", bytes: 1, sha256: "f".repeat(64) }, reference: "Buenos días." }
    ]
  };
  // These are schema fixtures only; no real checkpoint weights or licence claims are used.
  const blocked = validateHpsieAsrBenchmark(manifest);
  assert.equal(blocked.valid, false);
  assert.ok(blocked.issues.some(issue => issue.code === "MODEL_WEIGHTS_LICENSE_UNVERIFIED"));
  manifest.dataset.license.status = "UNVERIFIED";
  const datasetBlocked = validateHpsieAsrBenchmark(manifest);
  assert.equal(datasetBlocked.valid, false);
  assert.ok(datasetBlocked.issues.some(issue => issue.code === "DATASET_LICENSE_UNVERIFIED"));
});

test("benchmark blocks patient data, online execution policy and cross-split speaker leakage", () => {
  const base = {
    schemaVersion: "medflow.hpsie-asr-benchmark.v1",
    benchmarkId: "synthetic-v1",
    classification: "SYNTHETIC_ONLY",
    patientDataIncluded: false,
    networkAccessAllowed: false,
    dataset: { id: "synthetic", version: "1", sourceUrl: "urn:medflow:synthetic", license: { status: "NOT_APPLICABLE" } },
    splitPolicy: { kind: "SPEAKER_DISJOINT", seed: "v1" },
    models: [
      { id: "w", family: "whisper", checkpoint: "w", revision: "1", runtime: "r", runtimeVersion: "1", checkpointSha256: "a".repeat(64), configurationSha256: "b".repeat(64), weightsLicense: { status: "NOT_APPLICABLE" } },
      { id: "q", family: "qwen3_asr", checkpoint: "q", revision: "1", runtime: "r", runtimeVersion: "1", checkpointSha256: "c".repeat(64), configurationSha256: "d".repeat(64), weightsLicense: { status: "NOT_APPLICABLE" } }
    ],
    samples: [
      { id: "one", split: "development", locale: "es-MX", taskClass: "synthetic_dialogue", speakerGroupId: "sg_aaaaaaaaaaaaaaaa", audio: { path: "one.wav", mediaType: "audio/wav", bytes: 1, sha256: "e".repeat(64) }, reference: "Hola." },
      { id: "two", split: "test", locale: "es-MX", taskClass: "synthetic_dialogue", speakerGroupId: "sg_aaaaaaaaaaaaaaaa", audio: { path: "two.wav", mediaType: "audio/wav", bytes: 1, sha256: "f".repeat(64) }, reference: "Adiós." }
    ]
  };
  const leakage = validateHpsieAsrBenchmark(base);
  assert.ok(leakage.issues.some(issue => issue.code === "SPEAKER_SPLIT_LEAKAGE"));

  base.samples[1].speakerGroupId = "speaker-two";
  base.patientDataIncluded = true;
  base.networkAccessAllowed = true;
  const prohibited = validateHpsieAsrBenchmark(base);
  assert.ok(prohibited.issues.some(issue => issue.code === "PATIENT_DATA_PROHIBITED"));
  assert.ok(prohibited.issues.some(issue => issue.code === "NETWORK_ACCESS_PROHIBITED"));
});

test("benchmark rejects same-family runtime variants as false model independence", async () => {
  const fixture = await makeFixture();
  try {
    fixture.manifest.models[1].family = "whisper";
    const result = validateHpsieAsrBenchmark(fixture.manifest);
    assert.ok(result.issues.some(issue => issue.code === "INDEPENDENT_MODEL_FAMILIES_REQUIRED"));
  } finally {
    await fixture.cleanup();
  }
});

test("benchmark blocks audio hash mismatch and path traversal", async () => {
  const fixture = await makeFixture();
  try {
    fixture.manifest.samples[0].audio.sha256 = "0".repeat(64);
    let result = await scoreHpsieAsrBenchmark({
      manifest: fixture.manifest,
      predictions: fixture.predictions,
      audioRoot: fixture.audioRoot
    });
    assert.equal(result.status, "BLOCKED");
    assert.ok(result.issues.some(issue => issue.code === "AUDIO_HASH_MISMATCH"));

    fixture.manifest.samples[0].audio.path = "../outside.wav";
    result = await scoreHpsieAsrBenchmark({
      manifest: fixture.manifest,
      predictions: fixture.predictions,
      audioRoot: fixture.audioRoot
    });
    assert.equal(result.status, "BLOCKED");
    assert.ok(result.issues.some(issue => issue.code === "AUDIO_PATH_TRAVERSAL"));
  } finally {
    await fixture.cleanup();
  }
});

test("benchmark requires exact prediction coverage and rejects duplicates", async () => {
  const fixture = await makeFixture();
  try {
    const missing = fixture.predictions.slice(0, -1);
    let result = await scoreHpsieAsrBenchmark({
      manifest: fixture.manifest,
      predictions: missing,
      audioRoot: fixture.audioRoot
    });
    assert.equal(result.status, "BLOCKED");
    assert.ok(result.issues.some(issue => issue.code === "PREDICTION_COVERAGE_INCOMPLETE"));

    const duplicated = [...fixture.predictions, fixture.predictions[0]];
    result = await scoreHpsieAsrBenchmark({
      manifest: fixture.manifest,
      predictions: duplicated,
      audioRoot: fixture.audioRoot
    });
    assert.equal(result.status, "BLOCKED");
    assert.ok(result.issues.some(issue => issue.code === "PREDICTION_DUPLICATE"));
  } finally {
    await fixture.cleanup();
  }
});

test("JSONL prediction parser blocks malformed rows without echoing transcript data", () => {
  const parsed = parseHpsiePredictionJsonl(
    '{"modelId":"w","sampleId":"s1","hypothesis":"texto de prueba"}\n{malformed'
  );
  assert.equal(parsed.predictions.length, 1);
  assert.equal(parsed.issues.length, 1);
  assert.equal(parsed.issues[0].code, "PREDICTION_JSON_INVALID");
  assert.equal(JSON.stringify(parsed.issues).includes("texto de prueba"), false);
});

test("benchmark prohibits duplicate audio content across samples", () => {
  const manifest = {
    schemaVersion: "medflow.hpsie-asr-benchmark.v1",
    benchmarkId: "synthetic-v1",
    classification: "SYNTHETIC_ONLY",
    patientDataIncluded: false,
    networkAccessAllowed: false,
    dataset: { id: "synthetic", version: "1", sourceUrl: "urn:medflow:synthetic", license: { status: "NOT_APPLICABLE" } },
    splitPolicy: { kind: "SPEAKER_DISJOINT", seed: "v1" },
    models: [
      { id: "w", family: "whisper", checkpoint: "w", revision: "1", runtime: "r", runtimeVersion: "1", checkpointSha256: "a".repeat(64), configurationSha256: "b".repeat(64), weightsLicense: { status: "NOT_APPLICABLE" } },
      { id: "q", family: "qwen3_asr", checkpoint: "q", revision: "1", runtime: "r", runtimeVersion: "1", checkpointSha256: "c".repeat(64), configurationSha256: "d".repeat(64), weightsLicense: { status: "NOT_APPLICABLE" } }
    ],
    samples: [
      { id: "one", split: "development", locale: "es-MX", taskClass: "synthetic_dialogue", speakerGroupId: "sg_aaaaaaaaaaaaaaaa", audio: { path: "one.wav", mediaType: "audio/wav", bytes: 1, sha256: "e".repeat(64) }, reference: "Hola." },
      { id: "two", split: "test", locale: "es-MX", taskClass: "synthetic_dialogue", speakerGroupId: "sg_bbbbbbbbbbbbbbbb", audio: { path: "two.wav", mediaType: "audio/wav", bytes: 1, sha256: "e".repeat(64) }, reference: "Adiós." }
    ]
  };
  const result = validateHpsieAsrBenchmark(manifest);
  assert.ok(result.issues.some(issue => issue.code === "AUDIO_DUPLICATE_HASH"));
});

test("benchmark rejects declared audio media type that does not match local bytes", async () => {
  const fixture = await makeFixture();
  try {
    fixture.manifest.samples[0].audio.mediaType = "audio/flac";
    const result = await scoreHpsieAsrBenchmark({
      manifest: fixture.manifest,
      predictions: fixture.predictions,
      audioRoot: fixture.audioRoot
    });
    assert.equal(result.status, "BLOCKED");
    assert.ok(result.issues.some(issue => issue.code === "AUDIO_MEDIA_SIGNATURE_MISMATCH"));
  } finally {
    await fixture.cleanup();
  }
});

test("benchmark rejects arbitrary prediction or sample fields that could carry PHI", async () => {
  const fixture = await makeFixture();
  try {
    const predictionWithExtra = [...fixture.predictions];
    predictionWithExtra[0] = { ...predictionWithExtra[0], patientName: "Synthetic Person" };
    let result = await scoreHpsieAsrBenchmark({
      manifest: fixture.manifest,
      predictions: predictionWithExtra,
      audioRoot: fixture.audioRoot
    });
    assert.equal(result.status, "BLOCKED");
    assert.ok(result.issues.some(issue => issue.code === "UNSUPPORTED_PROPERTY" && issue.path.includes("patientName")));

    const sampleWithExtra = structuredClone(fixture.manifest);
    sampleWithExtra.samples[0].patientId = "SYN-001";
    result = await scoreHpsieAsrBenchmark({
      manifest: sampleWithExtra,
      predictions: fixture.predictions,
      audioRoot: fixture.audioRoot
    });
    assert.equal(result.status, "BLOCKED");
    assert.ok(result.issues.some(issue => issue.code === "UNSUPPORTED_PROPERTY" && issue.path.includes("patientId")));
  } finally {
    await fixture.cleanup();
  }
});

test("benchmark requires opaque speaker group tokens", async () => {
  const fixture = await makeFixture();
  try {
    fixture.manifest.samples[0].speakerGroupId = "John Doe";
    const result = validateHpsieAsrBenchmark(fixture.manifest);
    assert.ok(result.issues.some(issue => issue.code === "OPAQUE_SPEAKER_GROUP_REQUIRED"));
  } finally {
    await fixture.cleanup();
  }
});

test("benchmark rejects personal-looking identifiers and signed source URLs", async () => {
  const fixture = await makeFixture();
  try {
    fixture.manifest.classification = "PUBLIC_NON_PATIENT";
    fixture.manifest.dataset.id = "John Doe";
    fixture.manifest.dataset.sourceUrl = "https://example.org/corpus?access_token=secret";
    fixture.manifest.dataset.releaseManifestSha256 = "9".repeat(64);
    fixture.manifest.dataset.license = {
      status: "VERIFIED",
      identifier: "CC0-1.0",
      termsUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
      evidenceUrl: "https://example.org/licence-evidence",
      verifiedAt: "2026-12-30T00:00:00.000Z"
    };
    for (const sample of fixture.manifest.samples) {
      sample.taskClass = "public_read";
      delete sample.riskTags;
      delete sample.criticalSpans;
    }
    const result = validateHpsieAsrBenchmark(fixture.manifest);
    assert.ok(result.issues.some(issue => issue.code === "UNSAFE_IDENTIFIER" && issue.path === "dataset.id"));
    assert.ok(result.issues.some(issue => issue.code === "HTTPS_URL_REQUIRED" && issue.path === "dataset.sourceUrl"));
  } finally {
    await fixture.cleanup();
  }
});

test("synthetic fixture manifests do not claim real checkpoint weight licences", async () => {
  const fixture = await makeFixture();
  try {
    assert.equal(validateHpsieAsrBenchmark(fixture.manifest).valid, true);
    fixture.manifest.models[0].weightsLicense = {
      status: "VERIFIED",
      identifier: "MIT",
      termsUrl: "https://opensource.org/license/mit/",
      evidenceUrl: "https://github.com/openai/whisper"
    };
    const result = validateHpsieAsrBenchmark(fixture.manifest);
    assert.ok(result.issues.some(issue => issue.code === "SYNTHETIC_WEIGHTS_LICENSE_MUST_BE_NOT_APPLICABLE"));
  } finally {
    await fixture.cleanup();
  }
});

test("first-phase benchmark rejects unregistered family aliases that could hide runtime variants", async () => {
  const fixture = await makeFixture();
  try {
    fixture.manifest.models[0].family = "faster_whisper";
    const result = validateHpsieAsrBenchmark(fixture.manifest);
    assert.ok(result.issues.some(issue => issue.code === "MODEL_FAMILY_NOT_REGISTERED"));
  } finally {
    await fixture.cleanup();
  }
});

test("benchmark rejects symlinked audio path components and symlinked roots", async () => {
  const fixture = await makeFixture();
  try {
    const linkedDirectory = path.join(fixture.audioRoot, "linked");
    await symlink(fixture.audioRoot, linkedDirectory, "dir");
    fixture.manifest.samples[0].audio.path = "linked/one.wav";
    let result = await scoreHpsieAsrBenchmark({
      manifest: fixture.manifest,
      predictions: fixture.predictions,
      audioRoot: fixture.audioRoot
    });
    assert.equal(result.status, "BLOCKED");
    assert.ok(result.issues.some(issue => issue.code === "AUDIO_SYMLINK_PROHIBITED"));

    const rootLink = path.join(fixture.root, "audio-link");
    await symlink(fixture.audioRoot, rootLink, "dir");
    fixture.manifest.samples[0].audio.path = "one.wav";
    result = await scoreHpsieAsrBenchmark({
      manifest: fixture.manifest,
      predictions: fixture.predictions,
      audioRoot: rootLink
    });
    assert.equal(result.status, "BLOCKED");
    assert.ok(result.issues.some(issue => issue.code === "AUDIO_ROOT_SYMLINK_PROHIBITED"));
  } finally {
    await fixture.cleanup();
  }
});

test("benchmark rejects local filesystem paths disguised as model checkpoint identifiers", async () => {
  const fixture = await makeFixture();
  try {
    fixture.manifest.models[0].checkpoint = "/home/user/model.bin";
    const result = validateHpsieAsrBenchmark(fixture.manifest);
    assert.ok(result.issues.some(issue => issue.code === "UNSAFE_IDENTIFIER" && issue.path === "models[0].checkpoint"));
  } finally {
    await fixture.cleanup();
  }
});

test("synthetic manifests cannot carry third-party dataset or checkpoint licence evidence", async () => {
  const fixture = await makeFixture();
  try {
    fixture.manifest.dataset.license.identifier = "CC0-1.0";
    let result = validateHpsieAsrBenchmark(fixture.manifest);
    assert.ok(result.issues.some(issue => issue.code === "SYNTHETIC_LICENSE_STATUS_INVALID"));
    delete fixture.manifest.dataset.license.identifier;

    fixture.manifest.models[0].weightsLicense.identifier = "MIT";
    result = validateHpsieAsrBenchmark(fixture.manifest);
    assert.ok(result.issues.some(issue => issue.code === "SYNTHETIC_WEIGHTS_LICENSE_MUST_BE_NOT_APPLICABLE"));
  } finally {
    await fixture.cleanup();
  }
});
