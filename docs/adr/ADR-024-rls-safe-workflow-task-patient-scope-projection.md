# ADR-024 — RLS-safe patient scope projection for workflow task evidence

- **Status:** Proposed implementation decision; pending PostgreSQL CI and code review.
- **Date:** 2026-12-18
- **Scope:** clinical-document evidence reads over completed workflow tasks.
- **Related:** ADR-021, ADR-023, migrations 0012, 0014, 0015, 0016 and 0019.

## Context

The workflow Core deliberately maintains distinct RLS policies for `workflow.instances` and `workflow.tasks`. The PR #27 instance policy uses task references to evaluate handoff and SLA visibility. A new task policy that queries workflow instances to recover patient scope would create a reciprocal policy dependency.

Clinical-document evidence resolution needs to read only completed tasks associated with the same patient context and institution scope. It must not broaden normal task inbox access, remove handoff/SLA behavior, or bypass RLS.

## Decision

1. Keep `workflow.instances` authoritative for patient and encounter identity.
2. Add `patient_id` and `encounter_id` to `workflow.tasks` as a materialized security projection.
3. Backfill those fields from the linked workflow instance during migration.
4. Derive the two fields on task INSERT and on any update that attempts to alter the scope or instance reference, using a normal invoker-context BEFORE trigger.
5. Add a composite unique key to the authoritative workflow instance and a composite FK from the task scope tuple:
   `(tenant_id, facility_id, purpose_code, workflow_instance_id, patient_id, encounter_id)`.
6. Use the projected task patient key in the additional clinical-document completed-task SELECT policy. Do not query `workflow.instances` from that policy.
7. Keep the existing PR #27 task/instance handoff and SLA policies unchanged.
8. Keep the separate clinical-document instance SELECT policy scoped through `patient_access_scopes`.
9. Limit clinical-document task visibility to status `completed`, matching tenant, facility and purpose, and a non-expired patient access scope.
10. Preserve the task evidence policy's source/evidence checks and require the linked workflow task to be completed.
11. Test the invariant through the actual PostgreSQL runtime role, including attempted scope tampering and clinical-document task visibility.

## Rationale and evidence

PostgreSQL documentation establishes that:

- RLS policy expressions execute with the privileges of the querying user and referenced tables/functions must be accessible under that role.
- Multiple permissive policies are combined with OR, whereas restrictive policies combine with AND.
- BEFORE-row triggers run before WITH CHECK validation, so a trigger can derive the authoritative scope values before row acceptance.

Primary technical references:

- PostgreSQL Row Security Policies: https://www.postgresql.org/docs/current/ddl-rowsecurity.html
- PostgreSQL CREATE POLICY: https://www.postgresql.org/docs/current/sql-createpolicy.html

This is a database security design decision supported by the database's normative product documentation, not a clinical evidence claim.

## Consequences

### Positive

- Avoids reciprocal task/instance policy references.
- Preserves the existing handoff/SLA access model.
- Makes patient and encounter scope available directly on a task row for narrowly scoped policies and indexes.
- Composite referential integrity prevents drift from the authoritative workflow instance.
- BEFORE-trigger derivation overwrites attempted direct changes to the projection.

### Costs and risks

- Adds two denormalized columns and a composite unique/FK constraint.
- Requires a backfill during migration.
- Trigger execution performs an RLS-governed lookup of the authoritative workflow instance.
- The migration owner must own the affected tables; the per-file migration transaction makes the temporary `NO FORCE`/trigger-disable/backfill/restore sequence atomic. No runtime `BYPASSRLS` grant is introduced.
- Changes to the workflow-instance patient/encounter relationship are restricted while tasks reference it.
- Migration and query plans must be measured on realistic task volumes.
- A PostgreSQL integration test must confirm trigger visibility under every task-creation permission used by MEDFLOW.

## Rejected alternatives

- **Task policy directly queries workflow.instances:** rejected because the existing instance policy already references workflow.tasks, creating reciprocal policy dependencies.
- **Drop or simplify existing workflow policies:** rejected because it would regress handoff and SLA access control.
- **Switch session permission inside the same request:** rejected because authorization context is resolved for one explicit permission and should not be changed implicitly by a repository method.
- **SECURITY DEFINER policy helper:** rejected for this increment because it introduces an RLS bypass/ownership boundary that is unnecessary for this data model.
- **Client-supplied patient/encounter fields:** rejected because the scope must be derived from the authoritative instance.

## Acceptance criteria

- Migrations 0001–0019 execute from an empty PostgreSQL database.
- Existing handoff/SLA workflows remain green.
- Task creation through workflow start and stage advancement derives the correct scope.
- Direct attempted updates to task patient/encounter scope are overwritten by the trigger and remain consistent with the composite FK.
- A clinical-document reader can see only completed tasks within the active patient scope.
- No RLS recursion, permission failure or cross-patient visibility occurs.
- Full CI passes; until then this ADR remains proposed.


## Follow-up implementation constraints

The clinical-document port must preserve the pre-existing `workflow_task_evidence_scoped_select` policy from migration 0014. A separate `clinical_document_task_evidence_scoped_select` policy is additive and limited to completed tasks in the actor's patient scope. This matters because PostgreSQL applies SELECT policies to rows returned by `INSERT ... RETURNING`; replacing the workflow SELECT policy can cause task-evidence insertion under `workflow.task.update` to fail its RLS visibility check.

The initial revision row is inserted in the same transaction as its new parent document. The revision trigger therefore performs a normal SELECT under `clinical.document.create`; subsequent revise/amend paths retain `SELECT ... FOR UPDATE` and rely on the update permission policy for serialization. This avoids granting create-only contexts document UPDATE access.

Source-record policies for intake imports/candidates, capture media objects and identity match cases/decisions include `clinical.document.read` within their existing tenant/facility/purpose/patient-scope conditions. The outbox remains write-only and does not include read.
