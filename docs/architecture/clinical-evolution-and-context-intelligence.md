# MEDFLOW — Clinical evolution, contextual documentation and longitudinal intelligence

**Status:** proposed target architecture and acceptance baseline. It is not an implemented or clinically validated diagnostic system.
**Architecture parents:** ADR-014 (governed AI), ADR-019 (interdisciplinary coordination), ADR-020 (supervised voice capture), NOM-004-SSA3-2012 and partner-specific FHIR / terminology profiles.
**Core invariant:** MEDFLOW may assemble, validate, compare, summarize and suggest; only an authorized health professional can attest to the clinical interpretation and sign the clinical record.

## 1. Objective

Build a clinical evolution system that helps the care team capture what happened, understand what changed, interpret the available evidence and communicate the current clinical state. Support voice, keyboard, structured forms, imported documents and approved device observations. The user may use any one method or move between them during the same encounter.

The target is not maximal note length or maximal field count. It is maximal **decision-relevant, source-verifiable and temporally coherent information**, with uncertainty and missingness represented explicitly.

The system must:
- reduce re-entry and fragmented chart review;
- make new facts distinguishable from historical or copied material;
- reveal contradictions, stale facts and unresolved questions;
- preserve the clinical reasoning that led to a decision, including uncertainty and alternatives considered;
- support specialty-specific documentation without multiplying near-identical forms;
- create a source-linked longitudinal patient timeline;
- ensure that generated prose never silently becomes an approved clinical fact.

## 2. Record and evidence model: four separate layers

Never collapse a recorded statement, normalized fact, clinical interpretation and signed note into one mutable text field.

### Layer A — Source evidence

The original item as received or captured:
- audio session and retained audio object, subject to approved policy;
- original transcript revision;
- free text typed by a professional;
- structured field entry;
- laboratory result, imaging report, document or approved device measurement;
- source system, source identifier, source version, digest and acquisition/capture time.

Source evidence is immutable after acceptance into custody. Corrections create a new version or an amendment, never a destructive replacement.

### Layer B — Normalized fact candidate

A typed proposition extracted or entered from evidence. It must carry:
- subject and encounter linkage;
- concept code and code system when available, plus the original local code/display;
- typed value and unit where relevant;
- clinical effective time, observed/captured time and recorded time;
- source reference and exact source span, page, region or structured-field path;
- author/actor, source system, transformation adapter and version;
- certainty, negation, temporality, laterality, patient-reported vs observed status;
- candidate state: pending, accepted, rejected, disputed, corrected, entered-in-error or unknown.

A candidate may not be treated as a verified Condition, Observation, allergy, medication or clinical assertion until it passes the owning domain's acceptance policy.

### Layer C — Professional interpretation

The responsible professional's assessment:
- active problem list with status and evidence;
- clinical synthesis of current and historical information;
- working diagnosis and differential where appropriate;
- interpretation of important positive and negative findings;
- assessment of disease trajectory and treatment response;
- uncertainty, competing explanation and what information is still needed;
- decisions, rationale, escalation, consult or follow-up plan.

The system may offer a structured prompt or evidence bundle. It cannot create an asserted diagnosis or pretend that a clinician performed an examination or considered a differential when the source does not show that.

### Layer D — Attested clinical document

A note progresses through explicit lifecycle states:
draft -> needs_review -> reviewed -> signed -> amended/superseded/entered_in_error.

Signing binds the professional identity, current institutional privilege, purpose, encounter, document version, time and cryptographic/digital attestation as approved by the institution. A generated draft cannot sign itself. Signed documents are amended by a new, linked record; they are never silently overwritten.

## 3. Clinical evolution workspace

### 3.1 Adaptive input modes

Offer the following modes in the same encounter:
1. **Push-to-talk voice:** explicit start/pause/stop; visible recording indicator; approved notice and retention policy; transcript and source timestamps.
2. **Free-text writing:** unrestricted clinician-authored narrative, with optional assistance to organize it.
3. **Structured forms:** role-, note-type-, service- and workflow-specific data elements.
4. **Hybrid reconstruction:** combine spoken narrative, typed corrections, verified measurements and selected prior evidence into one draft while retaining source identity for every item.
5. **Manual-only:** bypass AI and templates entirely where the professional chooses, or when the system is unavailable.

Do not make microphone capture mandatory. No always-on recording. If the user declines or recording is not allowed, manual/structured capture remains available.

### 3.2 Reconstruction, not fabrication

A clinician may speak in fragments, type rough notes or paste a source document. A reconstruction service may:
- correct spelling and punctuation;
- expand approved abbreviations using an institution-controlled terminology dictionary;
- organize content into the selected note type;
- separate subjective history, objective findings, assessment and plan;
- identify duplicate or contradictory information;
- suggest a concise summary of new events since the last signed note;
- propose where a source-linked fact should appear.

It must not:
- invent normal findings, negatives, examination results or patient denials;
- infer an unrecorded dose, route, frequency, result, laterality or diagnosis;
- convert a historical problem into an active problem without evidence;
- convert a suspected diagnosis into a confirmed diagnosis;
- change clinical meaning while paraphrasing;
- replace the original input or erase contradictory evidence.

The review UI shows the original input, proposed reconstructed note, changed sections, each fact's source and every unresolved warning. Clinicians can accept, edit or reject at paragraph/fact level. A "reconstruct" command never implies "approve" or "sign".

### 3.3 Progress note structure

The base evolution model is problem-oriented and can render to SOAP or the institution's approved format. A typical daily inpatient evolution includes:

- encounter identity, responsible professional and note time;
- interval history: what changed since the last assessment;
- relevant patient-reported symptoms and events;
- objective findings and current vitals, each with time/source;
- new and clinically relevant laboratory, imaging and procedure results;
- problem-by-problem assessment, including trajectory and uncertainty;
- differential/alternative explanation where clinically appropriate;
- plan per problem, including tests, treatment, monitoring, consult, precautions and follow-up;
- response to prior treatment and unresolved tasks/results;
- prognosis when clinically applicable;
- professional author/reviewer/attestation.

The template is not a universal mandatory essay. Requirements are selected using a versioned note policy based on document type, setting, specialty, role, patient age/context and institutional rules.

### 3.4 Mexico-specific documentation baseline

NOM-004-SSA3-2012 is the primary Mexican clinical-record baseline to map into the institution's approved templates. Among its requirements:
- outpatient evolution notes are tied to the patient's clinical state and cover evolution/update, relevant vitals, relevant results, diagnoses/problems, prognosis and treatment/indications; medication indications include dose, route and periodicity;
- hospital evolution notes are required at least once a day;
- consultation requests and the consulted specialist's note are separately documented; the specialist note includes diagnostic criteria, study plan and diagnostic/treatment suggestions;
- notes carry required patient identification, date/time, author and applicable signature;
- confidentiality and integrity remain mandatory.

MEDFLOW must map these requirements to document type and institution policy, not blindly demand every field for every role or every encounter. Legal and institutional counsel must validate the applicable rule set and electronic-signature implementation before production.

## 4. Longitudinal clinical timeline

Construct a temporal graph/read model across encounters and domains. Core elements include:
- Conditions/problems and their lifecycle: suspected, confirmed, active, resolved, inactive, ruled out, entered-in-error;
- symptoms and findings with onset, end, recurrence and uncertainty;
- Observations and trends with units, method, reference range and source;
- medications: prescribed, reconciled, dispensed, administered, held, stopped and patient-reported states kept distinct;
- procedures and diagnostic studies;
- Laboratory Specimens, Observations and DiagnosticReports;
- ImagingStudy and source report references;
- consultations, tasks, care-team handoffs and follow-up outcomes;
- patient preferences, declined care and context relevant to treatment decisions where lawfully recorded.

Every timeline fact must distinguish:
- clinical/effective time (when it applied to the patient);
- observation/capture time (when it was observed or spoken);
- recording/ingestion time (when the system received it);
- source-system time and source version;
- verification state and freshness.

Do not order the patient's medical history by database insertion time alone. Late-arriving lab results, amended reports, backdated histories and corrected notes must retain their true temporal meaning and their recording history.

### 4.1 Contradiction and reconciliation

Examples: a note says "afebrile" while a contemporaneous measured temperature is elevated; a prior chart says "no known allergy" while a later source records a reaction; a copied problem list says disease active after a specialist documented it resolved.

The system must show both facts with their times, sources and states. It may classify a possible conflict and propose the relevant owner/reviewer. It must not silently choose the newest text, majority of mentions or highest model confidence as the truth.

### 4.2 Disease understanding and knowledge layer

Separate a patient-specific clinical state from general biomedical knowledge:
- **Patient state:** source-backed facts and professional interpretations for one person.
- **Knowledge assets:** institution-approved guidelines, pathways, terminology, disease definitions and clinical evidence, with publisher, version, effective date, specialty and evidence strength.
- **Analytical phenotypes:** research or quality cohorts defined by explicit, versioned inclusion/exclusion criteria and validated on local data.

Models may help map candidate facts to controlled concepts and retrieve approved knowledge. They must show the evidence and version that supports each suggestion. A mention of a disease in a narrative is not proof of a confirmed disease. A population phenotype is not a clinical diagnosis. MEDFLOW must not train disease models on live clinical data without governance, lawful purpose, privacy controls, dataset provenance, bias assessment, external validation and institutional approval.

## 5. Context bundle for clinical decisions

Before a consequential decision or specialist consultation, the system may assemble a permission-filtered context bundle:
- reason for the current encounter and specific question;
- chronology of the current illness and relevant prior episodes;
- relevant history, comorbidities, surgeries, allergies and medication state;
- current and trending vitals/observations;
- pertinent tests, reports and imaging references, including negative results where meaningful;
- treatment already attempted and observed response;
- current assessment and differential as entered by the responsible clinician;
- pending work, unresolved critical results and previous specialist advice;
- relevant preferences, contraindications and care goals where authorized;
- missing, conflicting, stale or low-confidence information.

The bundle is not a new source of truth. Every fact links back to an authoritative record. The user can expand the source and correct a mistaken link. A summary must disclose its as-of time and coverage gaps.

## 6. Clinical reasoning support: prompt the right questions without pretending to diagnose

Prompts are contextual and optional unless a separate, approved safety policy makes a specific datum mandatory for the transaction.

Possible prompts:
- Does the chronology fit the working diagnosis?
- Which important findings support it?
- Which findings do not fit or remain unexplained?
- Are there reasonable alternative explanations worth considering?
- What relevant information is missing or stale?
- Has the patient changed since the previous assessment?
- Is a test result still pending and who owns follow-up?
- What would trigger escalation or reassessment?
- Is the requested specialty/diagnostic question explicit?

These are cognitive aids, not a universal diagnostic checklist. AHRQ's evidence review found mixed effects of diagnostic checklists and potential harms including time pressure and overdiagnosis. Prompts must be tested with real users and real case mix, and must not interrupt emergency care indiscriminately.

## 7. Adaptive completeness policy

Every field in a note or request receives one of five classifications from an approved, versioned policy:

- **Hard requirement:** needed to protect identity, authorization, transaction integrity or a clearly defined high-risk clinical action. If absent, block that specific non-emergency action.
- **Context-required:** required for a particular note/request type or clinical context. User may record a valid exception state and reason when genuinely unavailable.
- **Suggested:** clinically useful prompt; may be skipped without blocking.
- **Conditional:** appears only when a known context applies, e.g. a medication order, procedure or specific risk factor.
- **Not applicable / not assessed / unknown:** explicit states, not empty values and never silently converted to a negative finding.

Use risk, not word count. A short, well-supported consultation question may be sufficient; a long narrative may still omit the key decision question.

### 7.1 Emergency bypass

An emergency workflow cannot be blocked by ordinary documentation-completeness rules. It records the minimum safe context available, the bypass actor, reason, time and unresolved items. Missing detail becomes a follow-up task after the immediate safety action. The system must never require a lengthy differential, a voice recording or an administrative census field before urgent care can proceed.

### 7.2 Role and supervision rules

An intern/resident's scope and required supervisor co-review derive from institutional credentials, assignment, rotation, privileges and policy. Do not infer authority from a typed title. A note author, reviewer, co-signer and consultant remain distinct actors. Nursing and porter activity is recorded within their own scope and must not be rewritten as physician findings.

## 8. Quality improvement without punitive documentation scores

MEDFLOW should use structured feedback to improve the workflow and the quality of clinical thinking, not to maximize clicks or word counts.

Use team-level and service-level indicators such as:
- percentage of notes with the required, applicable core elements;
- clinically material omission / contradiction rates identified in review;
- percentage of decisions traceable to current source evidence;
- copied-forward content that was revalidated vs stale content carried forward;
- consult/request return rates by reason and the time to complete missing context;
- critical result acknowledgement and follow-up closure;
- note generation correction burden and clinician review time;
- unreviewed AI candidate count and false acceptance/false rejection;
- rates of appropriate exception use, stratified by case complexity and workload;
- patient outcomes and safety events, with case-mix adjustment and appropriate caution.

Do not:
- rank individual clinicians by raw completion percentage;
- attach bonuses or penalties to note length, field count, diagnosis count or model confidence;
- interpret "not assessed" as a quality failure without examining why;
- reward low referral/consult volume without measuring unmet need or access;
- penalize escalation, second opinions, uncertainty or appropriate specialist rejection.

Provide private, supportive feedback, service-level improvement experiments, staff co-design and non-punitive case review. Any incentive program requires independent evaluation of gaming, risk selection, inequity, documentation burden and patient outcomes before adoption.

## 9. AI architecture and authority

Use the provider-neutral, on-premise MEDFLOW AI Gateway defined in ADR-014. Clinical AI receives a permission-filtered context bundle and returns typed, source-linked candidates. It has no direct SQL, unrestricted file, external network or clinical signing authority.

Each output records model/provider version, prompt/template version, retrieval references, evidence, uncertainty and reviewer disposition. Deterministic schema/policy checks precede human review. The clinical domain owns persistence and state transitions.

Release sequence:
1. deterministic structured/manual note workflows;
2. transcription-only draft with human correction;
3. source-linked extraction into candidate fields;
4. problem-based longitudinal summaries with evidence links and explicit gaps;
5. limited contextual decision-support prompts in shadow mode;
6. prospective, institution-approved evaluation before any workflow automation is enabled.

## 10. Safety and evaluation

Use adjudicated, institution-representative reference cases and measure:
- clinically significant omission and unsupported insertion;
- wrong-patient / wrong-encounter linkage;
- wrong temporal attribution, negation, laterality, unit or dose;
- stale-data inclusion and unresolved source contradictions;
- disease-state and certainty misclassification;
- reviewer acceptance, correction and rejection at fact/section level;
- changes in time to review, note quality and task closure;
- effects by specialty, role, age group, accent/language, complexity and shift;
- workload, alert fatigue, overtesting, overdiagnosis and inappropriate referral.

Do not rely solely on word error rate, ROUGE, note length, readability or a single global confidence score. Compare generated summaries against the underlying source record and against clinician-authored practice. Prospective shadow-mode, usability testing, independent review and a safety case are required before activation.

## 11. External standards and evidence

- Mexico NOM-004-SSA3-2012: clinical record and note requirements.
- Mexico NOM-024-SSA3-2012: electronic health record information systems and health information exchange.
- HL7 FHIR resources (partner-versioned): Patient, Encounter, Condition, Observation, DiagnosticReport, MedicationRequest/MedicationStatement/MedicationAdministration, ServiceRequest, Task, CareTeam, Provenance and AuditEvent.
- AHRQ / National Academies diagnostic safety and checklists literature.
- Evidence on EHR copy-forward, note bloat and clinical AI-generated summaries.

A detailed evidence register and citations are in docs/research/clinical-reasoning-census-and-documentation-governance.md.
