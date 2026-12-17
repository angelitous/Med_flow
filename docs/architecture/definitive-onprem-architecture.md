# MEDFLOW — Definitive Architecture Baseline (ADR-008)

**Status:** accepted product decisions; target architecture, not a production deployment.
**Decision date:** 2026-12-16.
**Deployment:** on-premises.
**Initial product:** integrated hospital operating platform.
**Automation:** adaptive, policy-bounded.
**Commercial priority:** public healthcare institutions in Mexico.

## 1. Product thesis
MEDFLOW is an on-premises hospital operating and orchestration system. It connects patient access, clinical work, diagnostics, beds, resources, workforce, administration, evidence and institutional intelligence through shared identities, events and workflows. It is not a replacement-first EHR and does not assume a hospital can replace incumbent systems in one migration.

The first product is integrated: a common core and connected patient journey, not disconnected point solutions. The first implementation activates a bounded end-to-end workflow while hospital domains share contracts, identity, policy, provenance and integration standards.

Public institutions are the primary commercial design center. Private-sector deployments remain supported through configuration and tenant isolation, but do not drive initial deployment assumptions.

## 2. Deployment topology: on-premises first

Each institution operates a dedicated MEDFLOW installation inside an institution-controlled data center or approved private infrastructure boundary:

- **Application plane:** web UI, API and modular-monolith runtime.
- **Workflow plane:** scheduler, outbox dispatcher, asynchronous workers, retry queues and dead-letter handling.
- **Data plane:** institution-controlled PostgreSQL, encrypted object storage, search/index services where required, and backup repositories.
- **Integration plane:** institution-network adapters to HIS/EHR, LIS, RIS/PACS, pharmacy, ERP, HR, identity, devices and government reporting.
- **Security plane:** institutional identity federation, secrets and key management, certificates, network segmentation and audit.
- **Observability plane:** local metrics, traces and logs with PHI minimization; export only approved operational telemetry.
- **Administration plane:** signed offline-capable deployment bundles, configuration, migration and recovery tooling.

No critical runtime dependency may require a public SaaS control plane, public DNS, third-party hosted authentication, externally managed database, or internet access for ordinary hospital workflows. External connectivity is optional and institution-approved, not a hidden runtime requirement.

### Connectivity and degraded operation
The application must remain usable within the hospital LAN when internet or external vendor services are unavailable. Integrations use durable local queues, bounded retries, reconciliation and visible stale-data states. Offline capture is controlled: encrypted local persistence, expiry, identity binding and conflict reconciliation. It is not permission to silently fork or overwrite the clinical record.

### Data and recovery
- Institution owns and controls production data, encryption keys, backup policy and retention schedule.
- Encrypt databases, object storage, backups, replicas and transport links.
- Keep original media immutable; derivatives retain parent hashes and transformation metadata.
- Support institution-controlled backup export, restore drills, recovery objectives and documented exit/export.
- Separate development, validation, training and production; synthetic data is the default outside approved production environments.
- No identifiable data leaves the institution boundary by default. Remote support, telemetry, model download or data export requires explicit institutional approval and audit.

### Deployment lifecycle
Provide reproducible, versioned and signed release artifacts; pinned dependencies; SBOM; migration plans; health checks; rollback/forward-fix strategy; backup verification; and installation/upgrade runbooks. The first architecture remains a modular monolith with separately scalable workers, not premature microservices or Kubernetes by default.

## 3. Integrated product architecture

### Shared core
1. Identity, organization, facility and contextual authorization.
2. Patient identity resolution, encounter and longitudinal references.
3. Resource registry: units, beds, rooms, devices and service capacity.
4. Workflow engine: versioned definitions, task graph, ownership, SLA, dependencies, exceptions and escalation.
5. Evidence and provenance ledger: source, author, timestamp, version, attestation and audit.
6. Integration gateway: canonical model, versioned adapters, source-of-truth registry and reconciliation.
7. Capture gateway: forms, text, voice, image, PDF and external messages.
8. Notification and communication preferences.
9. Operational read models and command center.
10. Governed analytics, dataset lineage and model registry.

### First integrated vertical slice
Registration/admission -> encounter -> bed/transfer and care-team context -> multimodal capture -> structured draft -> completeness/consistency validation -> authorized human review -> task and result follow-up -> discharge barriers -> closure evidence -> operational command-center projection.

The first deployment is not every hospital module switched on. It is one real workflow spanning a bounded set of departments with ownership, integration contracts and measurable baseline.

### Domain boundaries
Retain the modular-monolith approach and domain ownership already documented in the hospital operating model. Domains include Identity & Access; Organization & Facility; Patient & Encounter; Patient Flow; Clinical Workspace; Orders & Diagnostics; Medication & Pharmacy; Workforce; Supply Chain; Finance & Revenue; Facilities & Biomedical; Quality, Safety & Governance; Administrative Workflow; Interoperability; and Intelligence & Research.

Each domain owns its write model. Cross-domain state changes use application commands or versioned events, never direct writes into another domain's tables. The command center is a projection, not a competing system of record.

## 4. Adaptive automation policy
Adaptive means the degree of automation changes by action class, risk, confidence, data freshness, institutional policy, user authority and reversibility. It does not mean unrestricted agent autonomy.

| Action class | Default behavior | Guardrail |
|---|---|---|
| Read, summarize operational state | Automated | Permission-filtered, source and freshness visible |
| Draft forms, notes, summaries or extracted facts | Automated draft | Never commit as approved clinical record without authorized review |
| Reversible administrative actions | Conditional execution | Explicit institution policy, scoped service identity, fresh source, idempotency and audit |
| Assign/route tasks and reminders | Conditional execution | Approved workflow definition, owner, SLA, deduplication and escalation |
| Bed/resource allocation, procurement or finance commitment | Recommendation / approval | Authorized human approval and policy validation |
| Clinical stratification | Recommendation | Validated intended use, explainability, human ownership and monitoring |
| Diagnosis, prescribing, treatment, triage override, clinical signing | Not autonomously executable | Authorized clinician/system remains responsible |

Every automation decision returns decision class, reasons, policy version, source freshness, model/rule version where relevant, actor, approval requirement and audit reference. Missing or stale data lowers automation; it never increases it. A confidence score alone cannot authorize an action.

Institutional policy may make automation more restrictive. It cannot override hard safety boundaries in code. Actions must be idempotent, attributable, observable, reversible where possible, and recoverable after interruption.

## 5. Interoperability and source of truth
Create a source-of-truth registry per institution and data element. Record authoritative source, allowed direction (read, propose, write-back), protocol/profile, mapping version, reconciliation owner and freshness SLA. Use FHIR where the incumbent supports an agreed profile; HL7 v2 or controlled APIs/files where required. Do not assume standards support, network access or data quality without interface discovery and contract tests.

No shadow-write. A write-back is disabled until the institution approves source, semantics, authorization, idempotency, reconciliation and rollback behavior.

## 6. Public-sector product and delivery requirements
- Institution-controlled installation and data custody.
- Procurement-ready technical specifications, bill of materials, support model, service levels, training and total-cost-of-ownership estimates.
- Documented interoperability, data export, auditability, accessibility, continuity and vendor-exit procedures.
- Configuration profiles for multi-facility networks and heterogeneous legacy systems.
- Evidence for security controls, software provenance, vulnerability management, patch cadence and incident response.
- Transparent implementation milestones, acceptance tests, handover, local administrator training and support escalation.
- Validate procurement and contracting pathways per institution and jurisdiction; do not assume a single public procurement route or claim eligibility/certification without evidence.

Public-first does not mean bespoke forks for every institution. Use a governed product core, versioned configuration profiles and adapter contracts.

## 7. Security, privacy and clinical safety
Enforce deny-by-default RBAC + ABAC, facility and care-relationship scope, purpose limitation, minimum necessary access, break-glass with retrospective review, MFA/federated identity where institutionally available, service-account scoping, key rotation, encrypted storage and audit export. Background jobs carry explicit institution and service identity. PHI is excluded from logs and queue payloads unless a specific secure contract requires otherwise.

Clinical facts extracted from voice, images or documents remain candidates until reviewed under institutional policy. Preserve source media, source spans, uncertainty, provenance and amendments. No autonomous diagnosis, prescribing, treatment, clinical signing or triage override. Do not use this engineering prototype for real patient care before security, privacy, clinical safety, usability and institutional validation.

## 8. Runtime and technology decisions
- TypeScript/Node.js modular monolith as the initial application boundary.
- PostgreSQL as transactional system of record, institution-managed.
- Institution-controlled S3-compatible object storage or equivalent.
- Local durable outbox/worker queue first; broker abstraction for an institution-approved message broker later.
- OpenTelemetry-compatible local observability with PHI-safe defaults.
- FHIR/HL7 and legacy adapters isolated from domain logic.
- Model inference local by default; external model endpoints disabled until institution approval and data-processing review.
- Web UI served from the on-premises installation; no mandatory Vercel runtime.
- No mandatory Supabase hosted Auth/DB/Storage. Supabase is not an architecture dependency unless self-hosting is explicitly assessed and supported.

## 9. Incompatibilities and migration actions

| Existing assumption / artifact | Conflict with accepted decisions | Required action |
|---|---|---|
| Foundational architecture describes public SaaS/shared application plane and private deployment as alternatives | On-prem is now the default and required target | Replace topology with institution-controlled installation |
| Supabase managed Postgres/Auth/Storage and Vercel hosting appear as implementation candidates | Managed external control planes may violate data custody, connectivity and procurement constraints | Remove as default dependencies; define local PostgreSQL, object storage, identity federation and app runtime |
| Strategy targets public and private institutions equally | Public is commercial priority | Make public hospitals/networks the primary design center; retain private compatibility |
| No explicit offline/internet-loss runtime contract | Hospital LAN and external connectivity may be isolated | Add local operation, durable integration queues, downtime capture and reconciliation |
| Automation is policy-driven but lacks an executable decision contract | Adaptive automation needs enforceable action-level boundaries | Add policy engine and tests for execute / draft / recommend / approval / deny |
| Product domains and broad hospital map | No fundamental conflict | Preserve shared core and progressive activation; do not build all domains at once |

## 10. Acceptance gates

### On-prem installation
1. Clean installation succeeds in an isolated network using signed/pinned artifacts.
2. Core patient-flow workflow works with internet egress disabled.
3. No runtime call to Vercel, Supabase hosted services or external model APIs is required.
4. Backup restore and institution-controlled export are tested.
5. Secrets, keys, certificates and service identities are institution-managed.

### Integrated workflow
6. Synthetic patient journey crosses registration, encounter, tasks, resource state and closure with idempotent event replay.
7. Source-of-truth and freshness are visible for each integrated data element.
8. Failed integrations are retried, dead-lettered and reconciled without duplicate business effects.
9. Staff can execute documented downtime/manual fallback and reconcile later.

### Adaptive automation
10. Stale, missing or conflicting inputs never increase automation authority.
11. Draft clinical content cannot be committed as approved without required human attestation.
12. Clinical decisions and treatment actions cannot be autonomously executed.
13. Reversible administrative automation requires policy, authorized service identity, fresh source, idempotency and audit.
14. Consequential resource, procurement and finance actions require approval.

### Public-sector readiness
15. Deployment, security, interoperability, training, support, export and exit artifacts are versioned and testable.
16. Each pilot has named institutional owners, approved data scope, baseline, acceptance criteria and support model.

## 11. Delivery sequence
- **P0 — on-prem platform foundation:** deployment manifests, local configuration, secrets, health checks, PostgreSQL migrations, object storage contract, local worker/outbox, backup/restore and synthetic test environment.
- **P0 — integrated hospital flow:** organization/facility, identity references, encounter, task/workflow, bed/resource state, evidence and command-center projections.
- **P0 — adaptive policy engine:** action classification, decision contract, institutional policy configuration, audit and deterministic tests.
- **P1 — clinical capture and continuity:** multimodal ingestion, candidate extraction, templates, human review, source-linked summaries and diagnostic acknowledgement.
- **P1 — public-sector integration pack:** adapter templates, interface inventory, procurement specification, implementation/training/support package.
- **P2 — resource and administrative domains:** workforce, pharmacy, supply chain, finance and facilities through governed adapters/workflows.
- **P3 — institutional intelligence:** analytics and predictive models after validation and governance.

Do not split the modular monolith into microservices or adopt an orchestrator until measured availability, scaling or institutional operations justify it.
