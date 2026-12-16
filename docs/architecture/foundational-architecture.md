# MEDFLOW Foundational Technical Architecture
**Decision:** modular monolith first; domain-oriented boundaries; event-driven integration; multi-tenant by design.  
**Target:** public + private institutions; integrated pilot; long-term healthcare intelligence.

## 1. System shape
Start with a modular monolith and a single deployable API/application boundary, backed by PostgreSQL. Keep domain modules independently testable and enforce module ownership. Extract services only when scale, isolation, deployment cadence, security boundary or integration volume justifies the operational cost.

Logical layers:
1. Experience: web application, responsive/mobile capture, staff inbox, administration console.
2. Edge/API: authentication, tenant resolution, authorization, rate limits, request validation, idempotency.
3. Application: use cases, commands, queries, workflow orchestration.
4. Domain: bounded contexts, aggregates, policies, invariants and domain events.
5. Data: PostgreSQL, object storage, search index and analytical read models.
6. Integration: FHIR/HL7 adapters, document import/export, identity provider, messaging.
7. Intelligence: governed metrics, cohort pipelines, model registry/evaluation and research workspaces.
8. Platform: observability, secrets, backups, disaster recovery, CI/CD and security controls.

## 2. Deployment topology
- Public SaaS: shared application plane, strict tenant-scoped data plane and per-tenant encryption/key strategy as risk and customer requirements dictate.
- Private/regulated deployments: isolated database, storage and/or dedicated application environment where contract and threat model require it.
- Environment separation: development, test, staging and production with separate credentials, datasets and keys.
- No production patient data in developer environments. Synthetic fixtures are the default.
- Object storage holds source documents/media; database stores metadata, access policy, hashes and references. Signed, short-lived access URLs only after authorization.
- Queue/outbox supports reliable asynchronous work; dead-letter and replay are controlled and audited.

## 3. Multi-tenancy and security
Every tenant-owned aggregate has a tenant identifier. Tenant context is resolved from authenticated membership, never trusted from arbitrary client input. Enforce authorization in application services and database row-level security as defense in depth. Composite foreign keys or equivalent constraints prevent cross-tenant references. Background jobs carry an explicit tenant context and service identity.

Use RBAC for role grants and ABAC for contextual decisions (facility, relationship to encounter, purpose, sensitivity, consent, emergency-access policy). Deny by default. Privileged access is time-bounded, justified and audited. Break-glass access requires reason, elevated alerting and retrospective review.

Separate workforce identity from patient identity. Support patient identity matching with confidence and human adjudication; do not auto-merge uncertain records. Use MFA/SSO integration for staff; service accounts have scoped credentials and rotation.

## 4. Data classification and segregation
Minimum classes:
- Public product metadata.
- Institutional operational data.
- Identifiable patient data / sensitive personal data.
- Clinical record and source media.
- Restricted legal/incident material.
- De-identified or pseudonymized research derivatives.
- Aggregated metrics with disclosure controls.

Clinical, administrative, legal and research purposes are distinct. A user having access to one purpose does not automatically grant access to another. Research access requires separate protocol, authorization/legal basis, minimization and governed dataset release. Analytics should use purpose-built views or derived datasets, not broad production-table access.

## 5. Capture pipeline
1. Ingest: typed form, manual entry, QR/barcode, image/PDF, audio or external API.
2. Register asset: tenant, source system, uploader, timestamp, media type, byte size, cryptographic hash, retention class and access policy.
3. Extract: OCR/ASR/parser/model creates candidate fields and spans.
4. Normalize: map units, dates, identifiers and terminology while preserving original values.
5. Validate: schema, range plausibility, duplicate detection, identity ambiguity, conflicts and missingness.
6. Review: authorized human accepts, edits, rejects or defers each candidate.
7. Commit: approved facts/documents are written with provenance and version.
8. Orchestrate: publish domain event through transactional outbox; trigger only authorized tasks and read-model updates.
9. Observe: record latency, extraction quality, reviewer corrections and pipeline errors.

Required information states: documented positive, documented negative, not assessed, not documented, not applicable, uncertain and conflicting. Never infer a negative from absence. AI output is always a candidate until reviewed when it affects the clinical/legal record. Preserve source text and location (page/region/time span), extractor/model version, confidence/uncertainty and reviewer decision.

## 6. Event and workflow architecture
Use transactional outbox for events committed with domain state. Consumers are idempotent; every command has an idempotency key and correlation ID. Event envelope includes event_id, event_type, schema_version, tenant_id, aggregate_type/id, occurred_at, actor/service identity, correlation_id, causation_id and payload. Do not put unnecessary PHI in queue payloads; use authorized references.

Events are facts, not commands. Examples: EncounterRegistered, EncounterAdmitted, BedAssigned, EncounterTransferred, EncounterDischarged, CaptureAssetRegistered, ExtractionCompleted, CandidateFactReviewed, ClinicalDocumentApproved, AdministrativeRequestSubmitted, TaskAssigned, ConsentRecorded, SafetyFindingRaised, PathwayStageAdvanced. Schema evolution is versioned and backward-compatible where possible.

Workflow definitions are institution-scoped, versioned and auditable. Tasks have owner, due date, state, escalation policy and provenance. Failed consumers retry with bounded backoff; poison messages enter a DLQ with controlled replay.

## 7. Interoperability
FHIR is the preferred API exchange target where supported, with HL7 v2 adapters where legacy interfaces require them. Confirm FHIR release, implementation guides, profiles, terminology bindings and local identifiers with each institution. Maintain an internal canonical model and explicit mappings; never assume one institution's local codes are universal. Use terminology services for ICD-10, LOINC and SNOMED CT subject to applicable licensing, national catalogues and governance. Store source code, mapped code, mapping version and mapping status.

## 8. Intelligence architecture
Separate operational OLTP from analytical workloads. Publish minimized, purpose-approved events/records into a governed analytical pipeline. Maintain dataset manifests, lineage, transformations, code version, cohort definition, time window, inclusion/exclusion logic and quality reports.

Analytics tiers:
- Operational read models: census, pending work, capacity, service throughput.
- Quality and safety: documentation completeness, handoff closure, process indicators.
- Population health: aggregate trends and surveillance with small-cell suppression and disclosure controls.
- Research: approved cohorts and reproducible datasets.
- Predictive/AI models: only after intended-use definition, representative validation, calibration, bias assessment, drift monitoring, human oversight and applicable regulatory review.

No cross-tenant analytics by default. Any benchmark or pooled analysis requires explicit contractual authorization, legal basis, de-identification risk assessment and minimum cohort/disclosure controls.

## 9. Observability and resilience
Structured logs avoid PHI by default. Correlate traces across API, queue and integrations. Monitor latency, error rate, queue age, DLQ depth, extraction quality, authorization denials and integration freshness. Define SLOs with pilot customers. Backups are encrypted and restoration is tested. Offline capture, when supported, uses encrypted local storage, expiry and conflict resolution; it must not silently overwrite server state.

## 10. Recommended implementation stack (decision candidates, not provisioned)
- TypeScript / Node.js for application and workflow domain.
- PostgreSQL as transactional system of record; RLS and migration discipline.
- Supabase may provide managed Postgres/Auth/Storage for the first controlled deployment, but security policies and server-side authorization remain MEDFLOW responsibilities.
- Vercel may host web experience/API routes if workload and regional/data-processing requirements fit; long-running workers and queue consumers may require a separate runtime.
- Object storage compatible with S3 APIs for source assets.
- Queue/outbox initially via PostgreSQL-backed outbox and worker; managed queue later if justified.
- OpenTelemetry-compatible traces/metrics/logs.
- FHIR adapter boundary isolated from domain logic.

This is an architecture recommendation. It does not claim that Supabase, Vercel, storage, identity, queues or production environments are connected or deployed.

## 11. Architecture decision records
- **ADR-001 Modular monolith first:** reduce operational complexity while enforcing bounded contexts and contracts.
- **ADR-002 Tenant isolation as invariant:** tenant context, RLS, scoped object access and automated cross-tenant tests.
- **ADR-003 Provenance-first records:** source lineage and revision history are first-class data.
- **ADR-004 Human approval for clinical facts:** extraction never silently becomes an approved clinical record.
- **ADR-005 Event/outbox integration:** reliable cross-context workflows without distributed transactions.
- **ADR-006 Purpose-separated analytics:** no unrestricted secondary use or default cross-tenant pooling.
- **ADR-007 Interoperability adapters:** canonical internal model with versioned institution-specific mappings.
