# Durable Workflow Task Deadline Runtime

**Status:** migration 0016 and the internal SLA worker are implemented in a synthetic-only development branch. No institutional scheduler, service principal, alert subscriber or production response-time policy is configured.

## Deadline contract

A reusable institution-approved pathway definition must not contain an absolute calendar timestamp for a task deadline. Each stage may define:

- `due_in_seconds`: integer from 0 to 31,536,000 (one year), measured from creation of that task.
- `null` or omission: no automated deadline event for that task.

Static `due_at` values inside a pathway definition are rejected. The runtime calculates the persisted task `due_at` using PostgreSQL `transaction_timestamp() + due_in_seconds` in the same transaction that creates the task. This applies both to the initial stage and to every subsequent stage. A reusable pathway therefore defines a duration, while each encounter receives its own concrete deadline. Database transaction time is authoritative; the application host clock is not used to calculate a task deadline.

A value of zero makes the task deadline due at creation/commit time. Positive values are bounded durations. The approved pathway schema is `contracts/v1/workflow-pathway-definition.schema.json`; it rejects unrecognized properties, including static `due_at`.

Tasks with a persisted `due_at` receive one unique `deadline_exceeded` event transactionally with task creation. Event state is one of `pending`, `leased`, `processed`, `cancelled` or `dead`.

## Worker lease and retry contract

The worker claims due events using `FOR UPDATE SKIP LOCKED`, with a bounded 30–900 second lease, monotonically increasing lease generation and unique lease token. PostgreSQL `clock_timestamp()` is authoritative for due-event eligibility, lease issuance, expiry checks and retry backoff; the worker process clock is not used. Completion, retry and dead-letter transitions require the current unexpired lease token and actor. Expired leases may be reclaimed with a new generation; stale workers cannot confirm or retry the event.

Retry uses bounded exponential backoff (30 seconds to 15 minutes) and a maximum of eight attempts. Exhaustion leads to `dead` and an operational dead-letter outbox event. Task completion, cancellation or escalation cancels pending/leased deadline events within the task command transaction.

The worker serializes deadline publication against terminal task changes using the workflow instance row as the aggregate lock. It cannot modify task owner, task status, pathway stage or patient state.

## Internal API

`src/workflow/workflow-sla-worker.js` exposes internal functions:

- `claimDueWorkflowTaskDeadlineEvents`
- `completeWorkflowTaskDeadlineEvent`
- `retryWorkflowTaskDeadlineEvent`
- `runWorkflowTaskDeadlineBatch`

Only a dedicated institutional service principal with `workflow.sla.process` can call the worker API. No public HTTP endpoint is added. The worker must run under a service identity authenticated through the institution's configured identity provider.

## Safety boundary

The successful outcome is an opaque operational CloudEvent in the transactional outbox. The worker does not update task state or owner, does not reassign work, and does not trigger diagnosis, medication, signature, discharge, patient transfer or other clinical action. An external notification subscriber may be implemented separately under institutional governance; it is not part of this slice.

An SLA deadline is an operational timer, not a clinical acuity score or a clinical response-time recommendation. No default hospital response-time thresholds are asserted by this code.

## Operations not included

- No Cron/scheduler, timer service, external notification channel or schedule is provisioned.
- No dead-letter operator dashboard or replay authorization UI exists.
- No hospital-specific escalation policy or response-time SLO is configured.
- Lease reclamation and final-attempt dead-letter paths still require expanded integration tests.
- No PHI is used. Institution must approve service identity, scheduling, alerting, retention and operator runbooks before production use.

## Verification

The PostgreSQL integration suite exercises schedule-on-create, relative deadline computation from DB transaction time for initial and subsequent-stage tasks, rejection of static absolute deadline definitions, lease claim, duplicate claim exclusion, fencing-token rejection, outbox publication, retry/backoff and cancellation after task terminal completion.
