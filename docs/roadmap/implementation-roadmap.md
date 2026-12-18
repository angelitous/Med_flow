# MEDFLOW Implementation Roadmap & Acceptance Gates
Roadmap is outcome-based. A phase is not complete because screens exist; its acceptance evidence must pass.

## Deployment invariant
On-premises, institution-controlled installation is the release target. Core workflows must function on the hospital LAN without public internet egress. Do not introduce mandatory Vercel, Supabase-hosted services, external authentication control planes or external model APIs. Every release includes reproducible installation/upgrade artifacts, configuration, health checks, migration and rollback strategy, SBOM, backup/restore instructions and support notes.

## Phase 0 — On-prem foundation and engineering controls
**Build:** signed/pinned deployment artifacts, local configuration and secrets, institution identity integration, tenant/facility resolution, RBAC/ABAC policy layer, PostgreSQL migrations, RLS, audit/evidence primitives, object-storage abstraction, local outbox/workers, CI, PHI-safe observability, synthetic fixtures, backup/restore and installation documentation.

**Acceptance**
- Clean installation succeeds in a controlled environment and documented isolated-network test.
- Every tenant-owned table has institution/tenant scoping and database-enforced isolation.
- Automated tests prove cross-tenant reads, writes, joins, storage access and background jobs are denied.
- Authorization is deny-by-default and checks role and resource context.
- Every privileged action produces an attributable audit event.
- Migrations run from empty database and upgrade from previous supported version.
- No secrets or real patient data in repository, CI logs or fixtures.
- Backup restore and environment separation are demonstrated.
- Core application health checks pass with external internet egress disabled.

## Phase 1 — Integrated pilot: Operations + Capture + Clinical Documentation + Governance
**Build:** patient/encounter registration, identity-match review, facility/unit/bed model, census, task inbox, administrative case templates, document intake, candidate extraction, review UI, draft notes, pathway hooks, evidence ledger, correction history and exports.

**Implementation checkpoints**
- **P1a — Persisted structured intake (implemented in development branch):** authenticated Core routes for synthetic-only candidate imports linked to opaque patient/encounter UUIDs; field-level source metadata; separate create/read/review permissions; PostgreSQL RLS; idempotency; optimistic review versioning; audit and transactional outbox. This slice does not store source media, perform OCR/ASR/LLM extraction, resolve identity or update the patient/clinical record.
- **P1a.2 — Supervised patient identity reconciliation (implemented in stacked development PR):** tenant-scoped HMAC fingerprints; no raw identifier persistence; versioned key rotation; candidate/match-case and immutable decision records; distinct proposer/reviewer enforcement; OIDC Authorization Code + PKCE review UI; Core routes; RLS/IAM, audit/outbox and synthetic PostgreSQL integration coverage. The workflow does not merge patient records or mark overall identity as verified; institutional proofing and source trust remain institution-governed.
- **P1a.3 — Durable workflow/task persistence (implemented first vertical slice in stacked development PR):** institution-approved/hash-pinned pathway definitions; tenant/facility-scoped workflow instances and encounter-linked tasks; role-based task inbox and claim/update/escalation commands; expected-version concurrency; idempotency; append-only task transition history; RLS, audit and outbox/inbox aggregate support.
- **P1a.4 — Persisted Safety Hook policy and guarded stage advancement (implemented first vertical slice in stacked development PR):** institution-approved policy versions with approval actor/hash; every workflow pins the policy version/hash; stage transitions must follow an explicit approved graph, all current-stage tasks must be completed, and server-resolved Safety Hook evaluation must permit the advance. All unavailable fact domains are recorded as unknown, not negative; blocked/review decisions persist an evaluation and do not advance. Successful transitions create the next task and workflow event transactionally. Remaining: real domain fact resolvers, human review resolution, workflow completion policy, task fan-out and SLA scheduler.
- **P1b.1 — Encrypted media storage foundation (implemented in development branch):** provider-neutral storage port; local filesystem adapter with AES-256-GCM authenticated encryption, opaque identifiers, SHA-256 integrity metadata, bounded PDF/JPEG/PNG acceptance and versioned key lookup. The adapter is not connected to HTTP and does not authorize PHI.
- **P1b.2a — Synthetic manifest and quarantine saga (implemented in development branch):** PostgreSQL media manifests linked to persisted Capture imports; forced tenant/facility/purpose RLS; separate create/read/review/delete permissions; audit and outbox events; idempotent two-phase upload/delete state; encrypted object receipt and exact-SHA scanner contract; quarantine-before-human-approval; approved-only byte retrieval. No HTTP upload/download route and no PHI.
- **P1b.2b.1 — Scanner and operational key-service contracts (implemented in development branch):** ClamAV clamd INSTREAM adapter (bounded TCP/Unix socket, daemon version and exact SHA-256 binding); institution-managed historical data-key provider port with no local fallback. This is not a vendor KMS/HSM driver or deployment of a ClamAV daemon.
- **P1b.2b.2 — Reconciliation and records-management controls (implemented in development branch):** authorized worker service for `upload_pending`, scan-error and `delete_pending` recovery; retention dates; actor-attributed legal hold; tombstone-first automatic disposition; RLS/IAM and database-trigger boundaries. Scheduler runner, persistent leases/backoff and dead-letter escalation remain open.
- **P1b.2b.3 — Hospital operations hardening (next):** select and validate actual KMS/HSM/envelope-key service; deploy and monitor ClamAV or approved alternative; configure worker identity/scheduler, retry policy, DR/backup, export and legal disposition; threat model and institutional approvals.
- **P1b.2c — Deterministic synthetic extraction (after P1b.2b test gates):** approved-format parsers, page/region provenance and persisted review UI.
- **P1b.3 — Capture media review UI (next):** authenticated UI over quarantined media manifests and review evidence; no patient-master write-back without a separately governed workflow.
- **P1c — Evaluated multimodal extraction (later):** OCR/ASR adapters and model-based extraction only after task-specific benchmarks, source-span lineage, uncertainty handling, human review, threat testing and institutional data/privacy approval.

The existing ADT form auto-fill remains a separate synthetic in-memory demo. Do not connect it to the Core by matching display names or DEMO references; use an explicit, institution-governed identity link when that capability is designed and approved.

**Acceptance**
- Synthetic end-to-end scenario completes registration -> admission -> bed assignment -> census update -> capture -> candidate extraction -> human review -> approved document -> task/handoff -> discharge.
- Every extracted candidate links to source hash and page/region/time span, extractor/model version and reviewer decision.
- Missing, not assessed, uncertain and conflicting values remain distinct; no missing-to-negative conversion.
- Approved document changes create an amendment with author, timestamp, reason and prior-version link.
- Census matches independently computed encounter/location state for admission, transfer, discharge, cancellation and late/out-of-order events.
- Duplicate requests/events do not create duplicate encounters, tasks or census counts.
- Staff can export records and institution can terminate pilot with data return/disposition workflow as contract and law permit.
- Pilot measures baseline vs post-deployment workflow time and data quality.

## Phase 2 — Adaptive automation and clinical operations
**Build:** durable orchestration across the six-stage admission model and seven-stage clinical journey without conflating them; persist pathway stage transitions only after server-resolved evidence and all ten institution-approved Safety Hooks; add handoff acknowledgements, critical-result ownership, supervision tasks, SLA timers, retry/escalation and an institution policy editor. The current durable task runtime is the initial persistence and accountability layer, not completion of this phase.

**Acceptance**
- Every safety finding has source, severity policy version, owner, lifecycle and resolution evidence.
- Policy change is versioned; existing instances retain original policy version unless explicitly migrated.
- Clinical decisions remain recommendation-only; clinical drafts cannot be committed without verified authorized human attestation.
- Reversible administrative automation requires verified service identity, fresh source, idempotency and institution policy.
- Procurement, finance and consequential resource allocation require verified human-owner approval.
- Default behavior does not autonomously block urgent care or prescribe action.
- Workflow failures are visible, retryable and do not silently lose safety tasks.

## Phase 3 — Interoperability and institutional scale
**Build:** FHIR/HL7 adapters, terminology mapping, SSO/federation, facility/network administration, integration monitoring, import/export reconciliation and configurable retention.

**Acceptance**
- Each connector has explicit version/profile mapping and contract tests against agreed partner examples.
- Invalid or unmapped codes are quarantined, not silently coerced.
- Replayed messages are idempotent and reconciliation reports missing/duplicate records.
- Data exchange is authorized, encrypted and audited.
- Institution can pause connector and recover/reconcile without corrupting local records.

## Phase 4 — Governance, quality and legal operations
**Build:** policy register, consent/authorization workflows, access review, incident management, audit export, retention schedules, legal request tracking and compliance evidence packs.

**Acceptance**
- Policies, owners, effective dates and evidence are versioned.
- Access reviews identify stale/excess privileges and record decisions.
- Audit export is complete, integrity-checked and scoped.
- Legal/incident data has restricted access and separate retention rules.
- Product labels findings as operational/documentary controls, not legal conclusions or compliance certification.

## Phase 5 — Intelligence and population health
**Build:** governed analytical store, metric catalogue, operational dashboards, cohort builder, population trends, surveillance and data quality reports.

**Acceptance**
- Each metric has definition, denominator, exclusions, source, refresh time and owner.
- Every dataset has purpose, authorization, manifest, lineage, transformations and quality report.
- No cross-tenant identifiable data is available to analytics by default.
- Small-cell suppression and disclosure controls are tested for aggregate outputs.
- Cohort results are reproducible from versioned criteria and source snapshots.
- Predictive models remain research/decision-support only until intended use, external validation, calibration, bias, drift and regulatory review are complete.

## Phase 6 — Research platform and intelligence network
**Build:** protocol-linked workspaces, controlled dataset release, federated/aggregate analysis options, model registry, external validation and partner APIs.

**Acceptance**
- Dataset access requires protocol/purpose approval and named roles.
- Research exports are minimized, logged and independently reviewed.
- Reproduction rebuilds the dataset from a pinned manifest and transformation version.
- Partner/network analytics use explicit agreements and privacy-preserving disclosure controls.
- Model cards, intended use, validation cohort, limitations and monitoring are mandatory.

## Technology-trend integration crosswalk

The trends below are assigned to existing phases rather than treated as independent parallel programmes. The detailed target architecture and decision rules live in [Integrated Intelligence Platform Strategy](../strategy/integrated-intelligence-platform-strategy.md), [AI Agent Runtime and Governance](../architecture/ai-agent-runtime-and-governance.md) and [ADR-014](../adr/ADR-014-governed-agentic-and-institution-controlled-ai.md).

| Trend | Roadmap placement | Minimum gate before activation |
|---|---|---|
| Vertical AI | Product-wide; begin in Phase 1 workflows | Task-specific workflow, source-of-truth and measurable buyer problem |
| Multimodal capture | Phase 1 | Protected artifact custody, field-level provenance, review states and extraction evaluation |
| Agentic AI | Phase 2 | Durable workflow, typed allow-listed tools, server-side authorization, idempotency and audit |
| Autonomous operations | Phases 1–3, progressively | Explicit action class, accountable owner, policy and human approval for consequential actions |
| Sovereign/local AI | Phase 3 | On-prem runtime, data classification, local failure/fallback behavior, model registry and PHI-safe observability |
| Interoperable intelligence | Phase 3 | Partner-specific protocol/profile, source-of-truth registry and conformance/reconciliation tests |
| Digital twin | Phase 5, after operational metrics mature | Measured institutional distributions, event correctness, calibration and uncertainty reporting |
| Computational medicine | Phase 6 research track | Separate approved purpose/protocol, dataset lineage, external validation and intended-use review |
| Physical AI / robotics | Post-Phase 6 extension | Device-specific protocol, hazard analysis, interlocks, vendor and institutional acceptance |

Do not build a generic agent before the durable workflow and authorization boundary exist. Do not activate OCR/ASR/LLM extraction simply because an interface exists. Do not label a simulation or dashboard a validated digital twin. Do not use research models in patient care without the applicable clinical and regulatory gates. The trend crosswalk does not change the acceptance criteria or authorize PHI processing.

## Release gates applying to all phases
1. Security review and threat model.
2. Privacy and data-protection review for applicable public/private sector law.
3. Clinical safety review for clinical workflows.
4. Accessibility and usability testing with representative staff.
5. Load, failure, backup/restore and integration tests.
6. Documented owner, support path, rollback and customer exit plan.
7. No release claims of regulatory compliance, clinical effectiveness or legal protection without required independent evidence and approvals.

## Pilot exit criteria
A pilot can be expanded only when agreed operational metrics improve or remain acceptable, no unresolved critical security/safety defect remains, data reconciliation is complete, staff accept the workflow, and the institution approves the next scope. A failed pilot must support safe export, shutdown and disposition of data.


### P1a.5 — Verified workflow evidence provenance

The first integrated slice is implemented in a stacked development branch: task transitions accept only typed references emitted by Capture or Identity after human review; the Core resolves patient/encounter scope, scan/review/adjudication status and source digest; immutable provenance links are stored with reviewer and attachment identity; task completion and stage advancement revalidate those sources. Generic URNs and arbitrary HTTPS URLs fail closed. The evidence record contains no source clinical values, identifiers or media bytes. Remaining: trusted external-source adapters, clinical document provenance and institutional evidence policy.


### P1a.6 — Explicit role-based workflow task handoffs

The first synthetic-only slice is implemented in a stacked development branch: source owner requests a handoff to a distinct institution-authorized target role; task state becomes `waiting_external` while owner identity/role remains unchanged; target role sees a scoped pending inbox and a different authenticated actor must accept or decline; acceptance transfers task custody, while decline/cancel restores the source owner. One pending handoff per task, expected-version concurrency, exact handoff/task version guards, idempotency, audit, append-only transition history and transactional outbox are included. No individual-recipient routing, clinically governed SBAR/receiver acknowledgement, timeout, SLA timer or auto-reassignment is included.

### P1a.7 — Durable task deadline/SLA event runtime

The synthetic-only runtime is implemented in a stacked development branch: deadline event scheduled transactionally from task `due_at`; one event per task; PostgreSQL `SKIP LOCKED` claims; leases with fencing generation and bounded duration; token-checked completion/retry; capped exponential backoff; dead-letter state/outbox signal; terminal task cancellation; and bounded internal batch runner. It emits only operational outbox events and never auto-reassigns, completes tasks or performs clinical actions. Remains: institutional scheduler/cron identity, notifications, operator DLQ management UI and configured SLA policy/metrics.
