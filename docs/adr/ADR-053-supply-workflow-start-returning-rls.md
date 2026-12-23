# ADR-053 — RLS visibility during supply workflow start

- **Status:** Proposed for integration validation
- **Date:** 2026-12-23
- **Context:** The start-time predicate correctly authorizes an exact pending, unlinked supply requisition, but PostgreSQL also applies the restrictive policy's `USING` predicate to the row returned by `INSERT ... RETURNING`. The linked-instance helper requires the requisition row to point to the new instance, but that link is intentionally written only after the instance and initial task are inserted.
- **Decision:** In the restrictive workflow-instance `USING` predicate, allow `workflow.instance.start` to see only the exact pending, unlinked requisition identified by `medflow.supply_requisition_id`, using `workflow.can_start_supply_requisition`. For all non-start permissions, retain `workflow.actor_can_access_instance`, which requires the requisition to reference the exact workflow instance.
- **Guardrails:** The start helper validates tenant, facility, operations purpose, permission, exact requisition ID, pending approval status and `workflow_instance_id IS NULL`. This does not allow unrelated supply requisitions or clinical encounters. Once the workflow is linked, ordinary reads/tasks use the linked-instance predicate.
- **Validation:** PostgreSQL integration must show the helper returns true before insertion, workflow creation/RETURNING succeeds, the requisition is then linked, task listing/claim/completion works, and a second/unrelated requisition remains invisible.
- **Migration:** `0047_supply_workflow_start_returning_rls.sql`.
