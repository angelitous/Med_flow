# Durable Workflow Task Deadline Runtime

**Status:** migration 0016 and internal SLA worker implementation are in a synthetic-only development branch. PostgreSQL integration tests are being added; no institutional scheduler is configured.

## Contract

Tasks with a persisted `due_at` receive a unique `deadline_exceeded` event transactionally with task creation (initial workflow or subsequent stage). Event state is one of `pending`, `leased`, `processed`, `cancelled` or `dead`.

The worker claims due events using `FOR UPDATE SKIP LOCKED`, with a bounded 30–900 second lease, monotonically increasing lease generation and unique lease token. Completion, retry and dead-letter transitions require the current unexpired lease token and actor. Expired leases may be reclaimed with a new generation; stale workers cannot confirm or retry the event.

Retry uses bounded exponential backoff (30 seconds to 15 minutes) and a maximum of eight attempts. Exhaustion leads to `dead` and an operational dead-letter outbox event. Task completion, cancellation or escalation cancels pending/leased deadline events within the task command transaction.

## Internal API

`src/workflow/workflow-sla-worker.js` exposes internal functions:

- `claimDueWorkflowTaskDeadlineEvents`
- `completeWorkflowTaskDeadlineEvent`
- `retryWorkflowTaskDeadlineEvent`
- `runWorkflowTaskDeadlineBatch`

Only a dedicated institutional service principal with `workflow.sla.process` can call the worker API. No public HTTP endpoint is added. The worker must run under a service identity authenticated through the institution's configured identity provider.

## Safety boundary

The successful outcome is an opaque operational CloudEvent in the transactional outbox. The worker does not update task state or owner, does not reassign work, and does not trigger diagnosis, medication, signature, discharge, patient transfer or other clinical action. An external notification subscriber may be implemented separately under institutional governance; it is not part of this slice.

## Operations not included

- No Cron/scheduler, timer service, external notification channel or schedule is provisioned.
- No dead-letter operator dashboard or replay authorization UI exists.
- No hospital-specific escalation policy or response-time SLO is configured.
- No PHI is used. Institution must approve service identity, scheduling, alerting, retention and operator runbooks before production use.

## Verification

The PostgreSQL integration suite exercises schedule-on-create, lease claim, duplicate claim exclusion, fencing-token rejection, outbox publication, retry/backoff and cancellation after task terminal completion.
