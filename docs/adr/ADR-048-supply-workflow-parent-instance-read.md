# ADR-048 — Supply workflow parent-instance read scope

- **Status:** Proposed for integration validation
- **Date:** 2026-12-23
- **Context:** The non-clinical requisition workflow reuses the durable workflow/task runtime. Task claiming and task queues join `workflow.tasks` to `workflow.instances`. The care-team restrictive policy correctly admits the exact linked `supply_requisition` subject for workflow task permissions, but the permissive SELECT policy on `workflow.instances` did not include those workflow permissions. PostgreSQL therefore hid the parent instance and the join returned no task.
- **Decision:** Extend only the permissive SELECT policy for a supply-requisition workflow instance. Read access for task operations requires an existing requisition in the same tenant, facility and operations purpose whose `workflow_instance_id` equals the parent instance. Decision access remains bound to the transaction-local requisition ID. No UPDATE/DELETE permission is added.
- **Guardrails:** Clinical `encounter` rows remain under active care-team/service scope. A task permission cannot enumerate unrelated requisitions; the RLS predicate checks the exact linked parent. Requisition approval still uses the separate decision command and separation-of-duties rules.
- **Validation:** PostgreSQL integration must list the initial supply task through the workflow API, claim it, complete the human review task and verify independent decision behavior.
- **Migration:** `0036_supply_workflow_parent_instance_read.sql`.
