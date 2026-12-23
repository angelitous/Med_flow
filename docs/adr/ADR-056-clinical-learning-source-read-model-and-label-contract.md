# ADR-056 — Clinical learning source read model and target-specific label contract

- **Status:** Proposed; live source integration blocked pending governance and security validation
- **Date:** 2026-12-23
- **Depends on:** ADR-052, ADR-055, migration `0046_clinical_learning_persistence.sql`

## Context

The offline adaptive-learning runtime consumes institution-owned repository ports. Its contract requires finalized predictions, physician feedback, current data-use authorization, privacy assessment, independently adjudicated reference labels, source-manifest provenance and a patient HMAC partition key.

The existing clinical persistence subsystem is intentionally command-side and append-only. It stores treatment-purpose assessment snapshots, hypotheses, physician feedback and outcomes; separate quality/research authorization chains, diagnostic adjudications and learning-eligibility decisions are persisted under patient-access-scope RLS. These records do not have the same schema as the offline adapter's synthetic contract fixtures.

## Decision

Do not connect the offline adapter directly to clinical tables or weaken existing RLS. A live adapter must be implemented as a read-only institutional query boundary after the following contracts are approved.

### Required access contract

1. Use `withAuthorizedTransaction` and the existing tenant, facility, actor, purpose and permission context. No service-role or owner bypass.
2. Secondary-use access must require an active quality/research patient-access scope and the latest non-revoked authorization-chain version for the exact patient, encounter, source outcome and `use_type`.
3. Migration 0046 currently provides secondary-use SELECT policies for outcomes, authorizations, diagnostic adjudications and eligibility decisions. Assessment snapshots, hypotheses and physician-feedback events remain treatment/care-team scoped. Any secondary-use read of those records requires explicit, reviewed RLS policy changes and adversarial tests.
4. Revocation, newer authorization versions, expired patient-access scopes, wrong purpose, wrong tenant/facility and missing adjudication must make the source unavailable to the learner.

### Required target and label contract

1. Every dataset must bind to a predeclared `targetDefinitionRef` and `labelSchemaVersion`.
2. The target definition must specify the index time, eligible population, inclusion/exclusion criteria, prediction horizon, outcome window, censoring/competing events, reference standard and adjudication rules.
3. Persisted adjudication (`diagnosis_ref`, `verdict`, `reference_standard`, evidence references) must not be converted into a generic binary label. A numeric reference label may be emitted only by a target-specific, versioned mapping approved for that task.
4. Physician feedback is a learning signal, not diagnostic ground truth. A feedback event cannot substitute for an independent reference adjudication.
5. The source adapter must emit opaque namespaced references, source-manifest provenance and an HMAC patient partition key; raw patient UUIDs and source payloads must remain inside the institutional boundary.

### Required validation

- RLS integration tests for each source table and permission/purpose combination.
- Revocation and authorization-chain version tests.
- Patient-access-scope expiry and cross-tenant/facility negative tests.
- Proof that treatment care-team access does not grant research access and research access does not grant treatment access.
- Target-specific label mapping tests for positive, negative, indeterminate, provisional and unadjudicated cases.
- Dataset-manifest signature, source-manifest integrity and patient-level split tests.

## Consequences

The offline runtime can continue using synthetic data and institution-owned port fixtures. It remains `modelDevelopmentEligible` only at the dataset-development boundary, with `clinicalUseEligible=false` and `releaseAllowed=false`. No live patient-data ingestion, autonomous retraining, clinical inference, model promotion or EHR write-back is enabled by this ADR.
