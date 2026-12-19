# Clinical document runtime — PR #27 port

**Status:** development; synthetic-only.  
**Base:** PR #27 HEAD `4b8f7d0168926342f51309b9c0e6e712f3d73a79`.  
**Migration:** `0019_clinical_documentation_runtime.sql`.

## Scope

This increment ports one canonical clinical-document lifecycle onto PR #27 without merging either historical lifecycle branch. It adds persisted draft creation, append-only revision, submission, independent review of an exact revision hash, fail-closed attestation, amendment by a new revision, and retrieval of revision/evidence/review/signature history.

It reuses the current Core authorization context, forced RLS, PostgreSQL transaction wrapper, verified task-evidence resolver, command idempotency, audit and transactional outbox.

## Migration consolidation

- Allocates migration 0019 after migrations 0001–0018.
- Repairs the malformed revision CHECK and restores the missing JSONB content column.
- Removes the orphaned duplicated SQL tail from the historical migration candidate.
- Preserves workflow handoff, SLA and institutional profile permissions when extending allowlists.
- Adds the clinical-document aggregate to outbox, inbox and consumer-position allowlists.
- Keeps document policies scoped to tenant, facility, purpose and patient access.
- Materializes `patient_id` and `encounter_id` on workflow tasks through a trigger sourced from `workflow.instances`; a composite foreign key guarantees that the projection cannot diverge from its authoritative instance.
- Uses the task-level patient/encounter projection for the additional clinical-document task SELECT policy. This avoids reciprocal task/instance RLS policy references and preserves existing handoff/SLA policy behavior.
- Preserves the original `workflow_task_evidence_scoped_select` policy from migration 0014. Clinical-document evidence reads use a separate additive policy; workflow task updates retain SELECT visibility needed by `INSERT ... RETURNING` under the original workflow permission.
- Source revalidation SELECT policies include `clinical.document.read` only within the existing tenant/facility/purpose and patient-scope predicates. The outbox write policy does not grant read permission.
- The initial document revision guard uses the parent document row created in the same transaction without `SELECT FOR UPDATE` under create-only permission; revise/amend continue to lock the existing parent row.
- The PostgreSQL integration suite checks derivation, tamper resistance and completed-task visibility under a clinical-document permission.
- Adds separate permissive read policies for completed task evidence and patient-scoped instances/tasks. It does not drop or replace PR #27 handoff/SLA task or instance policies.

Existing migrations 0001–0018 are not modified. The migration runner executes each SQL file in its own transaction; the migration owner must own the affected workflow tables. The controlled backfill temporarily applies `NO FORCE ROW LEVEL SECURITY` only for those owner-owned tables, restores `FORCE ROW LEVEL SECURITY` before commit, and disables/re-enables only the existing task-update guard around the backfill. A failed migration rolls all of this back.

## API

- `POST /core/v1/encounters/{encounter_id}/clinical-documents`
- `GET /core/v1/clinical-documents/{document_id}`
- `PATCH /core/v1/clinical-documents/{document_id}`
- `POST /core/v1/clinical-documents/{document_id}/submit`
- `POST /core/v1/clinical-documents/{document_id}/review`
- `POST /core/v1/clinical-documents/{document_id}/sign`
- `POST /core/v1/clinical-documents/{document_id}/amend`

Mutations require idempotency and optimistic version checks and use server-derived permissions plus audit/outbox.

## Safety boundary

- All document commands require `synthetic: true`.
- No PHI is enabled.
- No AI output is promoted automatically into a document.
- A client-supplied flag cannot attest a signature.
- The production server does not configure `verifyClinicalAttestation`; signing therefore fails closed with `CLINICAL_ATTESTATION_NOT_CONFIGURED`.
- The PostgreSQL integration test uses a synthetic verifier only in the synthetic test environment.

This is not an institutional e.firma, PKI, NOM-151 or legal non-repudiation service.

## Verification

This PR must pass GitHub Actions migration, PostgreSQL integration, unit, contract, security and simulation checks. No local test execution is claimed by this session.

## Out of scope

Census runtime, workforce directory, live hospital connectors, ASR/NLP, production signature provider and real PHI.
