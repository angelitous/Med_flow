# MEDFLOW Architecture & Requirements Baseline

**Baseline ID:** MFL-ARB-001  
**Version:** 1.0.0  
**Snapshot date:** 2026-12-16 (America/Mexico_City)  
**Repository:** `angelitous/Med_flow`  
**Inspected development ref:** `feat/patient-safety-pathway-engine`  
**Inspected head:** `2311cab5826a5e36a873f2b54e5aba157e41ea65`  
**Integration status:** PR #1 is open and Draft; this baseline is not merged into `main`.  
**Purpose:** Record the verified repository state, separate implementation from target architecture, and define the next dependency-ordered engineering work.

> This is an engineering baseline, not a clinical safety case, institutional acceptance, regulatory conformity assessment, security certification or production-readiness declaration.

---

## 1. Executive conclusion

MEDFLOW already contains a substantial architecture and engineering foundation: a synthetic hospital command-centre prototype, executable clinical-pathway and automation-policy kernels, versioned JSON Schema contracts, a simulation laboratory, ADRs, research/evidence registers, risk and requirements traceability, and an executable CI pipeline.

The verified implementation is nevertheless a **synthetic, in-memory demonstrator plus isolated domain kernels and test models**. It is not yet a durable hospital operating system. The target on-premises architecture is documented, but key production boundaries—identity, persistence, evidence storage, transaction relay, external adapters, operations and institution-specific validation—are not implemented or integration-tested.

The correct strategy is to **preserve and connect the current foundation**, not rebuild it or introduce distributed infrastructure prematurely. Continue with a domain-oriented modular monolith and explicit ports/adapters; use PostgreSQL and institution-controlled object storage as target infrastructure; introduce bounded local workers and transactional outbox/inbox semantics only in durable implementations; extract services only when measured operational evidence justifies it.

The immediate product engineering objective is one end-to-end synthetic patient/encounter slice built on real persistence and server-enforced authority, followed by integration and operational evidence. Real patient data must remain prohibited until the relevant security, privacy, durability, recovery and institutional gates have been met.

## 2. Repository and verification snapshot

### 2.1 Git state

- Development work is on `feat/patient-safety-pathway-engine`.
- Inspected head: `2311cab5826a5e36a873f2b54e5aba157e41ea65`.
- PR #1 targets `main`, remains open and Draft, and has not been merged.
- At this snapshot, `main` points to an empty Git tree. The feature branch contains the substantive project. Do not treat the feature branch as an integrated or released baseline.
- The latest inspected PR CI run used GitHub's generated PR merge ref (`5809757173da9adeeda1aa7f71df0935dac5192d`) and completed successfully.

### 2.2 Verified CI evidence

Workflow: `.github/workflows/test.yml`, run 49955793745, job 153978510647.

| Check | Observed result | Evidence boundary |
|---|---:|---|
| `npm ci --ignore-scripts --no-audit --no-fund` | Passed | Dependency installation from committed lockfile |
| `npm test` | 56 passed, 0 failed, 0 skipped | Node syntax, API, architecture, policy, pathway, simulation and Ajv schema tests |
| JSON Schema Draft 2020-12 | 7 schemas compiled; positive/negative fixtures passed | Structural contract conformance only |
| `npm run simulation:core` | 44/44 cases passed | Synthetic executable model only |
| JavaScript bounded explorer | 11 states explored, no encoded invariant counterexample | Finite bounded model; not exhaustive proof of the deployed application |
| Capacity sensitivity | 3 scenarios + 9 one-factor experiments; 30 replications per capacity scenario | Synthetic M/M/c assumptions; not a hospital workload benchmark |
| Simulation artifact | 5 files uploaded successfully | Reproducibility artifact, not production evidence |

The test output includes the actual Ajv compile/instance-validation tests. An older note in the risk/assumption/compatibility documents says current-head CI is still pending or that an isolated Ajv test was skipped. That statement is stale relative to this run and must be reconciled in the next documentation-maintenance change.

### 2.3 Current capability status

| Capability | Repository evidence | Status |
|---|---|---|
| Hospital command-centre UI | `public/index.html`, `app.js`, `styles.css` | Implemented for synthetic demonstration |
| Demo HTTP API | `src/server.js` | Implemented; volatile in-memory state |
| Domain-oriented architecture | ADR-008, ADR-011, core reference architecture | Accepted target/design baseline |
| Clinical pathway kernel | `src/clinical-pathways/` | Implemented as a pure deterministic module; not connected to durable application services |
| Adaptive automation policy | `src/automation/policy-engine.js` | Implemented as a pure guardrail; not authentication or attestation verification |
| Contract schemas v1 | `contracts/v1/` | Present and CI-validated |
| Contract schemas v2 | `contracts/v2/` | Present and CI-validated; proposed, not activated for production exchange |
| Operational patient-journey definition | `pathways/v1/patient-journey-core.yaml` | Proposed; not yet a governed runtime registry |
| Simulation laboratory | `simulation/core/` | Implemented and CI-executed with synthetic data |
| TLA+ specification | `simulation/core/formal/` | Authored; TLC execution not evidenced |
| PostgreSQL persistence/migrations | No DB adapter or migration path in the inspected runtime | Not implemented |
| Tenant/facility enforcement in a real DB | Design documented only | Not implemented / not integration-tested |
| Institutional authentication/federation | Demo header role selection only | Not implemented |
| Durable object store/evidence ledger | In-memory model and design documents | Not implemented |
| Durable outbox/inbox and production workers | In-memory simulation only | Not implemented |
| HIS/EHR, LIS, RIS/PACS, pharmacy or ERP adapters | Contracts/architecture only | Not implemented |
| On-prem installation, backup/restore and DR | Architecture/roadmap only | Not demonstrated |
| Security, usability, clinical and institutional validation | Not demonstrated | Not started or not evidenced |

## 3. Runtime facts and critical boundaries

### 3.1 The current server is a demo runtime

`src/server.js` imports demo seed data and the v1 demo contracts. It initializes state by cloning the synthetic seed into process memory. The health response explicitly reports `synthetic-demo`, `volatile-memory` and `database: not-configured`. The API's demo role is read from the `x-demo-role` request header. Task updates mutate that process-local object.

Consequences:

- A process restart loses mutations.
- A client-controlled demo role header is not institutional authentication or authorization.
- The UI role switcher and role-scoped demo views must remain visibly demo-only.
- Do not connect this endpoint to real patient data or promote its role logic into production.
- The runtime does not currently invoke the clinical-pathway engine, automation policy engine, or simulation transaction model as an integrated durable application workflow.

### 3.2 Two pathway models must remain distinct until reconciled

The repository has two different workflow axes:

1. A seven-stage clinical pathway kernel in `src/clinical-pathways/`: admission, assessment, diagnostic, treatment, monitoring, discharge/transfer and continuity.
2. A six-stage operational admission journey in `pathways/v1/patient-journey-core.yaml`: identity resolution, encounter registration, bed request, bed confirmation, care handoff and admission closeout.

They describe related but non-identical processes. Do not flatten them into one state machine. Before persisted encounters or production task routing use them, create a governed, versioned crosswalk that maps clinical stages, operational states, task types, accountable owners, required evidence, safety hooks and automation authority. The YAML pathway currently declares `status: proposed`.

### 3.3 Automation policy is not an authority provider

The deterministic policy engine accepts structured inputs such as `authorizationVerified`, `serviceAuthorized`, `humanApproval.verified` and `authorizedClinician`. This is appropriate for a pure policy evaluator only when its caller supplies facts obtained from trusted server-side identity, policy and attestation services. These booleans must never be trusted when copied from an HTTP body, browser state, model output or integration payload.

Production services must verify identity, authorization and signatures/attestations independently, then pass server-derived decisions into the policy engine. The policy engine must not become the component that authenticates users or verifies digital signatures.

### 3.4 Contract v2 is not activated

V1 schemas remain preserved. V2 introduces a CloudEvents structured-mode profile and stricter task metadata, but schema validation does not activate producers or consumers.

The existing compatibility matrix correctly identifies fields that cannot safely be invented during v1-to-v2 mapping, including trusted payload hash, aggregate version, workflow instance identity, accountable owner, correlation and automation class. Keep v2 disabled for external production exchange until explicit versioned adapters, producer/consumer tests, quarantine behavior, partner agreement, cutover and rollback are evidenced.

## 4. Architecture decision baseline

The following decisions are retained from ADR-008, ADR-011 and the core architecture documents.

### 4.1 Selected starting composition

- Domain-oriented modular monolith with Ports and Adapters.
- One institution-managed PostgreSQL cluster initially, with bounded-context-owned schemas, migrations and restricted database roles.
- Institution-controlled encrypted object storage for original source documents/media; relational metadata, hashes, versions, provenance and access references remain governed by MEDFLOW.
- Bounded local workers for asynchronous integration, capture processing and derived workloads.
- Transactional outbox/inbox for durable event delivery; at-least-once publication plus idempotent consumer effects, not exactly-once delivery.
- Selective CQRS for read projections; projections are not systems of record.
- Versioned adapters and an institution-specific source-of-truth registry.
- Hospital-LAN operation without mandatory public SaaS runtime dependencies.
- No default Kubernetes, Kafka, microservices-per-domain, global event sourcing or database-per-domain.

### 4.2 Conditions for later decomposition

Extract a worker or bounded context into a separately deployed service only when one or more conditions are demonstrated:

- Sustained, measured resource contention or independent scaling demand.
- A failure domain must be isolated to protect registration, documentation or another core workflow.
- A security/data-custody boundary requires process or storage separation.
- An institution/partner requires an independently managed interface lifecycle.
- An accountable operations owner, deployment, observability, backup, recovery and rollback plan exist.

Each extraction requires a new ADR, data/contract migration, compatibility plan, fault-injection evidence and operational ownership.

### 4.3 Domain ownership

Preserve the existing domain catalog and ownership rules. At minimum, the first real implementation must enforce boundaries for:

- Identity & Access.
- Organization, tenancy and facility.
- Patient Administration and encounter.
- Clinical Record and Capture/Evidence.
- Workflow.
- Patient Safety.
- Interoperability.
- Audit & Governance.
- Operational Intelligence as a read-only projection.

No module may write directly to another module's tables. Cross-domain state changes use owning-domain commands or versioned events. The actual ownership map must be checked against the code before each new domain is added.

## 5. Baseline requirements

The following requirements are the next engineering acceptance baseline. They supplement—not replace—the detailed contract, risk and traceability registers.

| ID | Requirement | Minimum acceptance evidence |
|---|---|---|
| MFL-SEC-001 | All non-demo requests use server-verified identity; no client-supplied role or actor flag grants authority. | Direct API privilege-escalation tests; forged, expired, revoked and disabled identity tests; server-side authorization on reads, writes, exports, jobs and object dereferences. |
| MFL-SEC-002 | Every patient-bearing record and relationship is tenant-scoped; facility and purpose are checked separately. | Real PostgreSQL negative SELECT/INSERT/UPDATE/DELETE tests with the restricted application role; composite tenant-aware FKs; RLS USING/WITH CHECK; pooled connection reuse tests. |
| MFL-DAT-001 | MEDFLOW-owned structured records persist durably with migrations and explicit ownership. | Empty-install and upgrade tests; transaction rollback; concurrent version race; restart persistence; backup/restore test. |
| MFL-DAT-002 | Source evidence is preserved and all derived content retains provenance. | Durable object storage with content hash/version; authorization-protected references; source-to-derivative lineage; amendment and retention tests. |
| MFL-TXN-001 | A domain mutation, idempotency result, audit reference and outbox record commit atomically. | PostgreSQL integration tests with failure before/after commit and concurrent idempotency-key races. |
| MFL-TXN-002 | Consumer effect and inbox deduplication commit atomically; delivery is treated as at-least-once. | Duplicate delivery, out-of-order aggregate version, worker crash, retry exhaustion, DLQ quarantine and authorized replay tests. |
| MFL-CLN-001 | Clinical candidates cannot become approved clinical records without an independently verified authorized human attestation. | Signature/attestation verification, scoped reviewer authority, target revision/hash binding, anti-replay and negative API tests. |
| MFL-WF-001 | Clinical and operational pathways are versioned independently and reconciled through an approved crosswalk. | Machine-readable registry; exhaustive transition/role/evidence tests; governance approval and version migration tests. |
| MFL-INT-001 | Every external datum has declared authority, direction, partner identifier, profile/version, freshness and reconciliation owner. | Institution-specific source-of-truth registry; adapter contract tests; stale/conflict/outage/reconciliation scenarios. |
| MFL-OPS-001 | Local failures are bounded and degraded states are explicit. | Process/DB/object-store/IdP/network/worker failure injection; queue limits and backpressure; runbooks; measured recovery drills. |
| MFL-OPS-002 | Capacity and SLO claims are backed by declared workload and hardware. | Reproducible load/stress/spike/soak tests; p50/p95/p99, saturation and error measurements; resource and queue limits. |
| MFL-GOV-001 | No PHI is used before institutional security, legal/privacy and clinical governance gates. | Approved data-flow and threat models, legal assessment, data-processing roles, retention/rights procedures, clinical scope and institutional approval. |

## 6. Priority risk interpretation

Use the existing risk-register methodology (ordinal Likelihood × Severity × Detectability, 1–5 each) only for screening. It is not a probability model or a substitute for hazard analysis. Preserve the existing risks and prioritize these before any real-record pilot:

1. **Wrong-patient association / ambiguous identity (R-003):** severity can be catastrophic; no automatic fuzzy merge. Route ambiguity to authorized adjudication and preserve identifiers/source provenance.
2. **Client-controlled identity or role (R-002):** the current header is demo-only; production API requires server-side authentication and contextual authorization.
3. **Volatile persistence mistaken for durable record (R-005):** all demo data is synthetic; no real record until durable storage, migrations and restore are tested.
4. **PHI leakage (R-004):** minimize event/log/trace payloads; use opaque references and authorized dereference; validate telemetry and egress.
5. **Outbox/integration duplication, gaps or loss (R-006):** real DB transaction and worker crash tests are required; in-memory simulation is insufficient.
6. **Wrong source-of-truth or stale partner data (R-008):** no write-back until partner-specific authority and reconciliation are approved.
7. **Backup/restore and offline recovery (R-010):** no RPO/RTO promise until measured on target hardware and institution process.
8. **Clinical scope/regulatory/human factors (R-012/R-014):** intended use, hazard analysis, clinical governance and representative-user validation are required for relevant features.

Do not lower a severity-5 item because its ordinal product falls below an arbitrary band.

## 7. Dependency-ordered implementation plan

### Phase 0 — Baseline and branch integrity

- Keep this feature branch as the working baseline until PR #1 is reviewed.
- Resolve the repository integration state: ensure `main` receives the accepted baseline only through the normal reviewed PR path; do not silently treat feature-branch CI as a production release.
- Reconcile stale documentation that says current CI is pending or Ajv was skipped; link run 49955793745 and preserve the older record as historical where appropriate.
- Add a contract/schema registry manifest and machine-readable conformance report in a later W0 change; do not change v1/v2 semantics in this baseline commit.

**Exit:** documented branch/PR state; reproducible CI evidence; requirements, risks and ADRs cross-linked.

### Phase 1 — Identity and tenant boundary (P0)

- Define an identity-provider port and institutional identity context before choosing a vendor.
- Resolve principal, tenant, facility, department/care relationship, purpose and session validity server-side.
- Distinguish human, service and system actors.
- Implement deny-by-default authorization for endpoints, repositories, jobs, exports and object references.
- Make break-glass time-bounded, reasoned and retrospectively reviewed.
- Retain a synthetic test adapter; never treat it as production authentication.

**Exit:** adversarial authorization tests pass; spoofed roles and cross-tenant/facility access fail closed. No PHI yet.

### Phase 2 — Durable persistence and evidence (P0)

- Add PostgreSQL migrations and repositories behind domain-owned ports.
- Start with Organization/Tenancy, Patient Administration and Workflow-owned records needed by the first vertical slice.
- Use composite tenant-aware references and explicit versions; evaluate RLS with a restricted application role and pooled connection reuse.
- Implement canonical idempotency request digests and optimistic concurrency.
- Store original capture bytes in institution-controlled object storage; retain hash, storage version, actor, timestamp, source, classification and retention metadata in PostgreSQL.
- Add audit/evidence append-only and correction lineage semantics.

**Exit:** real PostgreSQL integration suite passes; restart and rollback semantics demonstrated; RLS and pool tests pass; restore and object integrity are proven with synthetic records.

### Phase 3 — Durable workflow transaction and recovery (P0)

- Implement outbox and inbox tables in owning contexts.
- Commit domain writes and outbox atomically; commit inbox and consumer effect atomically.
- Start with bounded local workers and a persisted local relay; do not add a broker unless workload/availability requirements justify it.
- Add finite retries/backoff, per-integration concurrency limits, DLQ/quarantine, authorized replay and queue-age/depth limits.
- Implement crash/restart and lost-ack scenarios against the real DB and worker process.

**Exit:** fault-injection suite demonstrates no silent committed-event loss, no duplicate business effects and explicit handling of gaps/poison events.

### Phase 4 — Patient/encounter vertical slice (P0 product)

Implement only one complete, synthetic end-to-end workflow:

`check-in → identity resolution/adjudication → encounter registration → resource/bed request → capture original evidence → candidate extraction → human review/attestation → safety/task evaluation → acknowledged handoff → operational projection`

- Use the YAML operational journey and seven-stage clinical kernel as separate models connected through the approved crosswalk.
- Use synthetic identifiers/data exclusively until institutional gates pass.
- Command centre reads projections; it does not become a second source of truth.
- Clinical kernel results are workflow signals, not diagnoses or autonomous treatment decisions.

**Exit:** the flow survives duplicate submissions, stale versions, identity ambiguity, process restarts, replay, partner unavailability and incomplete handoffs; each state change has an accountable actor and audit lineage.

### Phase 5 — Integration and on-prem operations (P1)

- Discover one real pilot institution's incumbent systems and actual interface profiles before choosing FHIR/HL7/DICOM implementation versions.
- Build one adapter at a time with authority/direction/freshness/reconciliation rules.
- Package signed offline-capable deployment, config validation, migrations, SBOM, key management, metrics/logs/traces, backup/restore and operator runbooks.
- Calibrate capacity using authorized operational workload and target hardware. Keep pilot SLOs as proposals until measured.
- Complete legal/privacy, security, clinical and institutional reviews specific to the site and intended use.

**Exit:** institution-defined acceptance tests and operational drills pass; no generic claim of regulatory compliance or clinical safety substitutes for site acceptance.

## 8. Operational and validation rules

- No numeric availability, RPO, RTO, capacity or latency commitment is accepted without a declared workload, hardware profile, test method, raw results and repeatable artifact.
- Keep core API/database budgets separate from OCR/ASR, analytics, export and inference worker budgets.
- Bound connection pools, queue depth/age, payload size, retries, worker concurrency, CPU, memory, disk and external calls.
- Apply per-integration bulkheads, timeouts, circuit breakers and admission control.
- When PostgreSQL is unavailable, do not acknowledge durable writes or clinical approvals as successful.
- When object storage is unavailable, do not approve newly captured evidence that cannot be durably preserved.
- When a partner is unavailable, show pending/stale state; do not claim external completion or perform uncontrolled dual-write.
- Preserve UTC timestamps and source-local offsets where relevant; retain recorded/effective times and provenance.
- Simulation, unit tests, DB integration, load tests, security testing, clinical validation and institutional acceptance remain distinct evidence classes.

## 9. Current documentation corrections required

The following documents contain status statements that predate the latest verified CI run:

- `docs/governance/p0-p1-simulation-risk-register.md`: its snapshot says one Ajv test was skipped and the latest CI awaited. Update with the current 56/56 test and 44/44 simulation evidence, keeping the in-memory limitations intact.
- `docs/research/core-assumptions-register.md` (A-009): replace the “awaiting next GitHub Actions run” status with the current CI evidence.
- `docs/architecture/core-contract-compatibility.md`: update the sentence that says the first post-commit Ajv run is pending. V2 activation remains pending despite schema validation passing.
- `docs/adr/ADR-010-json-schema-conformance-ci.md`: mark the current-head CI criterion as met for the inspected workflow run; retain SBOM, machine-readable report and v1/v2 adapter/cutover items as open.

These are documentation-status corrections only. They do not close PostgreSQL, identity, integration, safety or institutional requirements.

## 10. Open decisions that require institution discovery

Do not invent answers now:

- Which public institution, jurisdiction (federal/state), facility network and departments define the pilot?
- Which incumbent HIS/EHR, LIS, RIS/PACS, pharmacy, ERP, identity and reporting systems are authoritative?
- Which identity standards and local identity lifecycle are actually available?
- What are the real patient/encounter volumes, concurrency, shift peaks, media sizes, retention and interface rates?
- Which clinical workflows and local protocols are approved by clinical governance?
- What are the institution's legal roles, purposes, retention, archive, rights, incident and procurement requirements?
- What hardware, network segmentation, power redundancy, backup platform and operator capacity exist?
- Which functions are administrative, clinical support or potentially medical-device software by intended use?

## 11. Evidence and references

### Repository evidence
- [README and run instructions](../../README.md)
- [ADR-008 — on-premises integrated architecture](../adr/ADR-008-onprem-integrated-hospital-operating-system.md)
- [ADR-009 — CloudEvents wire envelope](../adr/ADR-009-cloudevents-wire-envelope.md)
- [ADR-010 — JSON Schema CI](../adr/ADR-010-json-schema-conformance-ci.md)
- [ADR-011 — modular monolith and Ports/Adapters](../adr/ADR-011-core-modular-monolith-and-ports-adapters.md)
- [ADR-012 — simulation-first validation](../adr/ADR-012-simulation-first-validation-boundary.md)
- [Core reference architecture](core-reference-architecture.md)
- [Domain boundaries](core-domain-boundaries.md)
- [Data ownership and PostgreSQL verification gates](core-data-ownership.md)
- [Security and authority model](core-security-model.md)
- [Transaction and event model](core-transaction-model.md)
- [Recovery and degraded-mode model](core-recovery-model.md)
- [Contract compatibility matrix](core-contract-compatibility.md)
- [Requirements-to-tests traceability](../governance/p0-p1-requirements-traceability.md)
- [Risk register and scoring methodology](../governance/risk-register.md)
- [Evidence register](../research/evidence-register.md)
- [Simulation methodology](../research/simulation-methodology.md)
- [Master engineering execution plan](../roadmap/master-engineering-execution-plan.md)

### External primary references already recorded in the evidence register
- [ISO/IEC/IEEE 15288:2023](https://www.iso.org/standard/81702.html)
- [ISO/IEC/IEEE 42010:2022](https://www.iso.org/standard/74393.html)
- [IEC 80001-1:2021](https://www.iso.org/standard/72058.html)
- [JSON Schema Draft 2020-12](https://json-schema.org/draft/2020-12/json-schema-validation)
- [CloudEvents specification](https://github.com/cloudevents/spec/blob/main/cloudevents/spec.md)
- [PostgreSQL Row Security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
- [NOM-004-SSA3-2012 official text](https://sidof.segob.gob.mx/notas/docFuente/5272787)
- [NOM-004-SSA3-2012 official registry](https://platiica.economia.gob.mx/normalizacion/NOM-004-SSA3-2012/)
- [NOM-024-SSA3-2012 official registry](https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/)
- [DOF personal-data laws decree, 20 March 2025](https://dof.gob.mx/nota_detalle.php?codigo=5752569&fecha=20/03/2025)
- [HL7 FHIR publication directory](https://www.hl7.org/fhir/directory.html)

**Baseline disposition:** retain the architecture decisions and executable synthetic evidence; correct stale CI status notes; prioritize server-verified identity, real PostgreSQL/data isolation and durable evidence before integrating or exposing patient-bearing workflows. No production, clinical, legal or institutional claim is made by this document.
