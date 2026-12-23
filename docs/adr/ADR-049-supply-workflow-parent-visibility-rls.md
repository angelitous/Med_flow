# ADR-049 — RLS-safe parent visibility for supply workflows

- **Status:** Proposed for integration validation
- **Date:** 2026-12-23
- **Context:** The parent-instance SELECT policy used a direct `EXISTS` query against `operations.supply_requisitions`. PostgreSQL evaluates that subquery under the application role, so the requisition table's own row-level security could hide a correctly linked row from `workflow.task.read`. The restrictive parent predicate was true, but the permissive SELECT predicate was false.
- **Decision:** Reuse `workflow.actor_can_access_instance`, a transaction-bound `SECURITY DEFINER` boolean predicate with a locked search path and row-security handling. It validates the exact tenant, facility, purpose, workflow permission and linked requisition/workflow identity without returning requisition data.
- **Guardrails:** No permission is broadened; only the exact linked supply workflow instance is visible. Encounter workflows remain subject to the active patient-care-team policy. The separate human decision command and separation-of-duties checks remain unchanged.
- **Validation:** PostgreSQL diagnostics must show both restrictive parent scope and linked parent visibility true, with exactly one visible parent/task for the authorized actor.
- **Migration:** `0037_supply_workflow_parent_visibility_rls.sql`.
