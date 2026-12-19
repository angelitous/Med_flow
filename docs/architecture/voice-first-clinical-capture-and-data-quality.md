# MEDFLOW — Voice-first clinical capture and data-integrity architecture

**Status:** target architecture and safety requirements. No ASR provider, model, speech-recognition accuracy, production microphone, patient-audio retention or clinical note automation is claimed as implemented.
**Primary invariant:** speech is an evidence-bearing input channel. It is not the authoritative clinical record, a human signature or permission to execute a clinical command.

## 1. Product requirement: capture at the first point of contact

MEDFLOW should make voice capture available at the first authorized interaction with the patient, not force staff to reconstruct the encounter at the end of a shift. Voice is one mode alongside structured form, keyboard, imported document and device observation. The capture mode should adapt to role and workflow:

- patient access: registration questions, referral and demographic confirmation;
- nurse: initial assessment, vitals context, symptom history, care observations and shift report;
- intern/resident: history, examination, draft progress note, presentation and consult question;
- attending: review comments, dictation and attestation after reading the record;
- interprofessional team: SBAR handoff and consultation response;
- porter: operational status and exception reason only, not clinical dictation.

A capture session is always explicitly started, visibly active and explicitly stopped. Do not implement always-on ambient recording or assume the user intended to record merely because a microphone exists. Provide a physical/visual recording indicator, clear pause/stop, role-specific notice and a manual alternative. No voiceprint or speaker biometric is used to authenticate staff.

## 2. The capture pipeline

Separate the following stages and persist the lineage between them. Each stage is independently versioned, observable and replayable where policy allows.

1. **Identity and context resolution:** authenticate the user; resolve tenant, facility, purpose, current assignment, patient and encounter scope through Core. Patient association is explicit. A voice transcript must never select or merge a patient by similarity alone.
2. **Capture authorization and notice:** resolve the institution-approved capture policy for location, mode, purpose, patient/staff notice, legal basis and retention class. Store the applicable policy revision and notice disposition. If a patient declines or the policy does not permit recording, immediately offer structured/manual capture without penalty.
3. **Audio acquisition:** acquire audio from an approved device and local service. Show active recording status and duration. Handle device permission denial, clipping, noise, interrupted network and storage exhaustion as visible capture states.
4. **Protected source custody:** when the approved policy retains audio, store the original audio as an encrypted object, outside PostgreSQL. Persist object ID, SHA-256, byte size, codec, duration, timestamp, device and key ID in a custody manifest. When the approved policy does not retain audio, do not write an unapproved audio object; retain only the permitted minimal evidence and transcript provenance. Do not silently change retention based on model preference.
5. **Segmentation and speech processing:** voice activity detection and segmentation, optional speaker diarization, language detection and ASR run through a provider-neutral adapter. The on-premises local model is the default target. External processing is disabled unless the institution authorizes provider, region, purpose, security, retention, contract and data-egress controls.
6. **Transcript generation:** create a separate immutable transcript revision with word/segment timestamps, locale, ASR adapter/model/version, decoding configuration, vocabulary/terminology version and quality warnings. Keep original utterance text available where allowed. Never normalize away negation, uncertainty, temporality, laterality, quantities or speaker ambiguity.
7. **Clinical concept extraction:** convert transcript spans into schema-validated candidates for typed domains (e.g. observation, nursing assessment, clinical document, medication reconciliation). Each candidate references an exact transcript span and audio segment, with model/version, terminology mapping, confidence and ambiguity flags.
8. **Deterministic validation:** validate units, allowed codes, value ranges, duplicate or conflicting source facts, time context, patient/encounter linkage, required fields and policy rules. This checks structural plausibility, not clinical truth. Out-of-range values are surfaced, never silently clamped.
9. **Human review:** the authorized professional reviews the original audio/transcript and candidate fields, corrects or rejects each material item, resolves uncertainty and confirms the correct patient/encounter. Review decisions are actor-attributed and versioned. High-risk fields cannot be bulk-accepted on the basis of one overall confidence score.
10. **Domain command:** only an accepted candidate can enter the owning domain through a typed, authorized command with expected record version and idempotency key. Note signing, medication prescribing, result verification and other consequential action use their own separate professional workflows.
11. **Event publication and longitudinal projection:** the domain commit, audit and outbox event are atomic. The patient/encounter timeline shows the approved fact and points to its source and prior revisions. Rejected/uncertain candidates remain appropriately classified and do not become negative findings.
12. **Correction and amendment:** corrections append a new candidate/review/document version with parent reference. A signed note is never overwritten. A changed ASR model does not rewrite previously accepted clinical content without a governed amendment process.

## 3. Preserve meaning, uncertainty and clinical semantics

For each structured fact capture:
- exact source transcript or segment reference and character/time offsets;
- value, value type, unit and code system/code where applicable;
- negation, uncertainty, conditionality and patient-reported vs clinician-observed status;
- clinically relevant effective time and capture/record time;
- anatomical site, laterality and body context;
- actor/speaker attribution status, including "speaker unknown";
- source system, device, ASR/extraction adapter and version;
- terminology mapping and template/policy version;
- reviewer, review time, decision, correction reason and expected source/document version.

Keep these states distinct: affirmed, negated, suspected, uncertain, historical, resolved, pending confirmation, not asked, not applicable, patient declined, unable to obtain, unknown and corrected. "Not heard" is not "no symptom". "No mention of allergy" is not "no known allergies". If a value cannot be heard, do not synthesize a plausible value.

Do not let a generic language model infer a dose, route, frequency, unit, test, laterality or diagnosis from incomplete audio. Numeric values and medication terms need domain-specific validation and explicit review. High-risk uncertain candidates should be blocked from promotion and routed for clarification.

## 4. Clinical note generation and source fidelity

A generated note is a draft view over approved or clearly marked provisional facts. It must not hide whether content came from:
- patient-reported statement;
- professional observation;
- imported record;
- external system;
- device measurement;
- model-generated summary or draft.

Each sentence/section should be traceable to one or more source segments/facts. A summary should not invent a normal finding, negative review-of-systems item, diagnosis, medication or plan. Preserve the source record separately from the derived note. The clinician remains the author/signatory of the accepted record according to institution policy.

Do not calculate "clinical correctness" as a single note-completeness score. Completeness can be high while content is wrong. Display missing critical sections, conflicts, unsupported spans and stale evidence independently.

## 5. Voice processing topology

Within the institutional boundary:

- browser/mobile/bedside capture client obtains an approved capture token and sends bounded encrypted audio chunks to a local Capture API;
- Capture session service binds device, actor, patient/encounter, policy and notice references;
- encrypted media custody adapter stores the original object under an institution-managed key provider;
- asynchronous workers perform segmentation, ASR, diarization and extraction using replaceable local model adapters;
- candidate validation service applies deterministic schemas, coding and domain checks;
- review inbox presents side-by-side audio/transcript/candidates for the authorized professional;
- domain services persist accepted facts/documents and emit audit/outbox events;
- operations telemetry measures queue depth, latency, failures and quality without copying clinical content into logs.

The workers need leases, fencing, bounded retries, backpressure, cancellation, dead-letter quarantine, idempotent output and model/version pinning. A worker failure must never create a partially approved note. Users need visible states such as captured, queued, transcribing, needs review, rejected, approved, failed and expired. Text/manual workflow must continue if the speech service is unavailable.

Model selection is postponed until an institution-representative benchmark. Compare word-level recognition and clinical task-level harm, Spanish-Mexico coverage, accent and code-switch performance, latency, memory/GPU needs, licensing, offline operation, privacy, support and failure behavior. No current vendor or model is selected.

## 6. Data custody, privacy and access

- No audio capture in a room or workflow simply because the user is signed in.
- No audio recording without the policy-defined notice and legal authorization. The exact legal basis, patient notice, staff notice, consent requirement and exception must be decided by institution counsel and privacy governance for each intended use.
- Do not record unrelated conversations or other patients. Prefer close-talk microphones, directional devices, push-to-talk and segmented questions over room-wide ambient capture.
- Audio and transcript are sensitive clinical evidence; store under separate access and retention classes.
- Encryption keys are held by the institutional KMS/HSM/key provider; do not persist raw keys in the application database, source repository or model container.
- Audio, transcript, intermediate features and candidate values each need an explicit retention and deletion disposition. A transcript is not necessarily a substitute for the legally required source record.
- Keep access audit separate from content provenance. FHIR Provenance describes creation/revision/signature lineage; AuditEvent describes access/use and security-relevant activity.
- Do not send audio/transcript to public model APIs, third-party analytics, crash reports or developer tools without explicit institution approval and an approved data-flow agreement.
- Offline capture must encrypt local data, bind it to user/session/device/patient context, expire safely, avoid shared-device residue and reconcile conflicts. A lost device must allow remote revocation and key invalidation.

## 7. Speech quality evaluation: measure clinical harm, not only WER

Word Error Rate (WER) is necessary but insufficient. A system can have low WER and still omit a critical medication or negate a finding incorrectly. Build a role- and workflow-stratified evaluation corpus using synthetic, licensed, consented or properly de-identified data as approved; establish a clinician-reviewed reference before measuring a model.

Measure at least:
- word error rate and character error rate;
- clinical concept precision, recall and F1 by concept class;
- critical omission rate and unsupported insertion/hallucination rate;
- negation, uncertainty, temporality and laterality error;
- medication name, dose, route, frequency and allergy error;
- numerical value, decimal, unit and reference-range error;
- patient/encounter linkage error;
- speaker attribution/diarization error;
- clinically significant meaning-change rate;
- reviewer correction/rejection rate, by field and model version;
- capture-to-review and capture-to-accepted-record latency;
- failure/recovery rates under noise, accent, interruption, network loss and peak workload.

Report confidence intervals and separate controlled dictation from multi-speaker conversation. Stratify by role, service, Mexican Spanish accents/regions, background noise, microphone and scenario. Do not use a single aggregate score to conceal weak performance in a high-risk subgroup.

Clinical acceptance criteria are not invented in this architecture. A clinical safety committee must predefine acceptable error thresholds per use case, with critical-error categories that require zero tolerance for automatic promotion. The gate is based on task-level performance and prospective workflow evaluation, not vendor marketing claims.

## 8. Research implications

Published evaluations document material errors in clinical speech pipelines:
- A systematic review of speech recognition for clinical documentation found wide accuracy variation across controlled dictation and conversational settings, with issues including accents, multiple speakers and medical terminology.
- A 2025 evaluation framework for medical conversations examined ASR, diarization and note generation and showed how transcript/diarization errors can propagate into generated documentation.
- A 2026 pragmatic pilot evaluating ambient documentation reported omissions, hallucinations and a small but important set of serious or imminent-risk errors in reviewed notes; the authors emphasized careful clinician review.

These results do not prove that every model or deployment performs poorly. They do demonstrate that a model benchmark from a quiet office cannot be generalized to bedside conversation, multiple speakers or emergency conditions. MEDFLOW must evaluate the actual intended use before activating it.

## 9. Staged release

**Stage V0 — Typed manual capture:** structured forms, templates, provenance, identity/encounter binding, audit and review work.
**Stage V1 — Push-to-talk dictation:** one authenticated speaker, one approved device, one user-controlled session, transcript-only draft, manual correction.
**Stage V2 — Structured candidate extraction:** limited domains such as nursing observations or history fields, with source spans and field-level review.
**Stage V3 — Multi-speaker/interprofessional use:** handoff and consult capture only after diarization and speaker-identity limitations are benchmarked. Speaker labels alone do not identify a professional.
**Stage V4 — Ambient/scribe research:** separate approved research and clinical-governance gate, prospective human-factors evaluation, privacy impact assessment, explicit local deployment and shadow mode first. Do not make ambient recording the default workflow.

No stage can advance based on a demo alone. Each requires offline evaluation, workflow simulation, accessibility testing, threat modeling, reviewer agreement, safety case, operational recovery, legal/privacy approval and institution sign-off.

## 10. Acceptance checklist

- [ ] Explicit recording start/stop, indicator, notice and manual alternative.
- [ ] Session is bound to authenticated user, institution, purpose and correct encounter.
- [ ] Source audio retention is policy-driven, encrypted and recoverable where retained.
- [ ] Transcript and candidate values are versioned and linked to exact evidence spans.
- [ ] Uncertainty and negation are preserved; no silent inference of missing values.
- [ ] Medication, allergy, dose, unit, decimal, laterality and critical values require explicit review.
- [ ] A candidate cannot write directly to the database or become a signed note.
- [ ] A source correction creates a new version and preserves prior lineage.
- [ ] Audit, Provenance, RLS and object authorization cover every stage and worker.
- [ ] Metrics include clinically meaningful errors, not only WER.
- [ ] Outage, queue-full, failed-model and lost-device fallbacks are exercised.
- [ ] Legal/privacy and clinical governance authorize the exact workflow before production.

## 11. References

See docs/research/workforce-interop-voice-evidence.md for the source register and the evidence-to-design mapping. Mexico-specific privacy and health-record determinations remain institution/counsel responsibilities; this engineering design is not a legal opinion.
