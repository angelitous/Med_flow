# Durable Workflow & Task Runtime

**Status:** first persisted integration slice. PostgreSQL and Core API are integration-tested with synthetic records; institutional workflow definition provisioning and stage advancement are not yet implemented.

## Ownership and separation

- `workflow.pathway_definitions` is an institution-controlled registry. A pathway has tenant/facility scope, an immutable version, a JSON definition and its canonical SHA-256. The application can read approved definitions only; the institution approves/provisions definitions outside the end-user API.
- `workflow.instances` owns one instantiated workflow and pins the exact definition version/hash, patient and encounter IDs, current stage, status and aggregate version.
- `workflow.tasks` owns role-routed tasks, assignee identity, due date, evidence references, state and optimistic record version.
- `workflow.task_transitions` is append-only transition history with actor, reason, evidence references, version, correlation ID and timestamp.
- The runtime never writes directly to ADT, Capture or the clinical record. It references an encounter and publishes opaque workflow aggregate events through the transactional outbox.

## API surface

All routes require a verified institutional access token and server-resolved tenant, facility, purpose, role and permission. The tenant/facility request headers select context; they do not grant access.

| Route | Permission | Purpose |
|---|---|---|
| `POST /core/v1/encounters/{id}/workflows` | `workflow.instance.start` | Start an approved version; create the first stage task |
| `GET /core/v1/tasks` | `workflow.task.read` | List tasks owned by the current role or actor |
| `GET /core/v1/workflows/{id}` | `workflow.instance.read` | Read the instance and its tasks |
| `POST /core/v1/tasks/{id}/claim` | `workflow.task.claim` | Claim a queued task for the authenticated role |
| `PATCH /core/v1/tasks/{id}` | `workflow.task.update` | Start, wait, block, request review, complete or cancel |
| `POST /core/v1/tasks/{id}/escalations` | `workflow.task.escalate` | Escalate a task owned by the actor |

Every state-changing command requires `Idempotency-Key`, `expected_version` and a correlation ID. Replays with the same command digest return the original response; reusing a key for a different payload is rejected. Task state changes and history, audit, instance aggregate version and outbox event commit in one transaction.

## Task lifecycle and safety boundaries

States: `queued`, `assigned`, `in_progress`, `waiting_external`, `blocked`, `needs_human_review`, `completed`, `escalated`, `cancelled`. SQL triggers enforce legal transitions, actor ownership and immutable task-definition fields. The claimant must have the role specified by the approved stage. Only the current assignee may update or escalate the task.

A stage marked `requires_evidence` cannot be completed with an empty evidence-reference list. These references are bounded URN/HTTPS pointers; the first slice does not fetch or validate the referenced evidence against Capture/Clinical Record. They are traceability pointers, not proof of clinical validity, review, signature or attestation.

**Task completion is not stage completion.** This release creates one initial stage task and records its state. It does not automatically advance workflow stages, close an encounter, discharge a patient, sign documentation, resolve a Safety Hook or execute a clinical/administrative decision. An explicit, separately implemented stage-advance use case must load server-authoritative facts and run the version-pinned pathway + institutional Safety Hook policy before transition.

## Infrastructure and current limits

- Migration: `0012_durable_workflow_task_runtime.sql`.
- RLS is forced on every workflow table; task queries are tenant/facility scoped and filtered by role/assignee.
- Workflow aggregate is supported by the event envelope, outbox aggregate constraint, outbox append policy and inbox consumer.
- No scheduler, SLA timer, durable worker lease, fencing, retry/backoff, dead-letter queue, handoff acknowledgement, pathway editor, clinical evidence resolver or notification adapter exists yet.
- Definitions are only loaded when status is institution-approved and their hash matches the stored JSON. This branch does not include a production definition-management UI or admin endpoint.
- Integration tests use synthetic patients, encounters, approved fixture definitions and evidence URNs only. No PHI or external HIS/EHR connector is enabled.
