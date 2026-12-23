# ADR-050 — Restrictive RLS for non-clinical supply workflows

- **Status:** Proposed for integration validation
- **Date:** 2026-12-23
- **Context:** The care-team restrictive policy correctly protects encounter workflows, but its supply-requisition exception used a direct subquery against `operations.supply_requisitions`. Under `medflow_app`, that subquery is evaluated with the requisition table's RLS and can hide the linked requisition even when the secured workflow predicate confirms the exact parent.
- **Decision:** Keep encounter workflows bound to active patient/service care-team access. For linked non-clinical requisitions, use `workflow.actor_can_access_instance`, a transaction-bound `SECURITY DEFINER` boolean predicate with a locked search path and row-security handling. Preserve a separate initial-start branch that accepts only the exact pending, unlinked requisition named in the transaction-local GUC.
- **Guardrails:** The exception requires `subject_type='supply_requisition'`, `purpose_code='operations'`, null patient/encounter, exact tenant/facility/instance and a workflow permission allowed by the helper. Clinical encounter scope is unchanged. Human decision, evidence and separation-of-duties checks remain unchanged.
- **Validation:** PostgreSQL integration must show the restrictive helper predicate and permissive task predicate are true, and that `medflow_app` sees exactly the linked parent instance and queued task. Existing clinical care-team RLS tests must remain green.
- **Migration:** `0038_supply_workflow_restrictive_policy_rls.sql`.
