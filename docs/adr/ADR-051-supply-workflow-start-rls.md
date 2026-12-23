# ADR-051 — Separate start-time and linked-instance RLS for supply workflows

- **Status:** Proposed for integration validation
- **Date:** 2026-12-23
- **Context:** A restrictive RLS `WITH CHECK` cannot validate a newly inserted workflow instance by selecting that same instance before the INSERT is visible to subsequent SQL. Reusing the linked-instance access helper therefore caused the supply-workflow INSERT to fail even though the task access predicate was correct.
- **Decision:** Use a dedicated `SECURITY DEFINER` boolean helper for workflow start. It validates only the exact transaction-bound requisition ID, tenant, facility, operations purpose, pending approval status and absence of an existing workflow link. After insertion/linking, use the existing `workflow.actor_can_access_instance` predicate for subsequent SELECT/UPDATE access.
- **Guardrails:** Clinical encounter workflows remain limited by active care-team/service membership. The start helper grants no table read/write privileges and returns only a boolean. The task/decision pathway, role ownership and separation-of-duties checks are unchanged.
- **Validation:** PostgreSQL integration must create the workflow, link the requisition, enumerate the one task, claim and complete it, then validate independent decision behavior and existing care-team tests.
- **Migration:** `0039_supply_workflow_start_rls.sql`.
