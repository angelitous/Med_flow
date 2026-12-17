# MEDFLOW Foundational Technical Architecture
**Accepted baseline:** on-premises; integrated initial product; adaptive automation; public-sector commercial priority.  
**Architecture pattern:** domain-oriented modular monolith, event-driven integration, institution-scoped data and policy.

## 1. System shape
Start with a modular monolith and a single deployable application/API boundary backed by institution-managed PostgreSQL. Keep domain modules independently testable and enforce module ownership. Run asynchronous workers separately when needed. Extract services only when measured scaling, isolation, availability, security or integration requirements justify the operational cost.

Logical layers:
1. Experience: on-prem web application, responsive/mobile capture, staff inbox and administration console.
2. Edge/API: institutional authentication, tenant/facility resolution, authorization, rate limits, validation and idempotency.
3. Application: use cases, commands, queries and workflow orchestration.
4. Domain: bounded contexts, aggregates, policies, invariants and domain events.
5. Data: institution-managed PostgreSQL, encrypted object storage, search and analytical read models.
6. Integration: FHIR/HL7 adapters, controlled file exchange, identity federation and messaging.
7. Intelligence: governed metrics, dataset lineage, model registry/evaluation and research workspaces.
8. Platform: signed releases, secrets, observability, backups, disaster recovery and security controls.

## 2. On-premises deployment topology
Each institution receives a dedicated installation inside its controlled data center or approved private infrastructure boundary. Required planes: application, workflow/workers, data, integration, security, observability and administration.

Core workflows must operate over the hospital LAN without public internet egress. No mandatory Vercel runtime, Supabase hosted database/auth/storage, public SaaS control plane or external model API. Local identity federation, institution-managed keys/secrets, local PostgreSQL, object storage and durable queues are the baseline. Internet connectivity is optional and explicitly governed.

Provide signed/versioned release artifacts, pinned dependencies, SBOM, migrations, health checks, rollback/forward-fix, backup verification and installation/upgrade runbooks. Kubernetes is not a default prerequisite.

## 3. Resilience and downtime
Use local durable outbox and workers with bounded retries, DLQ and controlled replay. External integration failure must not silently corrupt local state. Show source freshness and integration lag. Offline capture requires encrypted persistence, expiry, identity binding and conflict reconciliation. Define institution-specific RPO/RTO and test restore procedures. Preserve a documented manual fallback for critical workflows.

## 4. Security and institution data custody
Every institution-owned aggregate is institution-scoped; tenant/facility context comes from authenticated membership, never arbitrary client input. Enforce RBAC + ABAC in application services and database policies as defense in depth. Composite references prevent cross-institution links. Background jobs carry explicit institution and service identity.

Use purpose limitation, minimum necessary access, break-glass with retrospective review, MFA/federation where available, service-account scoping and rotation. Institution controls keys, backup, retention, export and production data. No PHI in ordinary telemetry or queue payloads. No cross-institution identifiable analytics or customer-data model training by default.

## 5. Data and capture pipeline
1. Ingest typed form, manual entry, QR/barcode, image/PDF, audio or external message.
2. Register asset with institution, source, uploader, timestamp, media type, hash, retention and access policy.
3. Extract OCR/ASR/parser/model candidates with source spans and model version.
4. Normalize units, dates, identifiers and terminology without losing original values.
5. Validate schema, plausibility, duplicates, identity ambiguity, conflicts and missingness.
6. Route for authorized human review.
7. Commit only approved facts/documents with provenance and version.
8. Publish domain event through transactional outbox.
9. Observe latency, extraction quality, reviewer corrections and errors.

Missing, unknown, not assessed, not documented, not applicable, uncertain and conflicting remain distinct states. Never infer a negative from absence. Preserve source material and all amendments.

## 6. Event and workflow architecture
Transactional outbox; idempotent consumers; idempotency keys; correlation and causation IDs; versioned event envelope. Avoid PHI in events; use opaque references and authorized reads. Workflow definitions are institution/facility scoped and versioned. Tasks have owner, due time/SLA, state, escalation and evidence. Failed consumers retry with bounded backoff and enter DLQ for controlled replay.

## 7. Adaptive automation
Automation policy is evaluated per action, not by a single global autonomy switch. Inputs include action class, institution policy, service identity, actor authority, source freshness, idempotency, reversibility and required human attestation.

- Read-only operations: automated within access scope.
- Clinical notes/summaries/extraction: draft only until authorized review.
- Reversible administrative actions: execute only with explicit institutional policy, authorized service identity, fresh source, idempotency and audit.
- Task routing: execute only through approved workflow definitions and accountable owner/SLA.
- Clinical decisions: recommendation only; never autonomous diagnosis, prescription, treatment, triage override or clinical signing.
- Resource allocation, procurement and finance commitments: require authorized human approval.

Missing or stale data never increases automation authority. Confidence scores alone never authorize actions. The executable guardrail is implemented in the automation policy engine and covered by deterministic tests.

## 8. Interoperability and source of truth
Maintain a source-of-truth registry per institution and data element, including authority, allowed direction, protocol/profile, mapping version, reconciliation owner and freshness SLA. Use FHIR where supported and agreed, HL7 v2 where required, and controlled APIs/files for legacy systems. Write-back remains disabled until contract, semantics, authorization, idempotency, reconciliation and rollback are approved.

## 9. Public-sector readiness
Provide procurement-ready specifications, bill of materials, security/software provenance artifacts, interface inventory, implementation and migration plan, training, support/SLA definitions, data export/exit and TCO model. Support multi-facility configuration without bespoke forks. Validate procurement and legal requirements per institution; do not claim certification or eligibility without evidence.

## 10. Analytics and model governance
Separate OLTP from analytical workloads. Use purpose-approved, minimized data with dataset manifests, lineage, transformations, code version, cohort definition and quality reports. Predictive models require intended-use definition, representative validation, calibration, subgroup evaluation, drift monitoring, human oversight and rollback. Model inference is local by default.

## 11. Explicitly rejected defaults
- Public SaaS/shared application plane as the default deployment.
- Mandatory Vercel hosting or Supabase managed services.
- Internet dependency for core hospital workflows.
- Microservices/Kubernetes before operational evidence.
- Autonomous clinical decisions or consequential institutional commitments.
- Cross-institution identifiable analytics by default.

These are architecture constraints, not claims that a production on-prem environment has already been provisioned.

## 9. Normative engineering contracts and pathways
Bounded-context ownership, command/event/API rules, document/task lifecycles and adaptive automation are in contracts-and-pathway-engineering-standard.md. Hospital workflows and exception semantics are in hospital-pathway-catalogue.md; initial machine-readable admission pathway is ../../pathways/v1/patient-journey-core.yaml. Capacity, release gates and backpressure are in ../engineering/capacity-and-delivery-guardrails.md. Existing v1 schemas remain stable; proposed stricter contracts are under contracts/v2 and require explicit adapters before adoption.
