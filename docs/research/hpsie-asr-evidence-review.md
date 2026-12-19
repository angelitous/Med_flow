# HPSIE — Targeted scientific evidence review for MEDFLOW Voice Intelligence

- **Review baseline:** 2026-12-18 (America/Mexico_City)
- **Repository:** MEDFLOW / angelitous/Med_flow
- **Capability:** HPSIE, internal Voice Intelligence and Clinical Capture
- **Review type:** targeted technical evidence review; not a registered systematic review
- **Activation status:** research-only; no model selected for clinical use

## 1. Executive assessment

The evidence supports a modular, replaceable ASR pipeline with explicit source custody, versioned transcript revisions, field-level review and task-specific benchmarking. It does **not** support selecting a model from a general-purpose benchmark and declaring it clinically safe for Mexican hospitals.

Six implementation constraints follow:

1. ASR accuracy is task- and domain-dependent. Dictation, read speech, patient interview, nursing assessment and multi-speaker conversation are different distributions. WER alone cannot represent clinically consequential errors.
2. An ASR transcript is a hypothesis. Encoder-decoder systems may insert words or phrases during silence or noisy input; fluent output is not proof that the audio supports it.
3. Alignment is not verification. Forced alignment places supplied text against audio; it does not establish that the supplied words are correct.
4. Confidence is not authority. Token probabilities and entropy-derived confidence need calibration on held-out data. Even calibrated confidence may route review; it never replaces professional approval.
5. Mexican Spanish resources are fragmented. Common Voice provides Mexican-accent read speech, CIEMPIESS provides relatively clean Central Mexican radio speech, and MEDMEX is small and licensed under a paid data agreement. None alone represents noisy, spontaneous hospital encounters.
6. A local clinical corpus remains necessary. MEDFLOW must build an institutionally approved, synthetic-first Spanish-Mexico evaluation corpus with speaker-level splits and professionally adjudicated references before clinical claims.

## 2. Evidence classification

Use these labels consistently:

- **Peer-reviewed primary study:** original conference/journal publication with methods and results.
- **Peer-reviewed synthesis:** systematic/scoping review; useful for mapping but not a direct model comparison.
- **Preprint:** public manuscript whose peer-review status is not established here.
- **Official model documentation:** authoritative implementation/model card, not independent efficacy evidence.
- **Dataset catalogue/license record:** authoritative record for access, scope and license, not model performance evidence.
- **MEDFLOW hypothesis:** engineering proposition requiring an experiment; never present as an established scientific finding.

The records below are intentionally bounded. A formal systematic review would require a registered protocol, reproducible search strings, duplicate screening, study-level risk-of-bias assessment and a documented search cutoff.

## 3. Core model and architecture evidence

### E-ASR-001 — Whisper: large-scale weakly supervised multilingual ASR

- **Identity:** Radford et al., “Robust Speech Recognition via Large-Scale Weak Supervision,” arXiv:2212.04356 (2022); official OpenAI implementation and model card.
- **Status:** primary research manuscript plus official model documentation; publicly released model family.
- **Research question:** whether large-scale weakly supervised audio-text training can produce robust multilingual speech recognition and related speech tasks.
- **Architecture:** Transformer encoder-decoder / sequence-to-sequence; task tokens support transcription, translation and language identification.
- **Training data:** approximately 680,000 hours of multilingual, weakly supervised audio-text data, as reported by the paper/model documentation.
- **Language/task:** multilingual speech recognition and speech translation; Spanish is supported. This is not evidence of Mexican clinical Spanish performance.
- **Method/baselines/metrics:** broad multilingual evaluation across datasets and tasks; WER and task-specific metrics. Broad evaluations are not clinical safety validation.
- **Results:** the work demonstrates broad zero-shot transfer across speech datasets and languages. Results must be taken from the specific checkpoint/task table rather than generalized to a hospital context.
- **Ablations:** training-data scale and model-size comparisons are part of the study; no ablation establishes a clinically safe medication/negation pathway.
- **Limitations:** web-derived weak labels, unequal language/domain coverage, decoding sensitivity, possible hallucinations under non-speech or low-speech input, and no guarantee of local accent or medical vocabulary coverage.
- **Transfer to Mexican clinical Spanish:** plausible candidate for testing, unproven. A general Spanish label is not an es-MX clinical guarantee.
- **MEDFLOW relevance:** one independent baseline candidate. Run only inside the controlled local inference adapter with model revision, decoding parameters and audio preprocessing frozen.
- **Implementation implication:** retain full output metadata and source spans; implement silence/low-speech controls and hallucination/error evaluation. Never accept output as a clinical fact.
- **Primary links:** https://arxiv.org/abs/2212.04356 ; https://github.com/openai/whisper ; https://github.com/openai/whisper/blob/main/model-card.md

### E-ASR-002 — Conformer: convolution-augmented Transformer

- **Identity:** Gulati et al., “Conformer: Convolution-augmented Transformer for Speech Recognition,” Interspeech 2020, pp. 5036–5040, DOI 10.21437/Interspeech.2020-3015.
- **Status:** peer-reviewed conference paper.
- **Research question:** combine local acoustic pattern extraction with global sequence context for end-to-end ASR.
- **Architecture:** convolution-augmented Transformer encoder with self-attention for global dependencies and convolution modules for local features.
- **Dataset/language:** LibriSpeech English read speech.
- **Method/baselines:** compared with contemporaneous Transformer and CNN-based ASR baselines; external language-model rescoring was evaluated separately.
- **Metrics/results:** reported LibriSpeech WER of 2.1/4.3 on test/test-other without an external LM and 1.9/3.9 with one; a 10M-parameter small model reported 2.7/6.3.
- **Ablations:** architecture/component and model-size comparisons investigate convolution/attention combinations; no clinical task ablation.
- **Limitations/transfer:** English read-speech benchmark; scores are not comparable with Mexican Spanish conversational or clinical data.
- **MEDFLOW implication:** preserve Conformer-CTC/RNN-T as a later complementary benchmark family. Do not implement a bespoke Conformer before proving a need beyond two maintained local ASR adapters.
- **Primary link:** https://www.isca-archive.org/interspeech_2020/gulati20_interspeech.html

### E-ASR-003 — Connectionist Temporal Classification (CTC)

- **Identity:** Graves, Fernández, Gomez and Schmidhuber, “Connectionist Temporal Classification: Labelling Unsegmented Sequence Data with Recurrent Neural Networks,” ICML 2006, pp. 369–376, DOI 10.1145/1143844.1143891.
- **Status:** peer-reviewed conference paper.
- **Research question:** train sequence-labeling systems from unsegmented input without requiring hand-aligned frame labels.
- **Architecture/objective:** an RNN emits frame-level distributions over labels plus a blank symbol; a many-to-one collapse mapping sums paths compatible with the target sequence.
- **Dataset/language:** original experiments include speech/phoneme recognition on TIMIT English.
- **Method/baselines:** compares sequence-level training without pre-segmented labels against conventional framewise/sequence approaches.
- **Metrics/results:** establishes a differentiable objective for unsegmented sequence labeling; do not transplant a TIMIT result into hospital ASR.
- **Ablations:** foundational sequence-labeling behavior rather than modern clinical-model components.
- **Limitations/transfer:** alignment ambiguity, output collapse behavior and model-specific confidence require careful decoding. No Spanish-Mexico evidence.
- **MEDFLOW implication:** CTC is a model/decoding family, not a universal postprocessor. Word confidence should be computed from aligned token/frame evidence and calibrated separately.
- **Primary links:** https://www.cs.toronto.edu/~graves/icml_2006.pdf ; https://doi.org/10.1145/1143844.1143891

### E-ASR-004 — Recurrent Neural Network Transducer (RNN-T)

- **Identity:** Graves, “Sequence Transduction with Recurrent Neural Networks,” arXiv:1211.3711 (2012).
- **Status:** foundational technical preprint.
- **Research question:** learn sequence transduction without pre-defined input-output alignment.
- **Architecture/objective:** recurrent transcription network with an encoder/transcription representation, prediction network and joint network; sums over possible monotonic alignments.
- **Dataset/language:** initial experiments include phoneme recognition on TIMIT English.
- **Method/baselines/metrics:** proof-of-concept sequence transduction experiments; not a clinical or Mexican Spanish comparison.
- **Ablations:** not a modern benchmark study of the later production RNN-T family.
- **Limitations/transfer:** streaming advantages depend on exact implementation, chunking and latency constraints; confidence and token emission behavior are model-specific.
- **MEDFLOW implication:** retain RNN-T as a possible later streaming architecture where latency and partial-transcript behavior justify it; do not assume streaming output is more accurate.
- **Primary link:** https://arxiv.org/abs/1211.3711

### E-ASR-005 — wav2vec 2.0

- **Identity:** Baevski, Zhou, Mohamed and Auli, “wav2vec 2.0: A Framework for Self-Supervised Learning of Speech Representations,” NeurIPS 2020.
- **Status:** peer-reviewed NeurIPS paper.
- **Research question:** learn useful speech representations from unlabeled audio and fine-tune with limited transcribed data.
- **Architecture/objective:** latent audio spans are masked; a contrastive objective predicts quantized latent targets.
- **Dataset/language:** LibriSpeech and Libri-Light English speech; pretraining uses up to 53,000 hours of unlabeled audio.
- **Method/baselines:** fine-tuning with 10 minutes, 1 hour, 10 hours and full labelled data; compared with prior semi-supervised and supervised baselines.
- **Metrics/results:** reported 1.8/3.3 WER on LibriSpeech test-clean/test-other with all labelled data; 4.8/8.2 in the 10-minute labelled setting with 53k hours unlabelled pretraining.
- **Ablations:** label-volume and pretraining comparisons are central; this does not establish the value of hospital-specific fine-tuning.
- **Limitations/transfer:** English LibriSpeech results; pretraining does not remove the requirement for correctly licensed, representative Spanish clinical labels.
- **MEDFLOW implication:** possible representation-learning research line after a lawful corpus exists; not an initial drop-in ASR engine.
- **Primary links:** https://proceedings.neurips.cc/paper/2020/hash/92d1e1eb1cd6f9fba3227870bb6d7f07-Abstract.html ; https://arxiv.org/abs/2006.11477

### E-ASR-006 — HuBERT

- **Identity:** Hsu et al., “HuBERT: Self-Supervised Speech Representation Learning by Masked Prediction of Hidden Units,” arXiv:2106.07447 (2021).
- **Status:** research preprint / published speech-research work; final publication metadata must be rechecked when selecting a model.
- **Research question:** learn speech representations by predicting clustered hidden units in masked regions.
- **Architecture/objective:** BERT-like masked prediction over pseudo-labels produced by offline clustering; consistency of clustering is a key assumption.
- **Dataset/language:** LibriSpeech 960h and Libri-Light 60,000h English.
- **Method/baselines:** comparisons with wav2vec 2.0 under multiple labelled fine-tuning budgets.
- **Metrics/results:** the 1B model reports up to 19% and 13% relative WER reductions on selected LibriSpeech dev-other/test-other comparisons in the paper.
- **Ablations:** clustering iterations/targets and model-scale experiments.
- **Limitations/transfer:** results depend on the pretraining corpus and target clustering; no direct clinical or Mexican Spanish validation.
- **MEDFLOW implication:** relevant to future low-resource acoustic adaptation research, not a first-release engine dependency.
- **Primary link:** https://arxiv.org/abs/2106.07447

### E-ASR-007 — WavLM

- **Identity:** Chen et al., “WavLM: Large-Scale Self-Supervised Pre-Training for Full Stack Speech Processing,” IEEE Journal of Selected Topics in Signal Processing, 16(6), 1505–1518 (2022), DOI 10.1109/JSTSP.2022.3188113.
- **Status:** peer-reviewed journal publication.
- **Research question:** learn general-purpose representations for speech content and paralinguistic/speaker-related tasks.
- **Architecture/objective:** masked speech prediction plus denoising, gated relative position bias and Transformer-based representation learning.
- **Dataset/language:** large speech pretraining collection reported as scaled from 60k to 94k hours; downstream SUPERB benchmark.
- **Method/baselines/results:** WavLM Large reported strong SUPERB results and improvements across representative speech tasks. Exact task-wise metrics must be taken from the paper before any model comparison.
- **Ablations:** scale and denoising/objective choices are evaluated in the paper.
- **Limitations/transfer:** a representation model is not automatically a complete ASR service; clinical Spanish transfer is unproven.
- **MEDFLOW implication:** potential acoustic feature/model family for robustness research, not a first-line clinical transcription decision.
- **Primary links:** https://www.microsoft.com/en-us/research/publication/wavlm-large-scale-self-supervised-pre-training-for-full-stack-speech-processing/ ; https://arxiv.org/abs/2110.13900

## 4. Decoding, ensembles, alignment and acoustic verification

### E-ASR-008 — CTC/RNN-T word-level confidence from entropy

- **Identity:** Laptev and Ginsburg, “Fast Entropy-Based Methods of Word-Level Confidence Estimation for End-to-End Automatic Speech Recognition,” IEEE publication (2024; research posted by NVIDIA in 2023).
- **Status:** peer-reviewed IEEE work / official author research page.
- **Question/method:** derive non-trainable unit/word confidence from normalized and aggregated per-frame entropy for CTC and RNN-T.
- **Dataset/language:** LibriSpeech English; Conformer-CTC and Conformer-RNN-T systems.
- **Baseline/metrics/results:** compared with maximum per-frame probability. Reported up to 2× and 4× better detection of incorrect words for the tested CTC and RNN-T configurations, respectively.
- **Ablations:** alternative entropy normalization/aggregation methods and model families.
- **Limitations:** confidence discrimination is not probability calibration; LibriSpeech performance is not a guarantee for Whisper/Qwen or Mexican clinical Spanish.
- **MEDFLOW implication:** candidate feature for an acoustic-confidence adapter. Calibrate independently per model, workflow, environment and tokenization.
- **Primary link:** https://research.nvidia.com/publication/2024-01_fast-entropy-based-methods-word-level-confidence-estimation-end-end-automatic

### E-ASR-009 — ROVER multi-recognizer combination

- **Identity:** Fiscus, “A Post-Processing System to Yield Reduced Word Error Rates: Recognizer Output Voting Error Reduction (ROVER),” IEEE Workshop on Speech Recognition and Understanding (1997).
- **Status:** peer-reviewed workshop publication / NIST publication record.
- **Question/method:** align multiple ASR outputs into a minimum-cost word transition network using dynamic-programming alignment, then vote/rescore across candidate words.
- **Dataset/language/baselines:** original NIST work evaluates recognizer combination on its speech-recognition task; MEDFLOW must not assume generalization to clinical Spanish.
- **Metrics/results:** composite outputs can have lower WER than individual recognizers in many tested cases; no guarantee for every utterance.
- **Ablations/limitations:** combination depends on system diversity, alignment and voting/scoring choices; correlated systems may share errors.
- **MEDFLOW implication:** use disagreement as an uncertainty/review signal first. A voted transcript remains a candidate and must preserve each engine's hypothesis and provenance.
- **Primary link:** https://www.nist.gov/publications/post-processing-system-yield-reduced-word-error-rates-recognizer-output-voting-error

### E-ASR-010 — Acoustic/lattice rescoring

- **Identity:** Pandey et al., “Lattention: Lattice-Attention in ASR Rescoring,” arXiv:2111.10157 (2021); also see Speech Communication (2023) work on hybrid DNN-HMM and attention-model lattice rescoring, DOI 10.1016/j.specom.2022.12.002.
- **Status:** preprint for Lattention; peer-reviewed journal article for the hybrid lattice rescoring work.
- **Question/method:** use lattice alternatives and acoustic evidence in a second-pass neural rescoring model rather than relying only on a one-best transcript.
- **Dataset/language:** reported evaluations include AMI and Switchboard English for the journal work; Lattention reports its own evaluated ASR benchmarks.
- **Baselines/metrics/results:** Lattention reports 4–5% relative WER reduction over first-pass and 6–8% when attending to both lattices and acoustic features in its evaluated setup.
- **Ablations:** comparison of n-best versus lattice representations, LSTM/Transformer rescoring and lattice-weight handling.
- **Limitations/transfer:** domain and recognizer dependence; the pipeline must expose N-best/lattice outputs, which some end-to-end APIs do not provide.
- **MEDFLOW implication:** keep rescoring behind an optional adapter. Do not assume Whisper and Qwen expose compatible lattices or that a second model automatically improves clinical accuracy.
- **Primary links:** https://arxiv.org/abs/2111.10157 ; https://doi.org/10.1016/j.specom.2022.12.002

### E-ASR-011 — Forced alignment

- **Identity:** McAuliffe et al., “Montreal Forced Aligner: Trainable Text-Speech Alignment Using Kaldi,” Interspeech 2017, pp. 498–502, DOI 10.21437/Interspeech.2017-1386.
- **Status:** peer-reviewed Interspeech paper.
- **Question/method:** align an existing text transcript to speech using trainable acoustic models; the system described uses triphone acoustic models, speaker adaptation and Kaldi.
- **Dataset/language:** evaluation on English conversational and laboratory speech.
- **Baselines/metrics/results:** word and phone boundary accuracy compared with human-annotated boundaries and existing open-source aligners; MFA performed well relative to simpler alternatives in the tested data.
- **Ablations:** aligner architecture and acoustic-model training on the target data.
- **Limitations/transfer:** an aligner assumes the text; inaccurate or hallucinated words may still be assigned plausible times. The evaluated language/domain differs from MEDFLOW.
- **MEDFLOW implication:** alignment enriches provenance and review navigation only. It must never be used as evidence that a word was actually spoken.
- **Primary link:** https://www.isca-archive.org/interspeech_2017/mcauliffe17_interspeech.html

### E-ASR-012 — Phone-level posterior confidence and utterance verification

- **Identity:** “Beam search pruning in speech recognition using a posterior probability-based confidence measure,” Speech Communication 42(3–4), 409–428 (2004), DOI 10.1016/j.specom.2003.11.002; see also “Confidence measures for speech recognition: A survey,” Speech Communication 45(4), 455–470 (2005), DOI 10.1016/j.specom.2004.12.004.
- **Status:** peer-reviewed journal studies.
- **Question/method:** use phone-level posterior evidence and confidence features to discriminate correct and incorrect recognition hypotheses; the survey categorizes predictor-feature, posterior-probability and utterance-verification approaches.
- **Dataset/language/results:** system-specific ASR experiments; not clinical Mexican Spanish.
- **Limitations:** confidence features depend on recognizer, acoustic model, lexicon and domain. Phone posterior scores are not a universal independent acoustic oracle.
- **MEDFLOW implication:** define phonetic verification as a separately evaluated evidence channel, not a ruleset that can silently overwrite ASR text. If an adapter lacks frame/phone posteriors, report the limitation rather than inventing them.
- **Primary links:** https://doi.org/10.1016/j.specom.2003.11.002 ; https://doi.org/10.1016/j.specom.2004.12.004

## 5. Calibration, abstention and transcription hallucinations

### E-ASR-013 — Neural confidence calibration

- **Identity:** Guo, Pleiss, Sun and Weinberger, “On Calibration of Modern Neural Networks,” ICML 2017, PMLR 70, 1321–1330.
- **Status:** peer-reviewed conference paper.
- **Question/method:** compare predicted confidence with empirical correctness; study post-hoc calibration including temperature scaling.
- **Dataset/language:** image/document classification, not ASR.
- **Results:** neural networks can be miscalibrated; temperature scaling improved calibration in the evaluated classification settings.
- **Limitations/transfer:** classification evidence does not prove ASR token calibration. Token errors are dependent, alignment-sensitive and domain-specific.
- **MEDFLOW implication:** treat temperature scaling, isotonic regression or other calibrators as experimental candidates, fitted on a calibration split separate from test data. Measure word/field reliability, calibration error and risk-coverage; calibrate each model and task separately.
- **Primary link:** https://proceedings.mlr.press/v70/guo17a.html

### E-ASR-014 — Selective prediction / reject option

- **Identity:** Geifman and El-Yaniv, “Selective Classification for Deep Neural Networks,” NeurIPS 2017; and “SelectiveNet: A Deep Neural Network with an Integrated Reject Option,” ICML 2019, PMLR 97.
- **Status:** peer-reviewed conference papers.
- **Question/method:** make predictions only on a subset of inputs, trading coverage against selective risk; reject uncertain cases.
- **Dataset/language:** classification/regression image benchmarks, not ASR or clinical transcription.
- **Results:** establishes a framework for risk-coverage analysis under the evaluated data assumptions.
- **Limitations/transfer:** guarantees do not automatically transfer to correlated word sequences, clinical concept extraction or distribution shift.
- **MEDFLOW implication:** use abstention to route uncertain/critical fields to review. Define thresholds from local risk and coverage experiments; never equate abstention logic with professional approval.
- **Primary links:** https://papers.neurips.cc/paper/2017/hash/4a8423d5e91fda00bb7e46540e2b0cf1-Abstract.html ; https://proceedings.mlr.press/v97/geifman19a.html

### E-ASR-015 — Whisper hallucination harms

- **Identity:** Koenecke, Choi, Mei, Schellmann and Sloane, “Careless Whisper: Speech-to-Text Hallucination Harms,” ACM FAccT 2024, pp. 1672–1681, DOI 10.1145/3630106.3658996.
- **Status:** peer-reviewed conference paper.
- **Question/method:** study Whisper output that contains content absent from the underlying audio and analyze harm themes and speech-disability effects.
- **Dataset/language:** evaluated English-language speech-to-text samples and speakers with aphasia versus controls.
- **Metrics/results:** approximately 1% of studied audio transcripts contained entire hallucinated phrases or sentences; the paper reports that 38% of identified hallucinations included explicit harms.
- **Ablations:** the study investigates relationship to non-vocal duration and speaker group; it is not a model architecture ablation paper.
- **Limitations/transfer:** findings are not a Spanish clinical error rate and should not be numerically generalized to MEDFLOW.
- **MEDFLOW implication:** silent/low-speech segments, disfluency and long pauses must be included in hallucination testing; keep a source-audio reference for review where policy permits.
- **Primary link:** https://doi.org/10.1145/3630106.3658996

### E-ASR-016 — Non-speech-induced Whisper hallucinations

- **Identity:** Barański et al., “Investigation of Whisper ASR Hallucinations Induced by Non-Speech Audio,” ICASSP 2025, DOI 10.1109/ICASSP49660.2025.10890105.
- **Status:** peer-reviewed IEEE ICASSP conference paper; arXiv preprint also available.
- **Question/method:** investigate hallucinations induced by non-speech audio and test a bag-of-hallucinations post-processing approach.
- **Dataset/language:** non-speech and speech-augmented evaluation scenarios; exact conditions must be taken from the paper before replication.
- **Results:** authors report recurrent hallucination patterns and WER improvements from post-processing in their experimental setup.
- **Limitations/transfer:** a corpus-specific blacklist can suppress valid clinical words; no direct clinical Spanish validation.
- **MEDFLOW implication:** evaluate non-speech sensitivity and false suppression. Never ship a lexical blacklist as a safety layer without a separate held-out clinical evaluation.
- **Primary links:** https://doi.org/10.1109/ICASSP49660.2025.10890105 ; https://arxiv.org/abs/2501.11378

## 6. Clinical speech-recognition evidence and error propagation

### E-ASR-017 — Clinical ASR systematic review

- **Identity:** Ng et al., “Evaluating the Performance of Artificial Intelligence-Based Speech Recognition for Clinical Documentation: A Systematic Review,” BMC Medical Informatics and Decision Making (2025), DOI 10.1186/s12911-025-03061-0.
- **Status:** peer-reviewed systematic review; PubMed record identifies publication date 2025-07-01.
- **Question/method:** synthesize AI-ASR performance for clinical documentation.
- **Evidence base:** heterogeneous clinical speech-recognition studies and systems; not one unified prospective trial.
- **Results/metrics:** performance varies with setting, medical vocabulary, speaker and dictation/conversation. WER and workflow measures vary across included studies; direct numerical pooling is constrained by heterogeneity.
- **Ablations:** not applicable as a primary model paper.
- **Limitations/transfer:** evidence cannot be directly generalized to a Mexican hospital or a specific local model.
- **MEDFLOW implication:** stratify benchmark by dictation/interview/nursing/conversation and measure critical clinical error classes separately from WER.
- **Primary link:** https://doi.org/10.1186/s12911-025-03061-0

### E-ASR-018 — Clinical ASR scoping review

- **Identity:** Atiku et al., “Assessing the Reliability, Accuracy, and Relevance of Artificial Intelligence Speech Recognition for Clinical Documentation: A Scoping Review,” Journal of Evaluation in Clinical Practice (2026), DOI 10.1111/jep.70460.
- **Status:** peer-reviewed scoping review; PubMed and publisher records available.
- **Question/method:** map studies from 2008–2025; four databases; PRISMA-reported scoping approach.
- **Evidence base:** 32 included studies from 3,520 records; designs included benchmarks, controlled comparisons, qualitative and retrospective studies.
- **Results:** WER ranged from moderate in dictation to very high in conversational/emergency settings; deletions, substitutions and medication-name errors recur. Evidence of improved note completeness is mixed, and few studies link ASR accuracy to patient-safety outcomes.
- **Ablations:** not applicable to this synthesis.
- **Limitations/transfer:** heterogeneity prevents a single pooled performance estimate; evidence skews toward English and high-income settings.
- **MEDFLOW implication:** human oversight, workflow evaluation and local Spanish validation are mandatory. Do not state one literature WER as expected MEDFLOW performance.
- **Primary link:** https://doi.org/10.1111/jep.70460

### E-ASR-019 — Ambient clinical scribe pragmatic pilot

- **Identity:** Taylor et al., “Quality of Clinical Notes Created by Ambient Listening Generative AI: Pragmatic Prospective Pilot Study,” JMIR Medical Informatics 2026;14:e86474, DOI 10.2196/86474.
- **Status:** peer-reviewed journal article, published 2026-04-17.
- **Question/method:** pragmatic two-month pilot; 31 physicians used an ambient AI scribe for 7,545 notes; physicians evaluated a 356-note sample (4.7%) using omission, hallucination, accidental-inclusion and bias categories.
- **Metrics/results:** among the 356 reviewed notes, omissions were reported in 18%, hallucinations in 11.5%, accidental inclusions in 9.3%; 5.3% of reviewed notes had at least one error rated serious/imminent if uncorrected. Median edited words was 9.0%.
- **Ablations:** not a model architecture ablation; results are from a pragmatic workflow evaluation.
- **Limitations:** single-system pilot, evaluation of a subset of all notes and one ambient scribe workflow; not a universal ASR or Mexico performance rate.
- **MEDFLOW implication:** measure note-level omissions/insertion and reviewer burden. Do not equate transcription WER with final documentation quality.
- **Primary link:** https://doi.org/10.2196/86474

### E-ASR-020 — Spanish clinical dialogue transcription interface

- **Identity:** Zavala Díaz et al., “Towards A Clinical Interface For Speaker Identification And Speech-To-Text Transcription For Recording Medical Consultations In Spanish,” International Journal of Combinatorial Optimization Problems and Informatics 16(4), 364–374 (2025), DOI 10.61467/2007.1558.2025.v16i4.900.
- **Status:** journal publication; study design should be treated as exploratory.
- **Question/method:** prototype interface using Whisper and speaker diarization, evaluated using ten doctor-patient conversations translated/re-recorded for the local context.
- **Metrics/results:** reports ROUGE scores for Whisper Small and Medium rather than a conventional clinically weighted WER/critical error analysis.
- **Limitations:** ten conversations, translation/re-recording, ROUGE as primary reported transcription metric; does not establish robust clinical accuracy or Mexican regional performance.
- **MEDFLOW implication:** useful local-context prototype signal, not a model-selection or safety-validation basis.
- **Primary link:** https://doi.org/10.61467/2007.1558.2025.v16i4.900

## 7. Mexican Spanish and candidate benchmark datasets

Dataset use is conditional on license, access, version, privacy constraints and reproducible manifests. A dataset being discoverable online does not authorize unrestricted redistribution or clinical use.

| Dataset | Source facts and language/task | Strength for HPSIE | Critical limitations / access |
|---|---|---|---|
| Common Voice Scripted Speech 28.0 Spanish | Mozilla Data Collective record released 2026-12-14; CC0-1.0; Spanish read speech; record lists 879,561 clips with Mexican accent label and 1,382 speakers in metadata. | Recent, speaker-labelled Mexican-accent material for broad read-speech testing. | 48.42 GB complete release; read speech, self-reported accent, not medical or conversational. Respect no speaker identification, no voice cloning and no re-host restrictions. Freeze exact release, manifests and speaker splits. |
| Common Voice 26.0 Mexican Spanish subsets | Female and male Mexican-accent validated subsets are separately listed in Mozilla Data Collective; CC0-1.0. | Mexican accent-specific evaluation candidate. | Subset split and demographic coverage must be audited; subsets must not be misused as representative population samples. |
| CIEMPIESS | UNAM Radio IUS, 43 one-hour programmes; about 17 hours of selected clean single-speaker Central Mexican Spanish; word-level annotations and Mexbet materials; 16 kHz PCM release. | Valuable Mexican Spanish acoustic/lexical resource; can support baseline evaluation and phonetic analysis. | Radio host/guest utterances are selected as clean speech; excludes overlaps/noise/music. LDC licence/access terms apply; not hospital conversation. |
| CHM150 / Corpus Hecho en México 150 | Approximately 1.63 h Mexican Spanish microphone speech; 150 speakers, 75 male and 75 female, recorded in a quiet office; LDC2016S04. | Speaker-diverse Mexican Spanish microphone speech. | Small duration and quiet controlled environment; task was spoken-term detection / speaker identification, not clinical ASR. LDC agreement applies. |
| CIEMPIESS Light / Balance / Experimentation | LDC CIEMPIESS series derivatives. | Potential train/dev/test or controlled corpus extensions. | Verify exact release, partitions, transcription format, access and overlap with base CIEMPIESS before use; do not assume independent samples. |
| MLS Spanish | Multilingual LibriSpeech, OpenSLR SLR94; CC BY 4.0; Spanish read audiobooks with train/dev/test and reduced-label subsets. | Additional read Spanish data for generalization/stress testing. | Audiobook style, not Mexican clinical conversation; attribution and license obligations. |
| FLEURS | 102-language parallel speech benchmark with approximately 12 h of speech per language; ASR and related tasks. | Multilingual reference benchmark and reproducible baseline. | Limited volume and read speech; Spanish language code does not guarantee Mexican origin or clinical representativeness. |
| CALLHOME Spanish Second Edition | LDC2026S04; approximately 38 h, 120 unscripted telephone conversations; 8 kHz two-channel FLAC; revised transcripts and metadata; published 2026. | Conversational Spanish and channel/noise/crosstalk metadata. | LDC access terms; original train/dev/test partitioning removed in Second Edition. Do not assume Mexican participants. |
| MEDMEX — Medical Domain Mexican Spanish Speech Corpus | Mozilla Data Collective, 10.5 h read medical-domain speech by two licensed nurses from Puebla; 2026 release. | Specifically Mexican medical vocabulary including medicine/equipment names, amounts and administration modes. | Only two speakers and read speech; access under MDC Data Licence Agreement 1.0, currently paid/licensed. Do not use until institution agrees to terms. |
| TEME-v1 Spanish Medical Dialogue Dataset | Zenodo record describes 90 Spanish medical dialogues across multiple specialties, professional review and corresponding MP3/JSON. | Potential supplementary clinical-dialogue resource. | Inspect audio provenance: metadata refers to a synthesizer and speaker characteristics; likely generated speech rather than natural patient speech. No license is clearly surfaced in the record; no use until audio origin and license are confirmed. |
| MEDFLOW adjudicated corpus | To be created under institutional protocol, beginning with synthetic role-play and progressing only after approval. | Only path to representative task-specific Mexican hospital acceptance. | Requires approved protocol, privacy/legal determination, recording policy, consent/notice, access, annotation manual, expert adjudication, retention and speaker-disjoint splits. |

Primary dataset records:
- Common Voice 28.0: https://mozilladatacollective.com/datasets/cmxnwyhz400fn07o0002yfovw
- Common Voice 26.0 Mexican Spanish: https://mozilladatacollective.com/datasets/cmr3zunmk00flnt07p7ai9p43
- Common Voice access/privacy documentation: https://common-voice.github.io/common-voice-docs/en/datasets/
- CIEMPIESS LDC record: https://catalog.ldc.upenn.edu/LDC2015S07
- CHM150 LDC record: https://catalog.ldc.upenn.edu/LDC2016S04
- CIEMPIESS paper: https://www.lrec-conf.org/proceedings/lrec2014/pdf/182_Paper.pdf
- MLS: https://www.openslr.org/94/
- FLEURS: https://arxiv.org/abs/2205.12446
- CALLHOME Second Edition: https://catalog.ldc.upenn.edu/LDC2026S04
- MEDMEX: https://mozilladatacollective.com/datasets/cmrdfjave008uo307ett7d4km
- TEME-v1: https://zenodo.org/records/17280661

## 8. Candidate model shortlist — not a selection decision

The first reproducible comparison should use two independently developed, locally runnable ASR engines:

1. **OpenAI Whisper multilingual checkpoint** (for example large-v3 or a smaller checkpoint selected after hardware profiling). Its research base and official implementation are public. The model checkpoint, code, tokenizer, decoding configuration and license must be pinned and recorded separately.
2. **Qwen3-ASR 0.6B / 1.7B**. Official repository/model documentation states Spanish support and offline/streaming modes; the model repository is marked Apache-2.0. This does not establish Mexican medical dialect performance. Pin exact checkpoint revision and dependency set.

A third architecture such as Conformer-CTC or RNN-T can be introduced later to measure architectural diversity. Model names, vendor claims, public leaderboards or a published multilingual score do not constitute selection evidence.

Do not download or package model weights during ordinary PR CI. Model acquisition must be a separate controlled action with license review, SHA-256 manifest, provenance, local storage quota and reproducible runtime image.

## 9. MEDFLOW hypotheses that require experiments

These are hypotheses, not established facts:

- **H-HPSIE-001:** Whisper and Qwen3-ASR will produce sufficiently diverse error patterns to make disagreement a useful review feature in Spanish-Mexico workflows.
- **H-HPSIE-002:** acoustic entropy/confidence features will improve identification of incorrect words after per-model, per-task calibration.
- **H-HPSIE-003:** low-speech and non-speech gating will reduce unsupported insertions without materially increasing clinically important omissions.
- **H-HPSIE-004:** specialized clinical vocabulary and terminology hints will improve concept recall without increasing false insertion of medication names, doses or diagnoses.
- **H-HPSIE-005:** field-level human review will reduce clinically material error propagation while keeping review burden acceptable.
- **H-HPSIE-006:** local inference can meet institutional latency and throughput constraints on selected on-prem hardware.

Each hypothesis requires a preregistered experiment, frozen data/model split, primary endpoint, confidence intervals, subgroup analysis and independent review.

## 10. Benchmark design

Separate these task strata; never pool them into a single headline WER:

- clinician dictation;
- patient interview;
- nursing assessment;
- interprofessional handoff;
- multi-speaker conversation;
- noisy/low-signal or interrupted capture.

### Data split and annotation

- Split by speaker before creating train/dev/calibration/test sets. Keep household/family or repeated-speaker links in one partition.
- Keep near-duplicate recordings, transcripts, scripted prompts and source sessions within one split.
- Keep a final locked test set inaccessible during prompt/model/threshold tuning.
- Use at least two independent annotators for clinically material segments and an adjudicator for disagreements.
- Annotate uncertainty, negation, temporality, laterality, source speaker, number/unit, medication, dose, route, frequency, allergy and clinically meaningful omissions/insertions.
- Do not infer clinical truth from audio alone where the utterance itself is ambiguous; annotate ambiguity and expected human action.
- Store manifests, annotation version, license, acquisition date, source hash, speaker pseudonym, split assignment and preprocessing version. Do not put raw audio into ordinary Git.

### Metrics

Report at minimum:
- WER, CER and PER only where valid phonetic references exist;
- clinical concept precision/recall/F1 and exact-field accuracy;
- critical omission and unsupported-insertion rates;
- negation, temporality, laterality, medication, decimal, numerical and unit error rates;
- diarization error and speaker-attribution uncertainty where multi-speaker;
- false acceptance and false rejection under selective thresholds;
- calibration curves, Brier/log loss where statistically meaningful, ECE with binning details, risk-coverage and confidence intervals;
- review correction precision, reviewer time and residual error after review;
- latency (p50/p95), real-time factor, throughput, CPU/GPU/RAM and recovery behavior.

Use paired comparisons on the same utterances, bootstrap or appropriate confidence intervals, and ablations for VAD, segmentation, decoding options, rescoring, terminology hints and confidence features. Publish subgroup results by role, accent, environment and speaker characteristics only where lawfully collected and ethically justified.

### Clinical safety endpoints

Predefine the severity taxonomy with clinical governance. At minimum, independently count wrong-patient linkage, critical omission, unsupported insertion, wrong medication, wrong dose/route/frequency, wrong number/decimal/unit, negation reversal, temporality error and laterality error. Report both pre-review and post-review residual errors.

Do not claim clinical superiority from Common Voice, FLEURS, MLS, CIEMPIESS or WER alone.

## 11. Research conclusions and architecture consequences

| Finding | Evidence status | Architectural consequence |
|---|---|---|
| ASR systems differ across language, domain and task | Established across model papers and clinical reviews | Two-engine local benchmark; no single global WER acceptance threshold |
| Low-speech/non-speech input can trigger unsupported text | Established risk in Whisper studies; prevalence is model/task-dependent | Audio-quality/VAD gating plus explicit hallucination tests |
| Multiple recognizers can be combined | Established general ASR method | Preserve per-engine outputs; disagreement triggers review, not clinical truth |
| Alignment produces temporal mapping of supplied text | Established | Alignment is provenance/navigation, never proof of correctness |
| Confidence measures can discriminate some errors | Established for tested models/datasets | Model-specific feature; independently calibrated on local data |
| Selective prediction can trade coverage for risk | Established for classification tasks; transfer to clinical ASR unproven | Abstain/route to human review; no auto-promotion |
| General clinical ASR can contain clinically relevant errors | Supported by peer-reviewed synthesis/pilots | Clinical error metrics and field-level review required |
| A public Mexican Spanish corpus represents hospital speech | **Not established** | Local adjudicated corpus required |
| Any specific open model is clinically suitable for Mexican hospitals | **Not established** | No model selection until benchmark and institution-specific safety review |

## 12. Unresolved research questions

1. Which audio-quality and VAD thresholds preserve low-volume speech without letting long silence trigger hallucinated text?
2. Which ASR engine versions and decoding configurations are reproducible on selected hospital hardware?
3. Can model disagreement predict clinically material errors beyond per-model confidence?
4. Which phonetic/word confidence evidence is available from each engine, and what is lost when an engine exposes only final text?
5. How should Spanish clinical abbreviations, brand/generic medication names, units, decimals and region-specific expressions be annotated?
6. Which human-review design minimizes reviewer burden without increasing automation bias?
7. What sample size is needed to bound the upper confidence limit for each critical error rate to the institution's chosen safety threshold?
8. Which data-use rights permit local evaluation, derived annotations, model adaptation and retention for each external corpus?

Until answered, retain explicit uncertainty and do not substitute unsupported assumptions.
