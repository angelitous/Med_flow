# Durable Workflow & Task Runtime

**Status:** durable task runtime, persisted Safety Hook stage gates, typed evidence provenance and recipient-accepted task handoffs are implemented as synthetic-only vertical slices. PostgreSQL migrations 0012–0015 and Core API are integration-tested; institutional policy provisioning, clinical-record evidence and domain fact adapters, and operational orchestration remain unimplemented.

## Ownership and separation

- `workflow.pathway_definitions` is an institution-controlled registry. A pathway has tenant/facility scope, an immutable version, a JSON definition and its canonical SHA-256. The application can read approved definitions only; the institution approves/provisions definitions outside the end-user API.
- `workflow.safety_policy_versions` stores institution-approved Safety Hook policies by tenant/facility/purpose, version and canonical hash. The runtime can read approved versions only.
- `workflow.instances` owns one instantiated workflow and pins the exact pathway and Safety Hook policy versions/hashes, patient and encounter IDs, current stage, status and aggregate version.
- `workflow.tasks` owns role-routed tasks, assignee identity, due date, evidence references, state and optimistic record version.
- `workflow.task_transitions` is append-only task history with actor, reason, evidence references, version, correlation ID and timestamp.
- `workflow.safety_evaluations` stores every stage-gate evaluation, including policy hash, facts digest, findings, decision and evaluator.
- `workflow.stage_transitions` records successful approved-graph transitions and the corresponding persisted safety evaluation.
- The runtime never writes directly to ADT, Capture or the clinical record. It references an encounter and publishes opaque workflow aggregate events through the transactional outbox.

## API surface

All routes require a verified institutional access token and server-resolved tenant, facility, purpose, role and permission. The tenant/facility request headers select context; they do not grant access.

| Route | Permission | Purpose |
|---|---|---|
| `POST /core/v1/encounters/{id}/workflows` | `workflow.instance.start` | Start an approved version; create the first stage task |
| `GET /core/v1/tasks` | `workflow.task.read` | List tasks owned by the current role or actor |
| `GET /core/v1/workflows/{id}` | `workflow.instance.read` | Read the instance, tasks, safety evaluations and stage history |
| `POST /core/v1/workflows/{id}/advance` | `workflow.stage.advance` | Evaluate pinned Safety Hook policy and advance only across an explicit approved edge |
| `POST /core/v1/tasks/{id}/claim` | `workflow.task.claim` | Claim a queued task for the authenticated role |
| `PATCH /core/v1/tasks/{id}` | `workflow.task.update` | Start, wait, block, request review, complete or cancel |
| `POST /core/v1/tasks/{id}/escalations` | `workflow.task.escalate` | Escalate a task owned by the actor |
| `POST /core/v1/tasks/{id}/handoffs` | `workflow.handoff.create` | Request routing to a distinct role; ownership remains with the source while waiting |
| `GET /core/v1/handoffs` | `workflow.handoff.read` | List source-owned/requested handoffs or pending handoffs for the authenticated target role |
| `POST /core/v1/handoffs/{id}/respond` | `workflow.handoff.respond` | Target-role actor accepts or declines; accept transfers task ownership, decline returns it to source |
| `POST /core/v1/handoffs/{id}/cancel` | `workflow.handoff.cancel` | Original owner cancels a pending request and resumes the task |

Every state-changing command requires `Idempotency-Key`, `expected_version` and a correlation ID. Replays with the same command digest return the original response; reusing a key for a different payload is rejected. Task state changes and history, audit, instance aggregate version and outbox event commit in one transaction.

## Task lifecycle and safety boundaries

States: `queued`, `assigned`, `in_progress`, `waiting_external`, `blocked`, `needs_human_review`, `completed`, `escalated`, `cancelled`. SQL triggers enforce legal transitions, actor ownership and immutable task-definition fields. The claimant must have the role specified by the approved stage. Only the current assignee may update or escalate the task.

### Explicit task handoff — migration 0015

A handoff is a role-targeted custody request, not an automatic reassignment. The source owner creates a pending request while the task is `in_progress`; the task becomes `waiting_external` and remains assigned to the source actor/role. A target role can see only pending items in its own facility/purpose scope. A different actor authenticated in that target role must explicitly accept or decline. Acceptance changes the task to `assigned` and transfers owner actor/role in the same transaction; decline returns it to `in_progress` without changing the source owner. The source owner may also cancel a pending request and resume the task. Self-acceptance is forbidden. A task can have only one pending handoff, and ordinary update, completion and escalation commands are blocked while pending. Each request/decision has expected-version concurrency, idempotency, append-only actor/role/reason history, audit and outbox event. SQL triggers bind custody changes to the exact handoff ID and task record version.

The routing target is currently a role, not an individual clinician. The feature does not assert that the receiving person has read or clinically acknowledged an SBAR/clinical handoff payload: it only records explicit task custody acceptance. There is no timeout, escalation timer, auto-expiry or automatic reassignment when a recipient does not respond; SLA scheduling and clinically governed handoff content/acknowledgement remain future work.

A stage task marked `requires_evidence` cannot be completed with an empty evidence-reference list. The Core accepts only canonical typed references to (1) clean, scanned and human-approved Capture media, (2) human-accepted Capture intake fields, or (3) an identity identifier decision accepted by a distinct reviewer. It resolves each reference from the owning domain, verifies patient/encounter scope, current state, content/source digest, version and reviewer attestation, and persists an immutable provenance link. Generic URNs and arbitrary HTTPS URLs are rejected. Completion and stage advancement re-resolve all attached evidence; a deleted, quarantined, infected, rejected, changed or out-of-scope source fails closed. This verifies source-state/provenance only; it does not prove clinical correctness, legal sufficiency, signature or attestation.

**Task completion is not stage completion.** The stage-advance command requires all tasks in the current stage to be completed and all task evidence to still resolve to the exact persisted source snapshots. It validates the requested edge against the pinned pathway graph, loads the pinned Safety Hook policy and evaluates server-resolved facts before transition. A block or confirm/escalate finding is persisted and prevents advancement; an allowed result advances the workflow and creates the next role-owned task in the same transaction. A stage explicitly marked `terminal: true` may end the workflow instance, but never the patient encounter.

The current fact resolver reads `identity_state` from the persisted patient record. Allergy, diagnostic, deterioration, medication, consent, handoff, discharge, follow-up and supervision domains are still disconnected and are represented as **unknown**. The institution-approved policy decides whether each unknown is a warning, human confirmation, escalation or block. The client cannot submit or override Safety Hook facts. A successful task completion or workflow stage transition is not a clinical attestation, diagnosis, prescription, discharge decision or evidence of clinical validity.

## Infrastructure and current limits

- Migrations: `0012_durable_workflow_task_runtime.sql` (definitions, instances and tasks), `0013_persisted_safety_policy_stage_advancement.sql` (approved Safety Hook policy versions, persisted evaluations and stage transition ledger), `0014_verified_workflow_task_evidence.sql` (immutable evidence links and scoped source-resolution reads), and `0015_explicit_workflow_task_handoffs.sql` (role-scoped pending handoffs, recipient decisions and SQL custody guards).
- RLS is forced on every workflow table; task queries are tenant/facility scoped and filtered by role/assignee.
- Workflow aggregate is supported by the event envelope, outbox aggregate constraint, outbox append policy and inbox consumer.
- No scheduler, SLA timer, durable worker lease, fencing, retry/backoff, dead-letter queue, individual-recipient routing, clinically governed SBAR payload/acknowledgement, pathway/policy editor, clinical-record evidence resolver, domain-specific Safety Hook fact adapters or notification adapter exists yet. Current handoffs capture task custody acceptance only; current verified-source adapters cover Capture media, Capture intake fields and identity decisions.
- Definitions and Safety Hook policies are only loaded when institution-approved and their stored hashes match the JSON. This branch does not include a production definition/policy management UI or admin endpoint.
- Integration tests use synthetic patients, encounters, approved fixture definitions and evidence URNs only. No PHI or external HIS/EHR connector is enabled.


## Verified task evidence — migration 0014

Canonical references are emitted by source domains only after the corresponding review state is reached:

- `urn:medflow:evidence:capture-media:{media_id}:{sha256}` — only for media in `available`, with clean scan, approved review and matching immutable content SHA.
- `urn:medflow:evidence:capture-field:{import_id}:{field_key}` — only for a candidate field in the same patient/encounter after human acceptance.
- `urn:medflow:evidence:identity-decision:{case_id}:{decision_id}` — only for an accepted identifier decision made by a reviewer distinct from its proposer.

Task transitions resolve each URI against its owning source, verify patient/encounter scope, state, content digest, reviewer and timestamp, then persist an immutable row in `workflow.task_evidence`. Task completion and stage advancement re-resolve all references; deleted, quarantined, infected, rejected, changed or out-of-scope sources fail closed. Generic URNs and arbitrary HTTPS URLs are rejected. Evidence rows store only opaque source IDs, digest/version/state and reviewer/attachment provenance; they do not copy media bytes, candidate field values, clinical document content or external identifier values.

The current adapters remain synthetic-only and cover Capture media, accepted Capture intake fields and separately adjudicated identity decisions. An accepted identifier decision is evidence of that decision only; it is not proof of global patient identity.


## Task handoff API contract — migration 0015

- `POST /core/v1/tasks/{task_id}/handoffs` — source owner submits `target_role_code`, `expected_version` and a bounded reason code. The target role must have an active institution grant for `workflow.handoff.respond`. Same-role routing is rejected.
- `GET /core/v1/handoffs` — RLS limits results to the source actor/requester or pending handoffs addressed to the authenticated target role.
- `POST /core/v1/handoffs/{handoff_id}/respond` — the target-role actor submits `accept` or `decline` with the handoff version and reason.
- `POST /core/v1/handoffs/{handoff_id}/cancel` — the original owner cancels a still-pending request and resumes the task.

A stale task version, changed owner, changed target role, already answered/cancelled request or mismatched handoff ID fails closed. The task record version is pinned in the handoff row and checked by the SQL trigger before a custody update. Request and response histories are append-only; status changes, task owner/state, workflow aggregate version, access audit, command idempotency and outbox event are committed together.

## Durable task deadline processing — migration 0016

A task with an approved stage `due_at` gets a unique `deadline_exceeded` SLA event in the same transaction that creates the task. The operational worker is exposed as an internal library contract in `src/workflow/workflow-sla-worker.js`:

- `claimDueWorkflowTaskDeadlineEvents(pool, serviceContext, {limit, leaseSeconds})` claims due events with PostgreSQL `SKIP LOCKED`, a bounded lease (30–900 seconds), incrementing lease generation/fencing token and actor attribution.
- `completeWorkflowTaskDeadlineEvent(..., {eventId, leaseToken})` verifies the current unexpired lease and writes an opaque deadline-exceeded event to the transactional outbox.
- `retryWorkflowTaskDeadlineEvent(..., {eventId, leaseToken, errorCode})` clears the lease and schedules exponential retry (30 seconds to 15 minutes) or moves the exhausted event to `dead` and publishes a dead-letter outbox signal.
- `runWorkflowTaskDeadlineBatch(pool, serviceContext, options)` claims and processes one bounded batch; it records lease-loss separately from retriable worker failures.

Lease tokens plus monotonically increasing generations fence stale workers. An expired lease can be reclaimed; the former worker cannot complete it after reclaim. A task terminal transition (complete/cancel/escalate) cancels any pending or leased SLA event in the same transaction and removes its lease. One deadline event exists per task. The worker never changes task status, owner, encounter, clinical record, orders or discharge state. Its only successful side effect is an operational outbox event.

The processing principal requires the institution-granted `workflow.sla.process` permission and must be a dedicated service identity. The application does not expose a public HTTP endpoint for scheduler operations. This branch does not configure an institution scheduler/cron, external notification transport, response SLA policy, or operator dead-letter dashboard; these require deployment-specific service identity and operational acceptance. No PHI is used in worker fixtures.
