# MEDFLOW Engineering Contracts Standard
Version 1.0.0 | Normative for new development

## Contract hierarchy
Domain invariants govern internal state. Application commands/queries expose use cases, never tables. Events publish committed facts and are immutable. Integration contracts map external standards and institution profiles. UI contracts are projections, never clinical truth. Breaking changes require a major version and migration plan; additive optional fields are minor; semantic clarifications are patch.

## Bounded contexts and ownership
- Identity & Access: principals, memberships, role grants, scopes, service identities.
- Organization & Resource: institution/facility/service hierarchy, beds, assets.
- Patient Administration: patient identity, identifiers, merge adjudication, encounter lifecycle.
- Clinical Record: authored documents, observations, amendments, attestations.
- Capture & Evidence: original assets, hashes, extraction runs, provenance, review decisions.
- Workflow: definitions, instances, tasks, timers, escalation, approvals.
- Patient Safety: safety findings and policy evaluations; never diagnosis/treatment authority.
- Diagnostics Integration: order/status/result references and acknowledgement; not external LIS/RIS/PACS source records.
- Medication & Pharmacy: reconciliation, formulary/stock/dispense references; not independent prescribing.
- Supply & Finance: requisitions, stock movements, approvals and reconciliation.
- Interoperability: endpoints, mappings, external IDs, source-of-truth registry, delivery receipts.
- Quality & Intelligence: governed metrics, snapshots, quality cases, model registry; no writes into source domains.

Each context owns its tables and migrations. Cross-context access only through application interfaces, read models or versioned events. No cross-context SQL writes or shared mutable ORM entities.

## Mandatory record metadata
Institution-owned records: id, tenant_id, facility_id where applicable, created_at, updated_at, record_version, status, source_system, created_by and provenance reference. UTC timestamps; preserve original offset where meaningful. Opaque UUID/ULID IDs. External identifiers namespaced by assigning authority. Clinical facts additionally carry effective_at, recorded_at, author, status, terminology/code system, value/unit, source reference and correction lineage. Distinguish absent, unknown, not assessed, not documented, not applicable, uncertain and conflicting. Absence is never a negative.

## Command contract
A command expresses intent, not a database patch. Required metadata: command_id, command_type, contract_version, tenant_id, facility_id, actor_id/type, occurred_at, correlation_id, causation_id, idempotency_key, expected_record_version, payload, purpose_of_use and authorization_context.
- Resolve tenant/facility and actor from authenticated server context; ignore client authority claims.
- Validate schema, authorization, purpose, invariants and expected version before mutation.
- Reject stale writes; never last-write-wins for clinical records.
- Same idempotency key and payload returns original outcome; same key with different payload is conflict.
- Mutation and outbox append commit in one database transaction.
- No command bypasses owning domain.

## Event contract
Use CloudEvents-compatible envelope semantics. Required attributes: specversion, id, source, type, subject, time, datacontenttype, dataschema; MEDFLOW extensions: tenantid, facilityid, correlationid, causationid, aggregateid, aggregateversion, actorid, classification, occurredat, recordedat.
- Event means a committed domain fact, not a command or notification.
- Payload contains minimum necessary data and opaque references; no narrative, patient name, national identifier or binary media.
- Delivery is at-least-once; consumers idempotent. No exactly-once claims.
- Ordering is per aggregate only, never global.
- Consumers record event ID/result/attempts. Poison messages enter quarantined DLQ; replay is authorized, bounded and cannot rewrite history.
- Schema compatibility checked in CI against registered consumers.

## API contract
Version prefix /api/v1; OpenAPI is HTTP source of truth; JSON Schema 2020-12 validates payloads. Stable error shape: type, title, status, detail, instance, code, correlation_id. Opaque cursor pagination and maximum page size. Mutations require idempotency, authorization and optimistic concurrency. Explicit timeouts, payload limits, rate limits, request IDs and audit events. No PHI in URLs, logs, traces, metric labels or exceptions.

## Clinical document lifecycle
draft -> in_review -> approved -> amended | entered_in_error -> archived. Approval is attested by an authorized human identity scoped to facility/service and document type. Amendments append revision with reason, author, timestamp, hash and supersedes link. Corrections never silently overwrite. AI/OCR/ASR output is a candidate, never approved fact or authored note.

## Workflow task lifecycle
created -> ready -> assigned -> in_progress -> blocked -> ready | completed | cancelled | escalated. Transitions guarded by role, policy, prerequisites and record version. Exactly one accountable owner at a time. Completion requires evidence or explicit not-applicable reason. Blocked tasks require blocker code, owner and next review time. Escalation never silently reassigns clinical responsibility.

## Adaptive automation authority
A: read-only retrieval, normalization and non-clinical presentation; automatic within authorization.
B: extraction, summarization and risk signals; candidate/recommendation only, human review before clinical use.
C: reversible administrative updates; automatic only under institution policy, authorized service identity, fresh source, idempotency, compensation and audit.
D: clinical decisions, orders, prescribing, treatment, triage override, clinical attestation, resource allocation or financial/procurement commitment; no autonomous execution.
Unknown/stale/conflicting input never increases authority. Confidence alone never authorizes action. Store policy version, provenance, decision, guardrails, identity and outcome.

## Interoperability
Source-of-Truth Registry per institution/data element: authoritative system, direction, profile/version, mapping version, freshness SLA, reconciliation owner, write-back permission and downtime behavior. Use FHIR only where partner capability/profile agreement exists; support HL7 v2 and controlled files through adapters. DICOM studies remain in PACS/VNA; MEDFLOW stores references, workflow and acknowledgement. Never dual-write without reconciliation.

## Reliability
Transactional outbox; no DB/broker dual-write. Bounded exponential retry with jitter, finite retry budget, DLQ and approved replay. Circuit breaker/bulkhead per integration. Backpressure defers noncritical work before DB or worker exhaustion. Liveness/readiness separate. Health distinguishes degraded, unavailable and stale. Institution defines RPO/RTO and restore drills. Queue is never sole copy of clinical fact.

## Existing v1 compatibility
Existing v1 schemas for event envelope, workflow task, clinical document, capture asset and user profile are preserved unchanged. Stricter event/task contracts are proposed in contracts/v2; they are not active until explicit v1-to-v2 adapters, compatibility tests, migration window and consumer cutover exist. V2 adds facility scope, classification, aggregate version, idempotency semantics and waiting_external/needs_human_review task states. Never reinterpret v1 payloads silently.

## Acceptance
No feature is accepted without schema/examples, owner, auth/purpose rules, state machine, error semantics, idempotency/concurrency, audit/provenance, migration/compatibility, positive/negative/cross-tenant/replay/failure tests, observability, rollback and operator runbook.
