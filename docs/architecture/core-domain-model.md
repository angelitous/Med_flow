# MEDFLOW Core Domain Model
This is the initial conceptual contract. Physical schema and API payloads must be versioned separately and reviewed before migration.

## 1. Modeling rules
- Every institution-owned record is tenant-scoped.
- IDs are opaque UUID/ULID values; external identifiers are namespaced by assigning authority.
- Clinical facts retain source, status, author, time and correction lineage.
- Patient identity and encounter identity are separate.
- Administrative workflow records do not automatically become clinical facts.
- Research derivatives are separate assets with dataset lineage and release authorization.
- Timestamps are stored in UTC; original timezone/offset is retained where operationally relevant.
- Soft deletion is not a substitute for legally required retention or verified erasure workflows.

## 2. Core entities
| Entity | Key fields / relationships | Purpose |
|---|---|---|
| Tenant | id, legal_name, tenant_type, status | Public/private institutional boundary |
| Organization | id, tenant_id, parent_id, type | Health network or organization |
| Facility | id, tenant_id, organization_id, timezone | Physical care site |
| ServiceUnit | id, facility_id, code, name | Ward, department, clinic |
| Bed | id, unit_id, bed_code, operational_status | Capacity inventory |
| User | id, identity_provider_subject, status | Workforce identity |
| Membership | tenant_id, user_id, role grants, scope | Tenant access |
| Role / Permission | role_id, permission, scope | RBAC policy |
| Patient | id, tenant_id, status, demographics reference | Patient identity within tenant |
| PatientIdentifier | patient_id, assigning_authority, identifier, status | Namespaced identifiers |
| IdentityMatchCase | candidate patient IDs, match evidence, adjudication | Human resolution of ambiguous identity |
| Encounter | id, tenant_id, patient_id, facility_id, status, admitted_at, discharged_at | Care episode |
| EncounterLocation | encounter_id, bed_id, start_at, end_at | Location/bed history |
| ClinicalFact | id, encounter_id, code, value, unit, status, effective_at | Structured clinical observation |
| ClinicalDocument | id, encounter_id, type, status, version, author_id | Note, summary, report |
| DocumentRevision | document_id, revision, content_hash, reason, author_id | Append-only amendment history |
| CaptureAsset | id, tenant_id, storage_ref, hash, media_type, source, retention_class | Original file/audio/image |
| ExtractionRun | asset_id, method, model_version, status, metrics | OCR/ASR/model processing record |
| CandidateFact | extraction_run_id, source_span, proposed_value, uncertainty, review_status | Unapproved extraction |
| ReviewDecision | candidate_id, reviewer_id, decision, rationale, decided_at | Human review |
| ConsentRecord | subject_id, scope, purpose, status, valid_from/to, evidence_ref | Purpose-specific consent/authorization |
| EvidenceEvent | tenant_id, actor, action, subject_ref, source_ref, timestamp, hash, correlation_id | Tamper-evident audit/provenance record |
| PathwayInstance | encounter_id, pathway_version, current_stage, status | Patient-safety pathway |
| SafetyFinding | encounter_id, hook, severity, state, owner_id, evidence_ref | Human-facing safety workflow |
| AdministrativeCase | tenant_id, case_type, subject_ref, status, deadline, owner_id | Administrative/legal request |
| WorkflowDefinition | tenant_id, version, trigger, rules, approval_policy | Configurable process |
| WorkflowTask | case/encounter ref, owner, due_at, status, escalation | Assigned work |
| CensusSnapshot | facility/unit, as_of, counts, source_watermark | Reproducible operational snapshot |
| IntegrationEndpoint | tenant_id, system, protocol, config_ref, status | External system connector |
| ExternalResourceLink | local_ref, system, external_id, profile_version | FHIR/HL7 resource mapping |
| Dataset | tenant_id, purpose, protocol_ref, manifest_hash, status | Governed research/analytics dataset |
| CohortDefinition | dataset_id, version, criteria, code_hash | Reproducible cohort |
| MetricDefinition | tenant_id, version, formula, population, refresh_policy | Governed KPI |
| ModelRegistryEntry | model_id, intended_use, version, validation_status | Controlled model lifecycle |

## 3. Relationships and invariants
- Tenant 1:N organizations, facilities, memberships, policies and tenant-owned records.
- Patient 1:N encounters; encounter belongs to exactly one tenant and references a patient in the same tenant.
- Encounter 1:N documents, facts, pathway instances, safety findings, location history and workflow tasks.
- CaptureAsset 1:N extraction runs; each candidate fact points to a source span and extraction run.
- Approved ClinicalFact/ClinicalDocument must reference author, source/provenance and applicable review/approval event.
- A correction creates a new revision and links the superseded revision; do not overwrite approved evidence silently.
- Census is derived from encounter/location events and bed status, not manually incremented counters alone. Snapshots include an as-of time and source watermark.
- Consent/authorization is purpose- and scope-specific; it is not a universal permission flag.
- Research Dataset must have an approved purpose, protocol/legal basis, release decision, transformation lineage and disclosure review.
- External identifiers are unique only within their assigning authority and tenant/integration scope.

## 4. Initial status vocabularies
Clinical information state: documented_positive, documented_negative, not_assessed, not_documented, not_applicable, uncertain, conflicting.

Capture review state: received, processing, needs_review, accepted, corrected, rejected, failed.

Document lifecycle: draft, in_review, approved, amended, entered_in_error, archived (retention rules still apply).

Encounter lifecycle: planned, registered, admitted, transferred, discharged, cancelled, closed.

Task lifecycle: open, assigned, in_progress, blocked, completed, cancelled, escalated.

Consent lifecycle: pending, granted, denied, withdrawn, expired, not_required, unknown.

These vocabularies are starting contracts and must be mapped to institution workflows rather than assumed universally applicable.

## 5. Sensitive data boundaries
Do not put full clinical narratives, identifiers, images, audio or other PHI in generic event payloads, logs, analytics dimensions or URLs. Use opaque references and fetch data only through authorization. Legal/incident records may require narrower access than ordinary clinical records. De-identification is a risk-reduction process, not a guarantee of anonymity.
