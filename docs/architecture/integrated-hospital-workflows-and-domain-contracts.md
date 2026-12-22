# MEDFLOW — Integrated hospital workflows and domain contracts

**Status:** integrated target workflow map. This document defines dependencies and ownership; only explicitly marked Core slices are implemented and synthetically tested. It is not a claim that every hospital module is already operational.

## 1. Operating principle

MEDFLOW is an institution-controlled Hospital Operating System. A modular monolith with explicit bounded contexts is the initial deployment architecture. A screen, workflow template or AI agent is not a source of truth. Each domain owns its records and state transitions; cross-domain coordination uses typed use cases and versioned events, not direct cross-domain table writes.

The institution remains authoritative for patient identity proofing, clinical judgment, clinical signing, medication orders, diagnostic interpretation, resource policy, retention and emergency procedures.

## 2. End-to-end hospital journey

### A. Referral, pre-registration and arrival

1. Receive a referral or registration request from a trusted source adapter.
2. Create a provisional patient record with an opaque MEDFLOW UUID and unresolved identity state.
3. Tokenize incoming external identifiers using a tenant-scoped HMAC keyring. Do not persist raw identifiers in the identity tables, audit records, events or idempotency responses.
4. Compare active and retained key versions. A candidate may be classified as unmatched, same-patient, conflicting or multi-match; it is not a decision.
5. Route ambiguous or new identifier candidates to an authorized reviewer distinct from the proposer.
6. Record an immutable accept/reject/escalate decision with actor, reason, expected version and correlation ID. Acceptance links one identifier; it does not merge patients or certify overall identity.
7. Open the encounter through ADT after required administrative checks.

**Current evidence:** patient/encounter Core and synthetic identity reconciliation are implemented in the development branch; identity APIs, OIDC/PKCE review UI, HMAC tokenization and second-actor PostgreSQL integration tests are connected. Institutional proofing, source trust, identity lifecycle policy and live HIS/registry connectors are not validated.

### B. Admission, bed management and patient movement

1. Check encounter eligibility and admission intent.
2. Resolve the bed request against institution-owned facility, unit, room and bed inventory.
3. Allocate atomically; prevent duplicate active assignments.
4. Record release, transfer and destination acceptance as versioned commands.
5. Derive census and command-center views from authoritative encounter and bed events.
6. Preserve timestamps, actor, source, correlation and correction lineage.

**Current evidence:** Core encounter lifecycle and facility-scoped bed assignment/release are implemented and PostgreSQL-tested. A first durable workflow/task runtime can start a hash-pinned, institution-approved pathway for an encounter, create its initial role-owned task, and expose authenticated inbox/claim/update/escalation routes. A further slice pins an institution-approved Safety Hook policy to the instance, persists evaluation snapshots and permits an explicit graph edge only after current-stage tasks are complete and server-resolved Safety Hook policy allows it; a successful advance creates the next role-owned task. Only patient identity is currently sourced from Core; other safety domains remain unknown until their authoritative connectors exist. Full ED queues, boarding, cleaning, patient transport, transfer orchestration and capacity planning are not yet durable Core workflows.

### C. Capture, source evidence and document custody

1. Register an intake import linked to an opaque patient and encounter reference.
2. Preserve field-level provenance: source system, opaque source reference, source version and observation time.
3. Create a media manifest before object write; store bytes outside PostgreSQL in an institution-controlled object store.
4. Verify object receipt and SHA-256, scan exact bytes, and quarantine until authorized human review.
5. Permit byte reads only after approval; preserve review actor, version and evidence hash.
6. Apply retention dates and actor-attributed legal hold. Tombstone before external deletion and reconcile interrupted operations.

**Current evidence:** synthetic persisted intake, encrypted local object-store adapter, media manifest/quarantine, ClamAV INSTREAM protocol adapter, key-provider port, reconciliation service, retention and legal hold exist in the development branch. No HTTP media endpoint, production ClamAV daemon, vendor KMS/HSM driver, PHI, scheduler leases/backoff/DLQ or institutional retention policy is enabled.

### D. Clinical record and documentation

Target sequence:
1. Create a clinical-document draft linked to an encounter.
2. Attach references to exact approved evidence objects and source versions.
3. Extract or transcribe candidates only through evaluated, institution-approved adapters.
4. Retain source span/page/region, model/adapter version, uncertainty, validation result and reviewer decision.
5. Keep draft, reviewed, signed, amended and superseded states distinct.
6. Require a verified professional identity, applicable authority, fresh record version and explicit attestation for signing.
7. Corrections append lineage; never silently replace signed records.

**Status:** contracts and architecture exist, but a durable clinical-document Core repository, signing/attestation service, amendment lifecycle and end-to-end evidence-linked note workflow remain to be implemented and validated.

### E. Workflow, tasks, handoffs and patient safety

1. A domain event or authorized command starts a versioned workflow instance.
2. Deterministic policy evaluates prerequisites, risk class, authority, due time and escalation.
3. Create durable tasks with owner, role, service, due time, evidence references, idempotency and optimistic version.
4. Persisted Safety Hook policy evaluates server-resolved facts; unavailable domains remain unknown and institution policy may warn, require confirmation, escalate or block.
5. Handoffs require sender, receiver, scope, pending work and acknowledgement.
6. A workflow closes only when its required tasks and domain-specific exit criteria are satisfied.

AI may summarize, classify, prepare drafts or recommend the next task. It cannot grant itself authority, bypass a Safety Hook, sign a record, diagnose, prescribe, triage, discharge or execute a high-impact command. Model confidence is not authorization.

**Status:** the seven-stage clinical pathway kernel, ten Safety Hooks and automation policy classes remain deterministic/pure; an initial persisted task runtime is connected to ADT encounters. The six-stage admission journey and seven-stage clinical pathway remain separate. Evidence-backed stage advancement, integration with the Safety Hook kernel, automated Capture-triggered task creation, clinical-document tasks, durable handoffs, SLA timers and escalation scheduling remain to be implemented.

### F. Diagnostics, procedures and results

Target modules: order intent, scheduling, specimen/accession, lab processing, imaging acquisition, PACS/RIS references, pathology, blood bank, result verification, critical-result acknowledgement and follow-up. LIS/RIS/PACS remain source systems until an explicit interface contract and reconciliation policy say otherwise. No model output may be promoted to a verified result without authorized review.

**Status:** domain workspaces are currently demonstrative; durable order/result resources, external connectors, acknowledgements and safety escalations are not connected.

### G. Medication and pharmacy

Target modules: medication history, reconciliation, formulary, order validation, pharmacist verification, dispensing, administration record, controlled inventory and adverse-event follow-up. Prescription and administration authority must be separately enforced. A stock view is not a dispensing record.

**Status:** demonstration workspace only; no prescribing or dispense endpoint is enabled.

### H. Supply chain, procurement and inventory

Target modules: item master, lot/serial/expiry, stock ledger, par levels, requisitions, purchase approvals, receiving, supplier catalogues, recalls and traceability to service consumption. Inventory movements must be idempotent and append-only or explicitly corrected, with segregation of duties for purchasing and approval.

**Status:** demonstration workspace only; authoritative stock and procurement transactions remain unimplemented.

### I. Workforce, scheduling and education

Target modules: verified staff registry, role/credential/privilege, roster, shift coverage, assignment, workload, leave, competency and training records. Assignment eligibility derives from institution-controlled credentials and scopes, not free-form UI roles.

**Status:** demonstration workspace only; no institutional HR/credential connector or durable staffing scheduler is connected.

### J. Facilities, biomedical engineering and assets

Target modules: asset registry, device lifecycle, maintenance work orders, preventive schedules, service status, calibration/certification, room utilities and downtime impact. Device telemetry must be authenticated, bounded and separate from clinical authority.

**Status:** demonstration workspace only; no biomedical/device connector or maintenance ledger is integrated.

### K. Finance and administration

Target modules: charge capture, coding support, payer/eligibility, account reconciliation, claims, purchasing controls and financial reporting. Finance records have separate authority, audit and segregation-of-duty policies; clinical state does not imply billability.

**Status:** demonstration workspace only; no billing ledger or payer/ERP integration.

### L. Governance, quality and institutional intelligence

1. Maintain policy versions, evidence registers, access reviews, incident records and data-processing purposes.
2. Audit every privileged read and state-changing action with actor, resource, purpose, policy version and correlation.
3. Publish de-identified or minimum-necessary read models for quality, capacity and operations.
4. Version metric definitions, denominator, cohort, window, exclusions and source lineage.
5. Run hazard analysis, human-factors evaluation, privacy/security threat modeling and institutional sign-off before clinical use.

**Status:** audit/outbox and simulation foundations exist; institutional governance, validated operational metrics, privacy/legal approval and clinical safety case remain open.

## 3. Domain ownership and integration boundaries

- Identity & Access owns principals, memberships, role bindings, permission grants, sessions and token revocation.
- Organization & Facility owns tenant/facility/unit/room/resource identity and lifecycle.
- Patient Administration owns patient identity state, encounters, ADT and bed assignments.
- Capture & Evidence owns source imports, provenance, object manifests, scan/review state and retention metadata.
- Clinical Record owns clinical documents, observations, orders, results, signatures and amendments.
- Workflow owns workflow instances, tasks, role-targeted handoff custody requests/decisions, timers, escalation and deterministic transition state.
- Patient Safety owns safety policies, hooks, risk classes and authorization requirements; clinical services own the underlying clinical records.
- Interoperability owns endpoint configuration, interface profiles, inbound/outbound mappings, inbox/outbox, acknowledgements and reconciliation state.
- Audit & Governance owns immutable access/action evidence, policy versioning and review records.
- Operational Intelligence owns derived read models and metric definitions, never source transactions.
- Finance & Resources, Workforce & Education, Diagnostics, Pharmacy, Supply and Facilities own their own transactions and do not write other domains' tables.

Each command has a typed input contract, server-resolved authorization context, idempotency key, correlation ID, expected version where mutable, audit record and outbox event within one transaction. Consumers use inbox deduplication and aggregate sequence/version checks. External side effects use bounded sagas and reconciliation, not distributed database transactions.

## 4. Shared infrastructure target

- PostgreSQL 17 as the transactional source of truth for MEDFLOW-owned records, schemas and forced RLS per tenant/facility/purpose.
- Institution IdP through OIDC; server-side token verification, role/permission resolution, lifecycle and emergency access controls.
- Institution-managed KMS/HSM or envelope-encryption service. Key custody, rotation, revocation and backup are institution-controlled.
- Object storage port with encrypted local/on-prem adapter; media manifests and bytes remain separate.
- Bounded local workers for outbox, capture scanning/reconciliation, workflows and integrations; persistent leases, fencing, retry/backoff, dead-letter and operator replay controls.
- ClamAV or an institution-approved scanner, content-disarm pipeline and signature-health monitoring.
- Adapter ports for HIS/EHR, LIS, RIS/PACS, pharmacy, ERP, devices and reporting; explicit source-of-truth, retry, acknowledgement and reconciliation semantics.
- PHI-safe observability, metrics, traces, alerting and immutable audit.
- Offline-capable installer, pinned dependencies, SBOM, configuration validation, migrations, rollback, backup/restore, DR and upgrade rehearsal.
- Synthetic simulation harness with fault injection, bounded concurrency/capacity experiments and retained reproducibility manifests.

No specific orchestration platform, broker, vector database, hosted AI provider or microservice split is mandatory before measured requirements justify it.

## 5. Definition of “connected”

A module is not considered integrated because its screen is visible. It must have:
- an explicit owner and canonical data model;
- validated command/query contracts and authorization policy;
- tenant/facility RLS and actor-attributed audit;
- transactional idempotency and event publication where applicable;
- consumer replay/deduplication and failure/recovery behavior;
- synthetic end-to-end tests crossing the real module boundaries;
- a documented operational adapter and a stated source-of-truth boundary;
- evidence level and unresolved institution/clinical gates.

## 6. Dependency-ordered implementation

1. Consolidate current migration, IAM, audit and outbox lineage; add identity reconciliation without overwriting Capture permissions.
2. Persist the workflow/task runtime and map the seven-stage pathway plus ten Safety Hooks to one versioned registry.
3. Connect ADT, bed operations, Capture review and evidence references through real Core commands/events.
4. Implement the clinical-document draft/review/sign/amend lifecycle with attestation and evidence linkage.
5. Add diagnostic orders/results, critical-result acknowledgement, medication reconciliation and pharmacy workflows.
6. Add workforce, supply, finance, facilities and resource workflows using separately owned domains.
7. Add local AI/OCR/ASR adapters only behind evaluated contracts and human review.
8. Implement worker leases/fencing, scheduler, retry/DLQ, KMS/HSM, scanner operations, backup/restore, installation and observability.
9. Run simulation, security, safety, performance and institution-led validation gates before any real-data pilot.

A phase is complete only when the relevant code, tests, operational runbooks and institutional evidence all exist.

## Current evidence integration boundary

Workflow task completion and stage advancement now resolve only three typed source references: clean/human-approved Capture media, human-accepted Capture fields and second-actor identity decisions. The system persists a hash/version/reviewer snapshot and rechecks the live source before stage advancement. Arbitrary external URLs and generic URNs are not accepted as evidence. This remains synthetic-only and is not a clinical attestation or proof of clinical validity.


## Workflow task handoff boundary

Migration 0015 adds role-scoped handoffs. The source owner can request a handoff to a different authorized role; the task remains assigned to the source owner while `waiting_external`. Only a distinct actor with the target role and an active `workflow.handoff.respond` grant can accept or decline. Acceptance transfers task custody; decline/cancel returns work to the source owner. A pending request blocks normal task mutation/escalation/completion. The current feature proves role-level task custody acknowledgement only; it does not yet capture a clinical SBAR payload, receiver read confirmation or a timer-driven escalation, and does not select an individual receiving clinician.