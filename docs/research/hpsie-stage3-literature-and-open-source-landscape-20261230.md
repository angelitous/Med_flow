# HPSIE Stage 3 — literature and open-source landscape review

- **Review date:** 2026-12-30 (America/Mexico_City)
- **Repository:** `angelitous/Med_flow`
- **Related work:** PR #123 (HPSIE foundation), PR #124 (ADR-060), Issue #36 (Stage 3)
- **Review type:** targeted literature and repository review; **not** a systematic review, clinical validation, legal opinion or independent human sign-off
- **Status:** research-only; no ASR model selected for clinical use; no real-patient audio or PHI authorized

## 1. Executive decision

The absence of available in-person reviewers does not justify blocking all engineering work, but it also does not turn an author-side desk review into clinical, legal or security approval. The safe work that can proceed independently is:

1. maintain an evidence ledger and version-pinned repository inventory;
2. establish a reproducible, offline ASR/VAD/diarization benchmark using public or explicitly licensed non-clinical Mexican-Spanish resources;
3. build deterministic synthetic audio fixtures for the ingestion, parser, custody and failure paths;
4. measure the models on their intended task strata, including unsupported insertions, omissions, negation, medication/number/unit errors and speaker-attribution errors;
5. keep every output as an untrusted hypothesis and keep microphone capture, PHI, clinical writes and production activation disabled.

The work that **cannot** be completed by literature review alone includes an institution's lawful basis/notice decision, a clinically adjudicated acceptance threshold, approval of patient-facing recording workflows, and acceptance of residual clinical risk. These remain deployment blockers even if every software check is green.

**No model is selected by this review.** The first experiment should compare two distinct model families (Whisper multilingual and Qwen3-ASR), not count different runtimes of Whisper as independent ASR systems.

## 2. Evidence register — papers and technical research

Evidence grades used here:
- **Peer-reviewed synthesis:** maps multiple studies; conclusions inherit heterogeneity and study quality.
- **Peer-reviewed primary study:** methods/results apply only to the evaluated system, population, task and setting.
- **Preprint/technical report:** useful engineering evidence, not independent clinical efficacy evidence.
- **Official implementation documentation:** authoritative for the repository's documented interface; self-reported benchmarks are not independent validation.

### E-LIT-001 — Clinical ASR systematic review

**Ng et al. (2025). “Evaluating the Performance of Artificial Intelligence-Based Speech Recognition for Clinical Documentation: A Systematic Review.”** *BMC Medical Informatics and Decision Making*. DOI: [10.1186/s12911-025-03061-0](https://doi.org/10.1186/s12911-025-03061-0).

- MEDLINE, Embase and Cochrane search through 16 February 2025; study quality assessed with QUADAS-2; 29 studies included.
- Reported WER varied from 0.087 in controlled dictation to above 50% in conversational or multi-speaker settings; F1 ranged 0.416–0.856. The range is not one pooled estimate and must not be used as an expected MEDFLOW result.
- Heterogeneous tasks, systems and outcome definitions prevented a meaningful single pooled accuracy value. Specialized terminology and accented speech remained recurring weaknesses.
- **MEDFLOW implication:** benchmark dictation, interview, nursing assessment, handoff and multi-speaker conversation separately. WER alone is not a clinical acceptance criterion.

### E-LIT-002 — Clinical ASR scoping review

**Atiku, Owolanke & Olakotan (2026). “Assessing the Reliability, Accuracy, and Relevance of Artificial Intelligence Speech Recognition for Clinical Documentation: A Scoping Review.”** *Journal of Evaluation in Clinical Practice* 32(4), e70460. DOI: [10.1111/jep.70460](https://doi.org/10.1111/jep.70460).

- Four databases were searched for 2008–2025; 3,520 records were screened and 32 studies included.
- The review reports a wide accuracy range, with greater difficulty in conversational and emergency contexts; omissions, substitutions, short utterances and medication-name errors recur. Evidence linking transcription accuracy to patient safety or diagnostic outcomes remains sparse.
- **MEDFLOW implication:** no autonomous acceptance of transcript content. Preserve uncertainty and require human review before any clinical document is signed or promoted.

### E-LIT-003 — Prospective ambient-scribe error study in a non-English setting

**Alfsen, Berge & Holme (2026). “Clinician-Reported Major Errors during Deployment of an Ambient AI Scribe in Norwegian Outpatient Care: A Case Study.”** *NEJM AI* 4(1). DOI: [10.1056/AIcs2600962](https://doi.org/10.1056/AIcs2600962). Published 14 December 2026.

- Five-week prospective evaluation in outpatient oncology, psychiatry, otolaryngology and orthopedics: 28 clinicians, 578 eligible draft notes and 355 submitted post-encounter evaluations (61.4%).
- At least one major error was reported in 42/355 evaluated forms (11.8%; 95% CI 8.9–15.6). The speech-to-text transcript alone accounted for more reported error origins than the generated draft alone (45.2% vs 33.3%); factual errors were most common, followed by hallucinations/additions and omissions.
- Evaluation forms were incomplete relative to all generated notes; the study is not a Mexican-Spanish performance estimate.
- **MEDFLOW implication:** monitor the entire pipeline, not only the final note. Keep transcript-level provenance and evaluate ASR-originated versus downstream-generation errors separately.

### E-LIT-004 — Pragmatic prospective pilot of AI-generated clinical notes

**Taylor et al. (2026). “Quality of Clinical Notes Created by Ambient Listening Generative AI: Pragmatic Prospective Pilot Study.”** *JMIR Medical Informatics* 14, e86474. DOI: [10.2196/86474](https://doi.org/10.2196/86474).

- Thirty-one physicians generated 7,545 notes in a two-month pilot; physicians evaluated 356 notes (4.7%).
- Among the evaluated subset, omissions occurred in 18%, hallucinations in 11.5%, accidental inclusions in 9.3%, and bias in 1.1%. A small subset of notes had errors rated as potentially serious or imminent if left uncorrected.
- The evaluated subset is not the entire note population; these numbers are not expected rates for MEDFLOW.
- **MEDFLOW implication:** measure omissions, unsupported additions and residual error after review, not only word error rate or time saved.

### E-LIT-005 — Whisper hallucination harms

**Koenecke et al. (2024). “Careless Whisper: Speech-to-Text Hallucination Harms.”** arXiv:2402.08021. [Preprint](https://arxiv.org/abs/2402.08021).

- The authors report that roughly 1% of the Whisper transcriptions they studied contained entire hallucinated phrases or sentences; a thematic analysis found explicit harms in a portion of those hallucinations.
- The study also observed disproportionate hallucinations for speakers with aphasia and longer non-vocal intervals. Its prevalence is not a clinical-Spanish or MEDFLOW estimate.
- **MEDFLOW implication:** silence, low-volume speech, pauses and non-speech audio must be explicit negative test cases. Do not infer that fluent output was actually spoken.

### E-LIT-006 — Accent and gender variation in Spanish ASR

**Nacimiento-García, Díaz-Kaas-Nielsen & González-González (2024). “Gender and Accent Biases in AI-Based Tools for Spanish: A Comparative Study between Alexa and Whisper.”** *Applied Sciences* 14(11), 4734. DOI: [10.3390/app14114734](https://doi.org/10.3390/app14114734).

- Evaluates Alexa and Whisper on Spanish Common Voice material across accent and speaker groups.
- It is useful evidence that aggregate Spanish performance can obscure subgroup variation. It is not a clinical study and does not establish the error rate for Mexican hospital speech.
- **MEDFLOW implication:** report performance by available, ethically collected accent/speaker strata; do not infer es-MX clinical quality from a generic “Spanish” model label.

### E-LIT-007 — Whisper multilingual foundation model

**Radford et al. (2023). “Robust Speech Recognition via Large-Scale Weak Supervision.”** *Proceedings of the 40th International Conference on Machine Learning*, PMLR 202:28492–28518. [Paper](https://proceedings.mlr.press/v202/radford23a.html).

- Reports training at a scale of 680,000 hours of multilingual and multitask audio supervision and broad transfer to standard benchmarks.
- The scale and multilingual design make Whisper a useful baseline, not evidence of medical-domain or Mexican regional validity.
- **MEDFLOW implication:** keep Whisper as one benchmark family with a frozen model revision and decoding configuration.

### E-LIT-008 — WhisperX long-form transcription and alignment

**Bain et al. (2023). “WhisperX: Time-Accurate Speech Transcription of Long-Form Audio.”** *Interspeech 2023*. DOI: [10.21437/Interspeech.2023-78](https://doi.org/10.21437/Interspeech.2023-78).

- Combines voice activity detection, cut/merge segmentation, batched Whisper inference and external forced phoneme alignment; reports a 12-fold speedup in its evaluated setup.
- Forced alignment attaches timings to supplied text. It does not prove that the text is correct or recover a word that was not recognized.
- **MEDFLOW implication:** alignment is for review navigation/provenance, never a correctness or approval signal.

### E-LIT-009 — Qwen3-ASR technical report

**Shi et al. (2026). “Qwen3-ASR Technical Report.”** arXiv:2601.21337. [Paper](https://arxiv.org/abs/2601.21337).

- Describes 0.6B and 1.7B ASR models plus a separate forced aligner; the report states support for 30 languages and 22 Chinese dialects (52 language/dialect labels in total) and reports an accuracy/efficiency trade-off for 0.6B.
- Spanish appears in the supported-language list, but this is not evidence of Mexican medical vocabulary or regional-conversation performance.
- **MEDFLOW implication:** a second model family for offline comparison; pin the checkpoint, tokenizer, inference package and model licence separately. Do not download weights in normal PR CI.

## 3. Open-source repository landscape

The code licence and the model-weight licence/terms are separate questions. A repository's README is not proof that every model hosted elsewhere has the same licence or unrestricted use rights. The entries below are research candidates, not dependencies approved for MEDFLOW.

| Repository | What it provides | Licence / access observed | Recommended MEDFLOW role | Important limits |
|---|---|---|---|---|
| [openai/whisper](https://github.com/openai/whisper) | Multilingual encoder-decoder ASR, language identification and translation | Repository code/LICENSE: MIT; inspect the exact checkpoint/model card before redistribution | Baseline ASR family | General speech model; no es-MX clinical validation; long audio uses sliding-window inference |
| [QwenLM/Qwen3-ASR](https://github.com/QwenLM/Qwen3-ASR) | 0.6B/1.7B ASR, offline/streaming inference, separate forced aligner | Repository LICENSE: Apache-2.0; pin the exact model checkpoint and revision | Independent second ASR family for comparison | Spanish support does not equal Mexican clinical validation; model loading can download weights unless pre-staged |
| [SYSTRAN/faster-whisper](https://github.com/SYSTRAN/faster-whisper) | CTranslate2 implementation of Whisper inference with quantization | Repository LICENSE: MIT | Runtime/throughput alternative for the Whisper family | Not a separate ASR model family; README speed claims are self-reported benchmark claims |
| [ggml-org/whisper.cpp](https://github.com/ggml-org/whisper.cpp) | C/C++ local Whisper inference, CPU/GPU backends and quantization | Repository LICENSE: MIT | Lightweight on-prem/CPU deployment candidate | Still the Whisper model family; quantization/runtime changes need re-benchmarking |
| [m-bain/whisperX](https://github.com/m-bain/whisperX) | VAD, batched Whisper, forced alignment, optional diarization | Repository LICENSE: BSD-2-Clause; depends on several separately licensed packages/models | Evaluation tooling for timestamps and long-form segmentation | Not an independent ASR family; alignment does not verify transcript truth; pyannote models require separate access conditions |
| [pyannote/pyannote-audio](https://github.com/pyannote/pyannote-audio) | Speaker diarization and speaker segmentation pipelines | Repository code LICENSE: MIT; pretrained pipelines may be gated or separately licensed | Optional diarization benchmark if multi-speaker workflows justify it | Speaker labels are not identity/role attribution; verify offline use, model terms and telemetry settings |
| [juanmc2005/diart](https://github.com/juanmc2005/diart) | Streaming diarization and real-time audio pipeline framework | Repository LICENSE: MIT; relies on pyannote models/access conditions | Later streaming-diarization experiment only | Not an ASR engine; requires extra audio/device dependencies; streaming increases real-time operational complexity |
| [snakers4/silero-vad](https://github.com/snakers4/silero-vad) | Lightweight speech activity detector, CPU/ONNX options | Repository LICENSE file says MIT, but README badge text is inconsistent; verify model artefact terms before use | VAD candidate and silence/low-speech gate benchmark | VAD can reject low-volume or atypical speech; never let VAD silently delete source audio or become a clinical correctness signal |
| [NVIDIA-NeMo/Speech](https://github.com/NVIDIA-NeMo/Speech) | Speech research/training toolkit, ASR and diarization recipes/models | Repository LICENSE: Apache-2.0; model/checkpoint terms are separate | Later Conformer/CTC/RNN-T and diarization research | Larger dependency/compute footprint; specific model language coverage must be checked independently |
| [NVIDIA/NeMo-Speech.cpp](https://github.com/NVIDIA/NeMo-Speech.cpp) | Native C++ runtime for selected Nemotron/Parakeet speech models | Repository LICENSE: Apache-2.0; each model has its own card/licence | Future local-runtime candidate after Spanish model audit | Some listed ASR models are English-oriented; do not assume es-MX support from the framework |
| [speechbrain/speechbrain](https://github.com/speechbrain/speechbrain) | Research toolkit and recipes for ASR, speaker recognition, enhancement and related tasks | Repository LICENSE: Apache-2.0; checkpoint licences are separate | Reproducible research/fine-tuning framework after corpus approval | It is a research framework, not a turnkey clinical transcription product |
| [espnet/espnet](https://github.com/espnet/espnet) | End-to-end speech toolkit, ASR/TTS/translation/enhancement/diarization recipes | Repository LICENSE: Apache-2.0; model/data licences remain distinct | Later independent architecture benchmark (Conformer/CTC/RNN-T) | Broad/heavy research stack; not a first implementation dependency |

### Repository conclusions

- **Two ASR families are enough for the first comparison:** Whisper and Qwen3-ASR. Add a third family only if the error analysis demonstrates a meaningful gap.
- **Do not count faster-whisper, whisper.cpp or WhisperX as independent ASR votes.** They use Whisper as their central recognizer; they are runtime/segmentation/alignment variants.
- **Treat VAD, diarization and alignment as separate components with separate error budgets.** A speaker cluster is not “doctor”, “patient” or a named person; identity must never be inferred from voice.
- **Model artefacts, gated model conditions, telemetry, dependencies and data licences need their own inventory.** A permissive source-code licence does not authorize a model, dataset or patient-data workflow.

## 4. Mexican-Spanish data resources and acquisition gates

| Resource | Useful signal | Limits and licensing/access |
|---|---|---|
| [CIEMPIESS UNAM](https://www.ciempiess.org/downloads) | Approximately 17 hours of spontaneous Central Mexican Spanish radio conversation, segmented audio and transcriptions | Radio moderator/guest speech is not clinical conversation. The UNAM download page states CC BY-SA 4.0, while the separate [LDC2015S07 catalogue](https://catalog.ldc.upenn.edu/LDC2015S07) states LDC User Agreement terms for its distribution. Verify the exact source, package, version and hashes before use or redistribution; do not assume the terms are interchangeable. |
| [Common Voice 26.0 es-MX female subset](https://mozilladatacollective.com/datasets/cmr3zunmk00flnt07p7ai9p43) | Validated, scripted Mexican-accent clips; useful as a read-speech baseline | CC0-1.0 for this listed subset; self-identified accent/gender and read speech, not clinical or spontaneous consultation. Do not attempt speaker re-identification. |
| [Common Voice 26.0 es-MX male subset](https://mozilladatacollective.com/datasets/cmr3jjevj0041nt07vb3sm35d) | Companion read-speech subset | Same caveats: self-identified labels are not a representative population sample; do not infer demographic generalizability. |
| [MEDMEX](https://mozilladatacollective.com/datasets/cmrdfjave008uo307ett7d4km) | 10.5 h of read Mexican medical-domain speech from two licensed nurses in Puebla, including medicine/equipment names and amounts | MDC-DLA 1.0; listed price US$2,100. Two speakers and read speech only. Do not acquire until rights, permitted uses and project budget are checked; it cannot substitute for conversational clinical data. |
| [FLEURS](https://arxiv.org/abs/2205.12446) and [MLS Spanish](https://www.openslr.org/94/) | General multilingual/Spanish read-speech controls | Not specifically Mexican clinical conversation; use only as broad external benchmark data with split/license manifests. |

### Critical dataset controls

1. Freeze exact release, download source, dataset licence/terms, manifest and SHA-256 before any evaluation.
2. Keep speaker-disjoint train/dev/test splits. Do not split clips from the same speaker across train and test.
3. Detect duplicate or near-duplicate audio and transcript leakage across datasets.
4. Do not re-identify Common Voice participants. Do not upload datasets into Git or public artefacts.
5. CIEMPIESS's UNAM and LDC distribution records are not assumed to be the same package or rights grant; select one documented source path and honour its terms.
6. MEDMEX's two-speaker design is valuable for medical vocabulary stress tests, not a population-level result.

## 5. Recommended no-clinician-available research plan

This is an engineering/research programme, not a clinical approval pathway.

### R0 — Freeze a reproducible software baseline

- Pin Git commit, container image digest, Python/PyTorch/CUDA/runtime versions, tokenizer and model revisions.
- Download no model weights during ordinary PR CI. Use a separate explicit local model-acquisition command; verify SHA-256, licence, model card and provenance.
- Keep model artefacts outside Git and the synthetic CI image.

### R1 — Build the public-data, non-clinical benchmark

Use CIEMPIESS plus Common Voice es-MX male/female as the first two complementary strata: spontaneous radio conversation versus scripted/read speech. Add MEDMEX only if its paid licence is approved. Keep each corpus separate; do not publish one combined “Mexican Spanish WER”.

For an initial model comparison:
- Whisper multilingual: one frozen checkpoint and decoding profile.
- Qwen3-ASR-0.6B: one frozen checkpoint and decoding profile.
- Optional later control: Conformer/CTC or RNN-T via ESPnet/NeMo only if the first two models expose a specific error gap worth investigating.

Do not run pyannote/diart unless a future requirement explicitly needs diarization. First measure single-speaker transcription quality and speaker-attribution uncertainty in multi-speaker clips separately.

### R2 — Use metrics that expose clinical error modes

For the non-clinical public benchmark, report:
- WER and CER with explicit tokenization/normalization rules;
- deletions, insertions and substitutions separately;
- numbers, decimal points, units and named-entity errors;
- accent/speaker subgroup results only where the dataset metadata and sample size support them;
- VAD false-reject/false-accept rates, speech-boundary timing and low-volume speech retention;
- ASR latency, real-time factor, peak RAM/VRAM and CPU/GPU utilisation;
- reproducibility across runs and exact model/package revision.

For later **synthetic-only clinical role-play**, predefine annotation labels for negation, temporality, laterality, medication, dose, route, frequency, allergy, number/unit, speaker turn, uncertainty, omission and unsupported insertion. Role-play can test software/annotation workflow but cannot be cited as real clinical validity.

### R3 — Apply layered failure controls

- Preserve original audio bytes/hash separately from all transformations.
- Keep ASR output as a versioned hypothesis with model/preprocessing/decoding provenance.
- Treat alignment as timing only, never a proof that the words were spoken.
- Route model disagreement, low confidence, non-speech and uncertain boundaries to review/abstention; do not “vote” a clinical fact into existence.
- Retain explicit human signature/approval gates in clinical-documentation workflows; no model score may bypass them.

### R4 — Research artefacts allowed now

- Synthetic WAV parser fixtures, corruption/oversize tests and custody state-machine tests.
- Public-data offline benchmark harness after licence verification.
- Model card / licence / checksum manifests; results with confidence intervals and speaker-disjoint splits.
- A reproducible report of errors and compute cost, not a clinical performance claim.

## 6. HPSIE recommendation for MEDFLOW

**Proposed shortlist for research only:**

1. **Whisper** — baseline ASR family.
2. **Qwen3-ASR-0.6B** — second ASR family to test multilingual Spanish and accuracy/efficiency trade-offs.
3. **Silero VAD** — optional VAD comparison, subject to model-artefact licence verification and low-volume speech tests.
4. **WhisperX** — only if word-level timing and segmentation are needed for review; it is not a third recognizer.
5. **pyannote.audio / diart** — defer until a justified multi-speaker requirement; speaker labels must not be mapped to clinical roles or identities automatically.
6. **ESPnet / NeMo / SpeechBrain** — retain as later research frameworks for independently trained Conformer/CTC/RNN-T or speaker models; no dependency is justified in the current Stage 3 custody PR.

**Do not add these repositories as MEDFLOW dependencies yet.** First produce a benchmark result, dependency/licence audit, resource profile and integration ADR for each selected adapter. Existing Node MEDFLOW services do not need to absorb a Python speech stack now; a future inference adapter may be a replaceable local process/port after a separate architecture decision.

## 7. What this review does and does not clear

### Clear for research-only work

- literature and repository inventory;
- public-data licence review and reproducible manifest preparation;
- CPU/GPU feasibility experiments on non-patient audio;
- synthetic-only WAV/parser/custody tests;
- offline ASR error analysis and model comparison, labelled non-clinical.

### Still blocked

- recording patients or staff in a live clinical encounter;
- microphone activation in MEDFLOW;
- processing PHI or patient audio, including with a local-only model;
- ambient/always-on recording;
- autonomous transcript promotion, document signing, diagnosis, orders or clinical write-back;
- non-synthetic audio custody or relaxing `synthetic_only = true`;
- migration 0055, MIME expansion, new HTTP ingestion routes or ASR access to quarantined media before ADR-060 is accepted;
- any claim that the system is clinically validated for Mexican hospitals.

**Why:** software repositories and papers provide technical evidence, not local clinical acceptance or an institutional lawful-basis decision. The 2026 Norwegian prospective case and the 2025/2026 clinical reviews show that meaningful errors persist even in deployed systems and that transcript errors can propagate into notes. Human review is therefore an architectural requirement, not a temporary staffing preference.

## 8. Bibliography and source links

### Papers
- Ng et al. (2025), BMC systematic review: https://doi.org/10.1186/s12911-025-03061-0
- Atiku et al. (2026), clinical ASR scoping review: https://doi.org/10.1111/jep.70460
- Alfsen et al. (2026), Norwegian ambient-scribe prospective case: https://doi.org/10.1056/AIcs2600962
- Taylor et al. (2026), pragmatic ambient-note pilot: https://doi.org/10.2196/86474
- Koenecke et al. (2024), Whisper hallucination harms: https://arxiv.org/abs/2402.08021
- Nacimiento-García et al. (2024), Spanish accent/gender bias study: https://doi.org/10.3390/app14114734
- Radford et al. (2023), Whisper: https://proceedings.mlr.press/v202/radford23a.html
- Bain et al. (2023), WhisperX: https://doi.org/10.21437/Interspeech.2023-78
- Shi et al. (2026), Qwen3-ASR: https://arxiv.org/abs/2601.21337
- Hernández Mena et al. (2017), CIEMPIESS/Mexican Spanish ASR resources: https://doi.org/10.1016/j.jart.2017.02.001

### Core code repositories
- https://github.com/openai/whisper
- https://github.com/QwenLM/Qwen3-ASR
- https://github.com/SYSTRAN/faster-whisper
- https://github.com/ggml-org/whisper.cpp
- https://github.com/m-bain/whisperX
- https://github.com/pyannote/pyannote-audio
- https://github.com/juanmc2005/diart
- https://github.com/snakers4/silero-vad
- https://github.com/NVIDIA-NeMo/Speech
- https://github.com/NVIDIA/NeMo-Speech.cpp
- https://github.com/speechbrain/speechbrain
- https://github.com/espnet/espnet

### Dataset records
- CIEMPIESS UNAM: https://www.ciempiess.org/downloads
- CIEMPIESS LDC catalogue: https://catalog.ldc.upenn.edu/LDC2015S07
- Common Voice es-MX female: https://mozilladatacollective.com/datasets/cmr3zunmk00flnt07p7ai9p43
- Common Voice es-MX male: https://mozilladatacollective.com/datasets/cmr3jjevj0041nt07vb3sm35d
- MEDMEX: https://mozilladatacollective.com/datasets/cmrdfjave008uo307ett7d4km
- Mozilla Common Voice documentation: https://common-voice.github.io/common-voice-docs/en/datasets/
