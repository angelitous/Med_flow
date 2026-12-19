# MEDFLOW — Hospital Automation Runtime and Worker Architecture

**Status:** proposed architecture; no new worker implementation is included in this document.  
**Version:** 0.1.0 · **Baseline:** existing modular Core on PR #27.

## 1. Design objective

Automate repetitive, deterministic and auditable work across all hospital services without creating autonomous agents with unrestricted patient, clinical, financial or administrative authority.

The runtime shall turn each approved WorkflowDefinition into bounded tasks executed by:
- synchronous domain commands for short validation and commit steps;
- durable workflow/task execution for accountable business state;
- bounded workers for delayed, scheduled, integration, projection and media/model tasks;
- human work queues for ambiguity, professional decisions, approvals and exceptions.

A worker is a controlled execution identity and process boundary, not a hospital department, clinician, independent decision-maker or direct database administrator.

## 2. Reuse-first infrastructure

Reuse and extend after code reconciliation:
- `src/workflow/workflow-repository.js` and `workflow-sla-worker.js` for durable tasks, assignment, handoff and deadlines;
- `src/integration/domain-events.js`, `outbox-relay.js`, `inbox-consumer.js` and migration 0004 for durable at-least-once event delivery;
- `src/automation/policy-engine.js` for deterministic authority guardrails;
- `src/clinical-pathways/*` for approved pathway/safety policy evaluation;
- `src/infrastructure/identity/*` and PostgreSQL transaction boundary for server-derived service actor context;
- `src/commissioning/*`, `deployment/*` and recovery runbooks for on-prem operations.

Do not introduce a second queue engine, a new scheduler per department, a broker solely to satisfy a fashionable architecture, or direct SQL write access across bounded contexts.

## 3. Worker execution envelope

A durable job contains only:
- `job_id`, `job_type`, `schema_version`;
- opaque `tenant_id`, `facility_id`, `aggregate_type`, `aggregate_id`, `aggregate_version`;
- opaque source/evidence references;
- initiating actor/service identity reference;
- `purpose_code`, `correlation_id`, `causation_id`;
- `idempotency_key`, attempt number and not-before/deadline values;
- policy version and workflow-definition hash.

Never put raw clinical narrative, audio/image/PDF bytes, national identifiers, access tokens, passwords, private keys or unnecessary PHI in queue payloads, logs, tracing attributes or dead-letter records.

The worker must re-resolve authorization scope and source references server-side at execution time. Enqueue-time authorization is not sufficient for delayed work.

## 4. Mandatory execution algorithm

1. Receive a durable job reference; validate schema/version/size.
2. Acquire a bounded lease with unique worker identity and lease generation.
3. Load the approved policy and exact workflow-definition version.
4. Resolve actor, tenant, facility, purpose, aggregate version, source authority and record freshness.
5. Evaluate job-specific action class, preconditions and human gates.
6. Claim idempotency key and compare canonical payload digest; repeated key with different payload becomes a conflict.
7. Execute one bounded domain command through the owning context's application port.
8. Commit domain mutation, audit reference and outbox event in the owning transaction.
9. Record job outcome/heartbeat and release lease.
10. On transient failure, retry within bounded policy; on permanent, policy, schema, authority or source conflict, route to exception/dead-letter with accountable owner.
11. Replays require authorization, exact source/policy versions, dedupe and audit; never replay a clinically consequential command merely because a queue item is pending.

## 5. Runtime invariants

- Assume at-least-once delivery; exactly-once transport is not promised.
- Domain command idempotency and database uniqueness prevent duplicate effects.
- Per-aggregate ordering is explicit; no global ordering assumptions.
- Concurrency, queue depth, payload size, memory, execution duration, retry count and age are bounded.
- Leases include heartbeat/expiry and fencing generation; stale workers cannot commit after losing the lease.
- Cancellation and supersession are first-class states.
- Backoff uses bounded exponential delay with jitter and a circuit-breaker/partner-health guard where appropriate.
- Poison messages and permanent policy errors do not retry indefinitely.
- Dead-letter queues retain minimum metadata and opaque references, not clinical payloads.
- Reconciliation is a separate business operation, not automatic duplicate writes.
- Worker service identities are least-privilege and purpose-scoped; they cannot impersonate a human or supply a client-side attestation flag.
- Human approval tasks preserve a named accountable role, separation-of-duty rule, expected version and evidence requirements.
- Outage and degraded mode are explicit; no worker marks external success without partner acknowledgement.

## 6. Worker lifecycle state model

`created → queued → claimed → running → succeeded | retry_wait | awaiting_human | blocked | cancelled | dead_lettered`

Additional outcomes:
- `superseded`: a newer workflow/source version makes the job obsolete.
- `reconciliation_required`: external effect may have happened but acknowledgement/result is uncertain.
- `policy_denied`: authority, freshness, scope or policy precondition failed.
- `permanent_failure`: deterministic error requiring correction or owner action.

State transitions and terminal outcomes are attributable, versioned and auditable.

## 7. Worker classes

| Class | Typical work | Allowed action | Must never do |
|---|---|---|---|
| Validation | Schema, terminology, required evidence, duplicate detection | Reject, annotate or route | Invent missing clinical facts |
| Routing | Select approved queue/role/service by deterministic policy | Create task/handoff | Decide clinical appropriateness or silently deny care |
| Notification | Deliver approved message/alert | Send and record delivery | Treat delivery/read as acceptance or transfer of responsibility |
| Deadline/SLA | Detect due/overdue work | Create reminder/escalation task | Close the underlying clinical task automatically |
| Integration | Exchange messages with partner systems | Read, submit approved message, record acknowledgement | Dual-write or claim success without partner response |
| Reconciliation | Compare MEDFLOW and source/partner state | Create discrepancy and propose correction | Silently overwrite source data |
| Media custody | Scan, hash, encrypt, quarantine and manifest source object | Store/hold/reject object | Make clinical claims from media |
| ASR/extraction | Transcribe and extract candidate spans | Produce source-linked candidate | Commit clinical record or attest |
| Document drafting | Assemble source-linked draft | Create draft | Sign, finalize or amend a clinical record |
| Census/projection | Aggregate authorized events into snapshots | Rebuild read-only projection | Mutate ADT/clinical records or imply source authority |
| Diagnostic routing | Distribute validated report/result references | Route and track acknowledgement | Interpret, validate or modify result |
| Inventory | Reorder/expiry/recall candidate | Alert or propose requisition | Purchase, substitute or dispose without approval |
| Facilities | Schedule maintenance and report downtime | Create work order and alert | Declare a critical device safe without qualified release |
| Metrics/reporting | Compute approved definitions | Produce snapshot/draft | Certify legal/statutory report without approver |
| Compliance | Track effective dates and obligations | Notify and create evidence task | Self-certify institutional compliance |
| Research | Milestones and protocol version reminders | Route tasks | Approve ethics, consent or release patient data |
| Security | Detect/log/route event | Alert and preserve evidence | Perform disruptive containment or access revoke without approved playbook/authority |
| Backup/integrity | Verify backup artifacts/checksums | Report result and create restore-drill task | Automatically restore or delete production data |

## 8. Human gate interface

When a worker reaches a human gate it must:
- create an accountable workflow task for a verified role/queue;
- include the minimum evidence and provenance needed to decide;
- state the exact action requiring approval and why automation stopped;
- show source freshness, conflicts and policy version;
- enforce separation of author/reviewer where required;
- capture approval/decline/clarification with actor identity, authority, purpose, reason and expected version;
- resume only through an authorized domain command.

A human gate is not a generic "confirm" button. It represents a professional or institutional accountability boundary.

## 9. Observability and SLOs

Track by worker type, tenant and facility:
- queue depth and oldest age;
- enqueue-to-claim and execution duration;
- success, retry, dead-letter, cancellation, policy-denial and reconciliation-required rates;
- lease expiry/stale commit attempts;
- partner latency, acknowledgement and duplicate events;
- backlog recovery after outage;
- worker memory/CPU/temporary-storage bounds;
- human-gate wait time and reassignment;
- PHI/secret leakage detection;
- false-positive/false-negative and correction rates for AI workers.

Institution owners define targets only after workload baseline and safety balancing measures. Alert thresholds are not universal.

## 10. Recovery and manual fallback

For every worker:
- declare source of truth and whether the operation has an external side effect;
- define retryable vs permanent errors;
- specify how to check whether a timed-out partner command succeeded;
- provide idempotent replay/reconciliation;
- define manual work queue and owner;
- preserve original source/evidence;
- show pending/stale state to the user;
- restore at bounded concurrency and preserve per-aggregate ordering;
- reconcile all work created during the outage before declaring normal operation.

No manual fallback may bypass identity, purpose, audit, professional attestation or legal retention requirements.

## 11. Definition of done

A worker class is production-capable only after:
- schema and event contracts approved;
- owning domain port and permission set identified;
- least-privilege service identity configured;
- idempotency, fencing, retry, cancellation, dead-letter and replay tests pass;
- source authority/freshness and human gate behavior tested;
- no-PHI-in-queue/log test and threat review pass;
- failure injection and outage recovery pass;
- observability/runbook/owner/on-call defined;
- institution-specific policy and commissioning approved.
