# MEDFLOW Master Engineering Execution Plan

**Version:** 1.0.0 · **Review baseline:** 2026-12-16  
**Product decisions:** on-premises · integrated hospital OS · adaptive risk-based automation · public healthcare priority  
**Status:** Dependency-ordered engineering baseline. No target dates or institutional owners are invented.

This plan translates the master protocol into a sequenced programme. A phase advances only with retained test, operational and institutional evidence—not because code or screens exist.

## 1. Current baseline

### Implemented in development branches / stacked Draft PRs
- Seven-stage clinical pathway engine, ten Safety Hooks, approved transitions and action classes (deny, defer, recommendation, draft, execute and human approval).
- Versioned v1 contracts, proposed v2 CloudEvents/task contracts, Ajv Draft 2020-12 positive/negative schema fixtures and pinned dependencies.
- PostgreSQL 17 Core vertical slices for institutional OIDC JWT verification, server-resolved tenant/facility/purpose/role/permission context, forced RLS, opaque patient references, encounter lifecycle and bed assignment.
- Transactional audit and outbox primitives, idempotent patient/encounter/bed commands, concurrency controls and disposable PostgreSQL integration coverage.
- Synthetic-only persisted Capture slice: intake import/candidate tables, field-level provenance, create/read/review permissions, idempotency, optimistic review versioning, audit and capture-import outbox events.
- Integrated supervised patient-identity slice: tenant-scoped HMAC tokenization (no raw identifier persistence), versioned keyring, candidate matching, distinct human adjudicator, immutable decisions, patient version guard, OIDC Authorization Code + PKCE review UI and Core API routes. Migration numbering is reconciled after Capture as 0010/0011; permission and outbox policies preserve both domains.
- First durable workflow/task slice: institution-approved and SHA-256-pinned pathway definitions; encounter-linked workflow instances; role-owned durable tasks; task inbox, claim, transition and escalation APIs; versioned task history, idempotency, RLS, audit and workflow aggregate outbox events.
- Persisted Safety Hook stage-gate slice: institution-approved policy versions are SHA-256 pinned to each workflow instance; evaluation findings/facts digest and stage-transition history are persisted; a server-authorized stage-advance command requires explicit approved graph edge and completion of all current-stage tasks. Missing domain facts are surfaced as unknown; block/confirm/escalate policies prevent advancement. Successful stage creation and event publication are transactional. CI covers migration 0013 and synthetic PostgreSQL tests.
- CI validates ordered migrations, PostgreSQL integration tests, npm test and the Core simulation runner.
- ADR-008 through ADR-014, integrated intelligence strategy, AI agent governance and product roadmap crosswalk.

### Not demonstrated / still prototype-only
Institutional production provisioning and identity-provider onboarding; pathway-definition provisioning/editor and approval workflow; evidence-backed stage advancement and persistent Safety Hook lifecycle; SLA timers and workflow scheduler/leases; genuine clinical attestations; vendor KMS/HSM and non-exportable-key crypto integration, production antimalware/content-disarm deployment, scheduled reconciliation runner with persistent leases/backoff/dead-letter escalation, backup/restore and institution-approved retention/disposition; institutionally validated identity proofing and trusted-source reconciliation; real HIS/EHR/LIS/RIS/PACS connectors; OCR/ASR/LLM extraction; PHI processing and retention/key lifecycle; fully durable workflow orchestration beyond the current command/outbox slices; signed offline on-prem installation; production backup/restore and DR; production capacity/fault testing; human-factors and clinical validation; legal/regulatory determinations and institutional acceptance.

The role-switched browser demo and legacy /api/* endpoints remain synthetic, volatile and demo-role-based. The persisted /core/v1/* API is separate and requires institutional OIDC and PostgreSQL configuration/provisioning. Current Capture imports and identity reconciliation use synthetic fixtures only; identity linking never merges records or verifies the overall patient identity. They do not update patient demographics or approved clinical records. Institutional identity proofing, source trust, production IdP provisioning and real-data approval remain outstanding. Do not use real patient data or represent the prototype as a live hospital system.

## 2. Delivery invariants

1. Build one end-to-end vertical slice at a time.
2. Preserve the modular monolith; no new broker, Kubernetes, services or database-per-domain without an ADR based on measured need.
3. Keep v1 stable. v2 is not a production exchange contract until adapters and compatibility tests pass.
4. No mandatory public SaaS, externally hosted identity or model API at hospital runtime.
5. No real PHI before identity, authorization, durable storage, encryption, audit, legal/privacy assessment and institutional approval.
6. A policy-engine boolean is not proof of authenticated identity or genuine human attestation.
7. Every external datum has an authority, freshness rule, direction, reconciliation owner and outage behavior.
8. Deliver code, contract, migrations, tests, observability, runbook, rollback and evidence together.

## 3. Dependency-ordered workstreams

### W0 — Contract and evidence governance
**Priority:** P0 · **Status:** Partially implemented

- Maintain immutable registry for schema, event type, pathway, automation policy and vocabulary versions.
- Add compatibility checks, consumer registry, machine-readable schema test report and fixture hashes.
- Add dependency audit, SBOM, release provenance and reviewed/pinned CI actions.
- Preserve superseded ADRs/contracts and link replacements.

**Acceptance:** all schemas compile and positive/negative fixtures pass; breaking changes fail without adapter/migration evidence; release links commit, lockfile and SBOM.

### W1 — Institutional identity and authorization
**Priority:** P0; blocks all patient data · **Status:** Partially implemented in the Core development branch; institutional provisioning remains incomplete

- Discover institutional IdP before choosing technology. Define adapters for institution-approved OIDC/SAML/LDAP/AD where supported.
- Resolve user/service identity, tenant, facility, department, care relationship, purpose and session validity on the server. The current Core slice implements OIDC token verification and server-resolved membership/grant checks; production IdP onboarding, lifecycle administration, care-relationship rules and verified clinical attestations remain open.
- Implement deny-by-default RBAC + contextual ABAC across APIs, queries, commands, exports, object storage and jobs.
- Separate human, service and system actors; add revocation, credential rotation, privileged audit and time-bounded break-glass with retrospective review.
- Verify clinical attestations against trusted institutional identity, authority, resource version, purpose and anti-replay reference. Never trust a client boolean.

**Acceptance:** role/facility spoofing fails; cross-tenant and cross-facility access is denied across every data path; revoked users lose access within institution policy; clinical approval/signing requires verified scoped authority.

### W2 — Durable data and evidence
**Priority:** P0 · **Status:** Partially implemented in the Core development branch; synthetic manifest/quarantine, ClamAV protocol adapter, institutional key-provider contract, reconciliation service and legal-hold/retention controls exist; external production provisioning and operations remain open

- PostgreSQL is the transactional source for MEDFLOW-owned records. Use module-owned schemas/tables and migrations; no cross-domain SQL writes. The development branch now has tested Core/ADT/bed and synthetic Capture persistence slices.
- Enforce tenant/facility scoping in application and database policies. Validate any RLS/session-context design against connection pooling and threat model.
- Add record version, optimistic concurrency and unique idempotency constraints with payload-conflict detection.
- Preserve source documents, hashes, provenance, effective/recorded times, revisions and correction lineage. Synthetic Capture now has an RLS-scoped media manifest linked to imports, encrypted local object custody, exact-hash scanner contract, quarantine/human-approval lifecycle, audit/outbox and tombstone-first deletion.
- PostgreSQL and object storage use idempotent two-phase sagas. An authorized reconciliation service can resume pending uploads/deletions and apply retention dates unless an actor-attributed legal hold is active. The ClamAV clamd INSTREAM adapter and institution-managed historical data-key provider contract are implemented but require actual hospital daemon/key-service configuration.
- The development workflow remains synthetic-only and has no HTTP upload/download route. Persistent worker leases/backoff/dead-lettering, scheduler identity, vendor KMS/HSM/non-exportable-key crypto, content disarm, backup/restore, archival export/disposition and PHI approval remain open.

**Acceptance:** empty install and upgrade pass; cross-tenant FK/read/write tests fail closed; crashes preserve committed data only; repeated idempotency keys return original result or conflict on differing payload; restore and evidence lineage are demonstrated.

### W3 — Workflow transaction and recovery
**Priority:** P0 · **Status:** Partially implemented for Core commands; broader workflow runtime and operational recovery remain unverified

- Implement transactional outbox (domain mutation + outbox row in one DB transaction) and consumer inbox/dedup by CloudEvents source + id. Patient, encounter, bed and synthetic Capture commands now write audit/outbox records transactionally; generalized workflow execution and production relay operations remain incomplete.
- Enforce aggregate version; ordering only per aggregate.
- Start with bounded local workers; finite retry budgets, backoff+jitter, quarantine/DLQ and operator-authorized replay.
- Add concurrency caps, admission control, timeouts and per-integration bulkheads/circuit breakers.
- Every task has one accountable owner, state/version, deadline, evidence and explicit exception path.

**Acceptance:** fault injection at DB/outbox/consumer/ack boundaries causes no silent loss or duplicate effect; replay is idempotent; poison data quarantined; queue saturation sheds/defer noncritical tasks before core exhaustion.

### W4 — On-prem deployment and operations
**Priority:** P0 · **Status:** Architecture documented; production install not demonstrated

- Define demo, pilot, medium, large and multi-facility profiles only after workload/environment discovery.
- Deliver signed reproducible artifacts, pinned deps, SBOM, config validation, migration/rollback and offline update procedures.
- Keep DB, object store, identity adapters, workers, telemetry and keys within institutional control.
- Define network segmentation, secrets/key management, patching, health/degraded state, runbooks and backup/restore.
- Compare simple host/container operation against orchestrators; do not mandate Kubernetes.

**Acceptance:** clean isolated-network install and upgrade; signatures/SBOM verified; rotation tested; restore/recovery measured; power/LAN/IdP/external endpoint interruption results documented. RPO/RTO are institution-defined and only claimed after drills.

### W5 — Patient/encounter vertical slice
**Priority:** P0 product slice · **Status:** Partial Core/ADT vertical slices and synthetic persisted Capture candidates exist; full integrated journey remains incomplete

Scope: check-in → identity resolution (ambiguous matches go to human review; no automatic merge) → idempotent encounter → authoritative bed/resource request → source capture/hash → candidate extraction with source span/model/version/uncertainty → human review/approval/amendment → source-linked summary → Safety Hooks/tasks → acknowledged handoff/closeout. Implemented slices currently cover opaque patient/encounter Core records, encounter lifecycle, bed assignment and a synthetic-only persisted Capture import/review path. The Capture path stores candidate metadata/provenance but not source media or extracted PHI.

**Required reconciliation:** the repository currently contains two representations—the seven-stage JS clinical pathway and YAML operational patient journey. Before linking to persisted encounters, create one governed registry mapping stages, task states, safety hooks, owners, evidence and automation classes. Neither representation may silently override the other; all institution branches must be approved and versioned.

**Acceptance:** synthetic end-to-end flow survives duplicate submissions, restart/replay, identity ambiguity, stale source, incomplete evidence and out-of-order messages. Every media-derived candidate links to exact source hash/span; unknown/not assessed/conflicting remain distinct. The current synthetic Capture API verifies field provenance and human review but does not yet ingest source media or calculate source hashes. Administrative incompleteness must not block urgent assessment or stabilization.

### W6 — Interoperability and source-of-truth
**Priority:** P1, after identity and persistence · **Status:** Documentation only

- Discover institution HIS/EHR, LIS, RIS/PACS, pharmacy, ERP, identity, devices and reporting interfaces.
- Register authority per data element: source, direction, external ID namespace, partner profile/version, mapping version, freshness SLA, write permission, reconciliation owner and downtime behavior.
- Implement partner adapters incrementally (HL7 v2, partner-specific FHIR/IG, controlled files, DICOM/PACS references); quarantine unmapped codes.
- No blind dual-write or silent coercion.

**Acceptance:** partner-approved synthetic contract tests; duplicates/reordering/replay reconcile; connector pause/resume is safe; write-back requires institution approval. Choose FHIR release per partner, not by global preference.

### W7 — Clinical safety, usability and governance
**Priority:** P0 before clinical use · **Status:** No clinical validation

- Define intended use independently for administrative, documentation-assistance, decision-support and regulated functions.
- Conduct suitable hazard analyses (STPA, FMEA/FMECA, fault trees), create safety case, test authority A-D by action rather than confidence.
- Human-factors testing with representative hospital roles: cognitive load, interruptions, alert fatigue, handoffs and downtime.
- Obtain scoped regulatory determination if intended use may be medical-device software; assess IEC 62304, ISO 14971 and other applicable requirements.
- Institution's clinical governance approves pathways, policies, escalations and safety-hook settings.

**Acceptance:** traceability hazard→control→verification→residual-risk owner; usability evidence; clinical sign-off of intended use/rules/owners; models remain disabled for operational clinical use until validation, calibration, bias, drift, rollback and regulatory reviews pass.

### W8 — Capacity and reliability
**Priority:** P1 before pilot expansion · **Status:** Guardrails documented; no workload benchmark

- Build workload model: concurrency, role mix, transaction mix, media, integration rate, retention, burst and offline patterns.
- Measure database pool/locks, IOPS, CPU/memory, network, queue age, retries/DLQ, p95/p99, backups and worker throughput.
- Separate core synchronous workflow from OCR/ASR, exports, analytics and inference budgets.
- Run load, stress, spike, soak, capacity, failover and recovery tests.

**Acceptance:** report includes hardware, data/workload, tool versions, parameters and artifacts; saturation and safe limits identified; SLO proposals become commitments only after repeatable measures and institution agreement; fault injection demonstrates graceful degradation.

### W9 — Institutional pilot and public-sector readiness
**Priority:** final customer-specific gate

Requires approved data governance package, legal/privacy assessment, security and clinical acceptance, configuration approval, training, support/procurement plan, baseline metrics, rollback, export and exit plan.

**Acceptance:** written institution sign-off; no unresolved critical safety/security defect; reconciliation and training complete; metrics compared with baseline using defined denominators/windows; shutdown/export/disposition demonstrated. A demo success is not institutional acceptance.

## 4. Release gates

| Gate | Required evidence | Fail-safe outcome |
|---|---|---|
| G0 Contracts | Executable schemas, ownership, compatibility, CI, lock, SBOM | No contract release |
| G1 Identity/data | Institutional identity, authz, tenant isolation, durable DB, encryption, audit | Synthetic-only |
| G2 Transaction safety | Concurrency, idempotency, outbox/inbox, replay, DLQ, restore | No operational workflow |
| G3 On-prem operations | Signed install, isolated install, backup/restore, runbooks, degraded modes | No pilot |
| G4 Clinical/privacy governance | Legal review, intended use, safety case, usability, approvals | No clinical use |
| G5 Capacity/pilot | Workload benchmarks, measured SLO, baseline and customer sign-off | No expansion |

## 5. Work-in-progress and change control

Retain existing guardrails: one P0 vertical pathway and at most two supporting capabilities per release train; at most one breaking migration per train; at most two architectural changes touching shared contracts concurrently. Every work item needs domain owner, requirement, failure modes, acceptance test, rollback and operator impact. No dates or institution-side owners are asserted before discovery.

## 6. Immediate next engineering sequence

1. Verify committed lockfile-based CI on current branch head; add SBOM and dependency audit.
2. Add v1/v2 compatibility adapter tests without activating v2 consumers.
3. Model the identity boundary and threat model before selecting an IdP product.
4. Implement PostgreSQL migrations and tenant/facility enforcement around the existing domain ownership model.
5. Implement audit/evidence and encrypted object storage.
6. Add transactional outbox/inbox and bounded local workers.
7. Reconcile JS/YAML pathways through one versioned registry.
8. Complete synthetic end-to-end flow including crash/replay and isolation tests.
9. Package offline on-prem install and prove restore.
10. Only then enter institution connector discovery and pilot validation.

## 7. Governing documents

- [ADR-008 — on-prem integrated architecture](../adr/ADR-008-onprem-integrated-hospital-operating-system.md)
- [ADR-009 — CloudEvents contract](../adr/ADR-009-cloudevents-wire-envelope.md)
- [ADR-010 — JSON Schema CI](../adr/ADR-010-json-schema-conformance-ci.md)
- [Engineering contracts standard](../architecture/contracts-and-pathway-engineering-standard.md)
- [Implementation roadmap](implementation-roadmap.md)
- [Capacity guardrails](../engineering/capacity-and-delivery-guardrails.md)
- [Evidence register](../research/evidence-register.md)
- [Preliminary risk register](../governance/risk-register.md)

## 8. Non-claims

This plan does not claim MEDFLOW is deployed, secure for PHI, clinically validated, a certified medical device, legally compliant, interoperable with a named hospital, highly available or capable of a given capacity. Each claim requires separate evidence and acceptance by the relevant institution.


### Verified workflow evidence baseline (development branch)

Migration 0014 adds immutable workflow task evidence links to Capture media, accepted Capture fields and second-actor identity decisions. Task completion resolves the source, checks scope/state/hash/reviewer, persists a sanitized digest/version snapshot, and revalidates the source before stage advancement. Generic URNs and arbitrary HTTPS URLs fail closed; only synthetic fixtures are enabled. This does not constitute clinical validation or authorize PHI.


### Workflow handoff development baseline — migration 0015

A task handoff is now a distinct durable aggregate with role target, source owner, recipient decision, expected-version guard and append-only history. Request does not transfer custody; only recipient acceptance changes owner. Decline/cancel return the task to the source. SQL RLS restricts the target queue and update permissions; exact handoff ID and waiting task version are checked by database triggers. Synthetic PostgreSQL/HTTP integration covers request, pending lock, cancel, decline, acceptance, ownership transfer and stale source-owner denial. Remaining: individual recipient routing, clinical handoff payload/acknowledgement, notifications, SLA timers, expiry/escalation and institution policy.

### Workflow task deadline runtime — migration 0016

A transactional task deadline registry, lease/fencing worker, bounded retry/backoff, dead-letter state and terminal-task cancellation now form the first synthetic-only SLA runtime. The worker emits operational outbox events only; it does not mutate task owner/status or execute a clinical action. The code exposes internal claim/complete/retry/batch functions, but no institution scheduler or notification service is provisioned until service identity, run schedule, monitoring, DLQ operator workflow and deployment ownership are agreed.
