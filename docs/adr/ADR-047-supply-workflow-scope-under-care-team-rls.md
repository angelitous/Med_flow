# ADR-047 — Non-clinical supply workflow scope under care-team RLS

- **Status:** Proposed for integration validation
- **Date:** 2026-12-23
- **Context:** The restrictive patient-care-team policy correctly limits clinical workflows to active patient/service assignments. The separate non-clinical supply-requisition workflow uses `purpose_code=operations`, a null patient/encounter and its own purpose-specific permissions. A permissive supply policy cannot override a restrictive care-team policy.
- **Decision:** Preserve the restrictive clinical policy and add a separate `supply_requisition` branch, limited to the exact tenant, facility, requisition, linked workflow instance, purpose and operation-specific permission. Workflow start is bound to the transaction-local `medflow.supply_requisition_id`; later task access requires the requisition row to reference the exact workflow instance. Task, transition and handoff access inherits the parent-instance predicate.
- **Guardrails:** Clinical `encounter` access is unchanged. Supply requisitions remain non-clinical and cannot use `workflow.stage.advance`; approval remains a separate decision command with separation of duties. No patient/encounter identifiers are introduced into supply workflows.
- **Validation:** PostgreSQL integration must prove workflow creation, task claim/update, separation-of-duties rejection and independent decision, as well as the existing care-team RLS tests.
- **Migration:** `0035_supply_workflow_scope_under_care_team_rls.sql`.
