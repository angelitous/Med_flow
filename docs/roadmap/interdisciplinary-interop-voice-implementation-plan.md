# MEDFLOW — Implementation plan: interdisciplinary operations, interoperability and voice capture

**Version:** 1.0.0 · **Review baseline:** 2026-12-18
**Parent:** feat/onprem-lifecycle-security-20261218 (PR #24)
**Status:** dependency-ordered execution baseline. This plan contains no invented hospital owners, delivery dates, partner products or production acceptance.

## 1. Scope

Extend MEDFLOW from the existing Core/ADT/Capture/workflow/on-prem prototype into a coordinated hospital operating platform. The work is organized into independently verifiable vertical slices. It does not assume that all hospital systems are replaced or that all domains become active at once.

The initial priority is a shared hospital context and team workflow connecting residents, interns, attendings, nurses, porters/camilleros, laboratory and imaging departments. The first end-to-end pilot should be chosen with one hospital after system discovery; it is not pre-selected here.

## 2. Current repository evidence and limits

The development stack through PR #24 contains:
- modular monolith and Ports-and-Adapters baseline;
- PostgreSQL Core with OIDC JWT verification, server-resolved tenant/facility/purpose/role/permission context and forced RLS;
- opaque patient references, ADT encounter lifecycle and bed allocation;
- transactional audit, outbox/inbox patterns, idempotency and optimistic concurrency;
- supervised synthetic Capture intake, encrypted media custody adapter, media manifest/quarantine and reconciliation primitives;
- patient identity candidate reconciliation and separate adjudicator flow;
- durable workflow/task runtime, Safety Hook stage progression, role-based task handoff and SLA/retry/dead-letter processing;
- synthetic hospital environment and institutional bootstrap/profile registry;
- on-prem installation/security workflows, PostgreSQL backup/restore drill and release/upgrade/rollback scripts.

This does not demonstrate:
- actual hospital IdP or HR/credential provisioning;
- authoritative practitioner, nurse, intern, resident and porter roster/shift directory;
- live secure messaging or an acknowledged specialist-consultation workflow;
- clinical SBAR handoff and transfer-of-care attestation;
- durable porter dispatch/transport workflow;
- real HIS/ADT, LIS, RIS, PACS, pharmacy or biomedical/device integration;
- production speech capture/ASR or clinically validated structured extraction;
- media-object backup and KMS/HSM recovery integrated into the runtime;
- institutionally approved PHI, privacy and clinical safety validation;
- independent penetration test, institutional RPO/RTO and second-hospital acceptance.

No production PHI should be entered until the gates in PR #24 and the present plan are satisfied.

## 3. Workstreams and sequence

### W0 — Freeze the evidence and system-of-record map

**Purpose:** prevent accidental duplicate authority before adding more connectors.

Deliverables:
- partner inventory and system owner;
- field/resource authority matrix for identity, ADT, beds, tasks, notes, laboratory, imaging, medication, staff roster and messaging;
- data classification and permitted direction per partner;
- contract/profile registry, vocabulary map and version policy;
- network/data-flow and trust-boundary diagrams.

Acceptance:
- every mapped resource has one declared source of truth or a formally approved MEDFLOW-owned write boundary;
- conflicts, stale data, late events, duplicates and correction events have documented behavior;
- a partner capability probe cannot trigger patient queries or write-back.

### W1 — Workforce identity, credential and assignment Core

**Purpose:** supply the directory and contextual permissions required by every downstream workstream.

Deliverables:
- Practitioner/workforce registry bound to institutional identity without equating login with professional authority;
- practitioner role, specialty, credential references and supervisory relationship;
- time-bounded facility/department/service/location/shift assignment;
- on-call roster, coverage window, escalation chain and source freshness;
- role/permission mapping for intern, resident, attending, nurse, nursing supervisor, porter, lab, imaging, pharmacist and administrative roles;
- lifecycle workflows for start/end shift, leave, transfer, suspension, revocation and expired credential.

Acceptance:
- stale/expired assignment cannot grant a privileged operation;
- resident/intern limits and supervising clinician are institution-configurable;
- porter access is task-bound and reveals only minimum transport context;
- directory can be searched by specialty, service, location, availability and coverage;
- cross-tenant, cross-facility, wrong-purpose and expired-shift access tests deny;
- audit identifies both the authenticated actor and the active workforce assignment.

Dependency: institutional identity provisioning and an approved source for workforce/credentials/roster.

### W2 — Internal communication and specialist consultation

**Purpose:** connect the directory to a durable, auditable messaging and consult workflow.

Deliverables:
- on-prem inbox and local real-time delivery channel;
- encrypted message body and PHI-safe notification metadata;
- recipient routing to individual, role inbox or service/on-call pool;
- delivery/read/acknowledgement states and urgent escalation;
- consultation lifecycle with question, reason, priority, evidence references, due time, accept/decline, response and closure;
- no-ack SLA event and backup recipient route;
- message search limited to authorized scope and governed retention.

Acceptance:
- message accepted by server is not represented as delivered/read/acknowledged;
- consult routed to a service uses the approved current on-call roster and displays roster freshness;
- critical acknowledgement timeout becomes a durable escalated task;
- duplicate/replayed message has no duplicated side effect;
- no PHI appears in URLs, logs, analytics, dead-letter metadata or OS notification previews;
- tested on hospital LAN under disconnected WAN and degraded internal service conditions.

Dependency: W1 workforce and on-call directory; PR #22 SLA worker can be reused after domain-specific extension and tests.

### W3 — Clinical handoff and transfer of responsibility

**Purpose:** implement clinical handoff separately from the existing task-custody handoff.

Deliverables:
- SBAR payload with patient/encounter, sender and recipient care team;
- relevant approved facts/evidence and unresolved items;
- medications, pending lab/imaging, devices/lines/drains and safety precautions where relevant;
- recipient acknowledgement, acceptance/decline, source responsibility, effective handover time and amendment history;
- downtime/emergency exception procedure.

Acceptance:
- sender remains owner until accepted, unless approved emergency policy applies;
- partial/missing SBAR data is visible; no AI-generated field is silently accepted;
- clinical responsibility changes only through a validated command and authorized actor;
- pending critical results/tasks remain visible to receiving team;
- tests cover decline, timeout, double acceptance, stale encounter version and concurrent updates.

Dependency: W1 workforce, W2 directory/inbox and domain-specific clinical governance.

### W4 — Porter / patient movement workflow

**Purpose:** connect bed/location operations to safe, trackable transport.

Deliverables:
- location hierarchy and exact origin/destination references;
- dispatch queue and eligible on-duty porter assignment;
- state machine for requested, assigned, accepted, at-origin, picked-up, in-transit, arrived, received, cancelled and exception;
- minimum-necessary mobility, isolation, oxygen/monitoring and escort flags;
- identity confirmation, transfer receipt and task-bound access expiry.

Acceptance:
- porter sees only the minimum information required;
- wrong patient, wrong location, missing escort/equipment, stale bed or canceled request blocks completion and creates exception;
- transport state and bed/ADT state reconcile without multiple owners;
- timestamps, actor and source are retained for every state transition.

Dependency: W1 assignments, W3 care-team context and bed/location authority map.

### W5 — HIS, laboratory and imaging connectors

**Purpose:** connect systems by their source-owned domain contracts, not direct cross-database writes.

Deliverables:
- partner registry and interface engine/adapter boundary;
- FHIR REST and HL7 v2 adapters according to partner capability;
- Laboratory adapter based on the partner's supported IHE PaLM LTW transactions;
- Radiology adapter based on partner IHE Scheduled Workflow.b/DICOM capabilities;
- DICOMweb retrieval gateway with resource-scoped authorization;
- source identifier crosswalk, terminology/UCUM mapping and reconciliation console;
- critical-result and critical-imaging acknowledgement/follow-up tasks.

Acceptance:
- source authority and direction are explicit for every field/resource;
- test duplicate, late, corrected, out-of-order, invalid-patient and replay scenarios;
- LIS verified result and PACS image objects remain source-authoritative;
- patient reconciliation failure quarantines data rather than attaching it to the wrong encounter;
- partner conformance tests and institution sign-off completed before write-back.

Dependency: W0 authority map and W1 identity/assignment; no partner products or profiles are assumed.

### W6 — Typed clinical documents and record lifecycle

**Purpose:** complete the target that voice and structured capture write into.

Deliverables:
- durable clinical-document repository and template registry;
- draft, review, sign, amend, supersede and entered-in-error states;
- verified professional attestation with signature authority and fresh document version;
- evidence references to capture, transcript, observations and external results;
- completeness/consistency checks that distinguish error from warning and preserve unknown/not-asked states.

Acceptance:
- signed records are append-only through amendments;
- AI/transcription cannot create a signed/approved record;
- every fact is traceable to source and reviewer;
- clinical record and document retention follow institution-approved legal requirements.

Dependency: W0 provenance policy and W1 professional authority.

### W7 — Voice V0/V1: explicit capture and dictation

**Purpose:** make first-contact voice capture available without ambient recording.

Deliverables:
- capture session contract, policy/notice gate, explicit push-to-talk UI;
- encrypted audio handling where retention is approved;
- local ASR adapter interface and immutable transcript revisions;
- transcript-only draft with manual correction and source timestamps;
- visible processing states and manual fallback.

Acceptance:
- no mic opens without explicit user action and approved policy;
- session is bound to authenticated actor and selected encounter;
- external egress is disabled unless approved;
- worker crash, offline capture, queue saturation and device loss are exercised;
- transcript is never directly committed as a signed clinical fact.

Dependency: W1 identity, PR #24 completion of media-object backup/key recovery, W6 note repository and institutional privacy review.

### W8 — Voice V2: structured candidate extraction

**Purpose:** move from text dictation to data-quality-aware structured capture.

Deliverables:
- candidate extraction for a bounded use case such as nursing assessment or history;
- exact transcript span, audio segment, ASR/extraction model and terminology mapping version;
- typed candidate contracts, deterministic validators and field-level review;
- metrics and model evaluation report stratified by Mexican Spanish, role, service, accent and environment.

Acceptance:
- critical fields require explicit confirmation;
- ambiguous input remains unknown/needs clarification;
- no silent normalization of negation, time, laterality, dose or units;
- clinical error categories and confidence intervals are reported;
- prospective shadow-mode and human-factors review are passed.

Dependency: W7, W6 and adjudicated benchmark data.

### W9 — Cross-role integrated vertical slice and second-site repeatability

**Purpose:** prove that the architecture reduces handoff friction in a defined hospital workflow.

Candidate workflow to co-design with the first institution:
Admission -> nursing intake -> resident assessment -> attending review -> lab/imaging order -> result return -> specialty consult -> porter transport -> SBAR shift handoff -> discharge/closure evidence.

Acceptance:
- all participating roles complete the workflow with appropriate least privilege;
- every external fact has source authority and freshness;
- all commands/events are idempotent and auditable;
- offline/degraded mode and recovery have been tested;
- clinical, privacy, security, operations and institutional teams sign off;
- installation and configuration can be repeated in a second hospital without a product fork.

## 4. Required implementation pattern for every vertical slice

A feature is not complete when a screen renders. Every slice must ship as a coordinated unit:

1. ADR and evidence statement.
2. Domain ownership and state-transition model.
3. Versioned JSON Schema / API contract and compatibility tests.
4. Database migration with tenant/facility/purpose isolation and least-privilege grants.
5. Domain service and repository with expected-version, idempotency, transaction and error semantics.
6. Authenticated API route and UI workflow.
7. Audit and transactional outbox/inbox support.
8. Security tests for privilege escalation, cross-scope access, object reference tampering, replay and stale versions.
9. Failure/recovery tests: retries, duplicate events, dead letter, outage and restore.
10. Observability without PHI leakage and operator runbook.
11. Simulation, integration test, evidence artifact and release provenance.
12. Explicit prototype/institutional/production readiness label.

## 5. Platform-wide invariants

- On-premises and hospital-LAN operation is the baseline; public SaaS is never a hidden runtime requirement.
- One domain owns each write model. Cross-domain updates use typed commands or versioned events.
- PostgreSQL remains the structured transactional authority for MEDFLOW-owned data; original media stays in encrypted object custody.
- Domain facts preserve source, author, effective/recorded time, version, status, provenance and correction lineage.
- RBAC is combined with ABAC/context: patient relationship, purpose, facility, assignment, specialty, operation and current policy.
- Every clinical result and image object remains controlled by the source system unless the institution formally appoints MEDFLOW as that system of record.
- All AI output remains a candidate until domain-specific authorized acceptance.
- No autonomous diagnosis, prescribing, treatment, triage override or clinical signing.
- Local network does not mean trusted network. Validate subject, device, service and resource authorization.
- Real PHI is blocked until the institutional privacy/legal, identity, encryption/key recovery, backup, audit, security and clinical safety gates are accepted.

## 6. Go-live blockers inherited from the current stack

The next feature branch must not obscure PR #24's outstanding items:
- backup/restore of encrypted media objects and KMS/HSM key recovery;
- signed base-image digest and operating-system SBOM;
- external TLS, IdP and MFA acceptance;
- authorized independent penetration test, DAST and security alert review;
- branch protection/rulesets and required reviews;
- institution-approved RPO/RTO and integrated disaster recovery exercise;
- production installation and second-hospital acceptance.

A feature PR may pass its tests while the product remains blocked from live patient data.

## 7. Definition of pilot success

The first institutional pilot must choose a bounded workflow and establish a pre-implementation baseline. Report:
- median and 90th percentile task/consult/handoff acknowledgement time;
- overdue task and unresolved-result rate;
- patient/encounter mismatch and correction rate;
- transport turnaround and failed transport rate;
- data freshness and integration reconciliation error rate;
- note completion time and clinician correction burden;
- voice critical omission/insertion/medication error rate;
- access-denied and inappropriate-access event rate;
- uptime, event backlog, restore time and recovery-point loss.

Targets must be jointly established with the institution after baseline measurement. A global "100% data perfection" promise is not a valid acceptance criterion.
