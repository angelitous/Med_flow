# HPSIE — reproducible offline Mexican-Spanish ASR benchmark

- **Status:** research-only engineering protocol; not clinical validation
- **Protocol version:** `medflow.hpsie-asr-benchmark.v1`
- **Owner:** MEDFLOW HPSIE engineering
- **Related:** PR #123 (HPSIE foundation), PR #124 (ADR-060), Issue #36
- **Scope:** deterministic scoring of locally generated ASR predictions against a speaker-disjoint, licence-verified, non-patient Mexican-Spanish corpus

## 1. Purpose and non-goals

This harness makes an ASR comparison reproducible before a clinical team is available. It can score model predictions already produced by separately executed local adapters. It does not load models, execute Python, download checkpoints, download corpora, record audio, call inference APIs or access a hospital environment.

**The scorer itself uses only Node.js standard-library modules.** It validates a JSON manifest, verifies each referenced audio file against byte count and SHA-256, parses JSONL predictions, computes metrics and emits a transcript-free report.

It does not prove that an external model adapter was offline. The output says `inferenceNetworkUse = NOT_ATTESTED_BY_SCORER`; the adapter run must be independently isolated from network access. Do not reinterpret `networkAccessAllowed: false` in the manifest as a cryptographic attestation.

Explicitly out of scope:
- training or fine-tuning model weights;
- real patient or staff audio, PHI, clinical recordings, microphone access;
- audio ingestion into MEDFLOW Capture, migration 0055, object-store custody or HTTP endpoints;
- clinical note creation, transcript promotion, diagnosis, orders, signatures or clinical write-back;
- speaker identity, clinician/patient-role inference or biometric identification;
- claims of clinical accuracy, safety or Mexican-hospital readiness.

## 2. Repository files

| Path | Purpose |
|---|---|
| `src/research/hpsie-asr-benchmark.js` | Validation, local audio hash verification, WER/CER and grouped scoring |
| `scripts/hpsie-asr-benchmark-score.mjs` | CLI scorer |
| `contracts/research/hpsie-asr-benchmark.v1.schema.json` | Benchmark manifest JSON Schema |
| `contracts/research/hpsie-asr-prediction.v1.schema.json` | Prediction JSONL row JSON Schema |
| `test/research/hpsie-asr-benchmark.test.js` | Synthetic-only regression fixtures |
| `docs/research/hpsie-stage3-literature-and-open-source-landscape-20261230.md` | Literature, repositories, licences and dataset landscape |

No corpus audio, model checkpoints, participant identifiers or prediction outputs are committed to Git.

## 3. Comparison design

First comparison:
1. **Whisper multilingual** — one exact frozen checkpoint/revision, runtime and decoding configuration.
2. **Qwen3-ASR-0.6B** — a second, independent model family and exact frozen checkpoint/revision.

Do not count faster-whisper, whisper.cpp or WhisperX as independent recognizer families: they are runtime/segmentation/alignment alternatives using Whisper. A third ASR family is not justified until error analysis identifies a specific gap.

Optional separately evaluated components:
- VAD (e.g. Silero) for region proposals, with low-volume false-rejection tests;
- diarization (e.g. pyannote/diart) only if a defined multi-speaker task requires it;
- forced alignment (e.g. WhisperX) only for timing/review navigation. Alignment is not proof that a transcript is correct.

Every model record pins:
- model family, checkpoint name and exact revision;
- checkpoint artifact SHA-256;
- inference runtime and version;
- configuration SHA-256, including decoding settings;
- exact checkpoint weights licence, terms URL and evidence URL.

Repository source-code licence does not establish model-weight licence. Each checkpoint requires its own model-card/terms review. No weights are downloaded in CI.
For `SYNTHETIC_ONLY` fixtures there are no actual model weights, so `weightsLicense.status` must be `NOT_APPLICABLE`; a source-code licence (e.g. the Whisper repository's MIT licence) must never be copied into a checkpoint-weight claim. For `PUBLIC_NON_PATIENT` benchmark runs, each exact model checkpoint must have its own `VERIFIED` weight-licence identifier and evidence. The first-phase model-family registry accepts only `whisper` and `qwen3_asr`; runtimes such as `faster-whisper` or `whisper.cpp` are not model families.


## 4. Dataset manifest

Manifest schema: `contracts/research/hpsie-asr-benchmark.v1.schema.json`.

Top-level invariants:
- `classification` is `PUBLIC_NON_PATIENT` or `SYNTHETIC_ONLY`;
- `patientDataIncluded` is exactly `false`;
- `networkAccessAllowed` is exactly `false`;
- dataset ID, exact release/version and package-specific licence evidence are mandatory;
- at least two distinct model families are present;
- locale is `es-MX`;
- partitions are `development` and `test`, speaker-disjoint;
- the same opaque speaker-group token cannot occur in both splits;
- duplicate audio SHA-256 or duplicate path is rejected;
- each sample pins relative path, media type, byte size and SHA-256;
- per-audio bound is 50 MiB; this is a benchmark input bound, not authorization for Capture ingestion;
- clinical-risk labels and critical spans are allowed only in `SYNTHETIC_ONLY` manifests.

Use opaque locally keyed speaker-group tokens. Do not include names, source platform user IDs, email addresses, account IDs or speaker-reidentification mappings in the manifest. Keep any local mapping and salt outside Git and the report.

Public-data license status must be `VERIFIED` with:
- exact licence identifier;
- HTTPS terms URL;
- HTTPS evidence URL for the exact package/version;
- ISO-compatible verification timestamp.

For a synthetic fixture dataset, use `NOT_APPLICABLE`; do not claim a third-party corpus licence.

### Public corpus strata

The first proposed public comparison uses separate, non-combined dataset strata:
- CIEMPIESS distribution chosen explicitly from its UNAM download route or LDC package; do not treat their access terms as interchangeable;
- Common Voice es-MX read/scripted speech;
- MEDMEX only if its paid agreement and permitted use are separately cleared.

Do not combine these into one “Mexican Spanish” headline WER. Read speech, radio conversation and clinical role-play are different task populations.

## 5. Predictions file

Predictions are UTF-8 JSON Lines. One row per `modelId` + `sampleId`:

```json
{"modelId":"whisper-local","sampleId":"clip-0001","hypothesis":"Buenos días, ¿cómo se encuentra?","latencyMs":431.2,"peakMemoryMb":920}
{"modelId":"qwen-local","sampleId":"clip-0001","hypothesis":"Buenos días, cómo se encuentra","latencyMs":288.4,"peakMemoryMb":730}
```

Rules:
- exactly one prediction for every model/sample pair;
- duplicates, unknown IDs or missing pairs block the run;
- hypothesis may be empty to represent an abstention;
- transcripts are never copied into the result report;
- adapter output must retain its own exact model/runtime/config provenance outside this scorer, and the prediction file must be SHA-pinned in the report.

## 6. Run

After downloading data through its official route, verifying the exact package licence and hashes, and generating predictions using locally installed models in a network-isolated environment:

```bash
node scripts/hpsie-asr-benchmark-score.mjs \
  --manifest=/absolute/path/benchmark.json \
  --predictions=/absolute/path/predictions.jsonl \
  --audio-root=/absolute/path/audio \
  --output=/absolute/path/results/report.json
```

The scorer:
1. validates the manifest and model/dataset licence metadata;
2. checks that audio paths are relative and do not traverse or follow symlinks outside the selected corpus root;
3. verifies regular-file status, byte count and SHA-256 for every sample;
4. parses the bounded JSONL predictions;
5. requires complete, unique model/sample coverage;
6. computes metrics without printing transcripts;
7. writes the report atomically with owner-only permissions.

No HTTP, SDK, subprocess, shell command, model runtime or dataset downloader is called by the scorer. Output must be outside the corpus audio root.

## 7. Metrics and normalization

Normalization is deterministic:
- Unicode NFKC;
- lower-case using the es-MX locale;
- punctuation removal;
- whitespace collapse;
- preserve Spanish diacritics (do not equate `si` with `sí`, or `el` with `él`).

Word Error Rate:
`WER = (substitutions + deletions + insertions) / reference_word_count`

Character Error Rate:
`CER = character_edit_distance / reference_character_count`

The report also includes:
- substitutions, deletions and insertions separately;
- exact-match and abstention rates;
- critical-span preservation counts by synthetic risk tag;
- grouped results by development/test split and task class;
- median and p95 latency when adapters provide latency values;
- maximum reported peak memory when adapters provide it.

A WER/CER result with zero reference tokens returns `null`, not zero. Do not compare a silence fixture as if it were ordinary speech. Critical spans are exact expected phrases in synthetic references; their preservation is reported as a stress metric, not a clinical safety estimate.

### Required stratification

Report each corpus and task class separately:
- `public_read`;
- `public_spontaneous`;
- `synthetic_dialogue`;
- `synthetic_stress`.

For synthetic role-play, annotate and evaluate:
- negation;
- medication names;
- dose, units, route and frequency;
- laterality;
- temporality;
- allergy;
- speaker turn/uncertainty;
- unsupported insertion and omission.

Synthetic role-play tests the software evaluation machinery. It is not evidence of clinical validity.

## 8. Interpretation and release gates

No single model winner is declared by aggregate WER. Compare:
- overall and split/domain WER/CER;
- insertion/deletion/substitution distribution;
- critical-span misses and unsupported additions;
- performance by supported speaker/accent stratum without attempting identity inference;
- latency and peak memory on the target hardware;
- reproducibility across the exact checkpoint/configuration.

A model with lower aggregate WER may still be worse on negation, drug names or numbers. Those failure modes must be visible and may require abstention or a human-review path.

Before any future clinical-data experiment, a separate protocol must define:
- lawful basis and institution permissions;
- ethics/privacy approval and retention;
- qualified clinical annotators and adjudication;
- clinically meaningful event taxonomy and inter-annotator agreement;
- sample-size/power rationale and a pre-registered analysis plan;
- subgroup fairness and external validation;
- acceptance thresholds and rollback/human-factors review.

No paper, public corpus, synthetic fixture or automated CI run replaces those requirements.

## 9. Security and privacy properties

- Public/non-patient or synthetic-only classification is explicit.
- Patient data and PHI are prohibited.
- Dataset/model acquisition is out of band and licence-checked.
- Network inference is not attested by the scorer; run adapters inside an independently network-disabled environment.
- Audio remains at a user-selected local path and is hashed, not copied or transmitted.
- Reports contain hashes, aggregate metrics, model identifiers and group metrics, but no reference or hypothesis text, filenames or speaker IDs.
- Symlinks, traversal, duplicate samples, changed bytes, oversize files, incomplete predictions and cross-split speaker leakage fail closed.
- No model, corpus or audio enters ordinary PR CI.

The synthetic CI tests generate temporary byte fixtures and do not contain real audio or speech transcripts.

## 10. Current limitations

- No Whisper or Qwen adapter is implemented by this scorer; adapters are separate local tools.
- The scorer cannot independently prove adapter network isolation or reported latency/memory authenticity.
- Dataset licence evidence is only as good as the exact package review entered by the operator.
- WER/CER do not measure clinical factuality, negation risk, speaker-role correctness or downstream note quality.
- The benchmark has not been run on real public corpus files or model weights yet; no performance results are claimed.
