# MEDFLOW — Autonomous Bureaucracy Resolution Model

**Status:** target architecture; not a claim that every hospital process is already automated or production-approved.  
**Deployment:** institution-controlled, on-premises first.  
**Architecture fit:** composes the existing durable Workflow/Task runtime, Safety Hook, governed AI Gateway, domain-owned commands and PISET.

## 1. Product definition

MEDFLOW is an institutional work-resolution operator. It receives an event or request, establishes authoritative context, selects an approved pathway, assembles evidence, routes decisions to the actor with the required authority, executes only permitted domain commands, verifies the resulting authoritative state, reconciles exceptions and records closure evidence.

The product outcome is not “a form was digitized” or “an agent generated a response.” It is:

> A bounded institutional case reached a valid terminal state, or was safely escalated with a named owner, reason, deadline and complete evidence trail.

A process is not resolved merely because a model produced an answer, a document was generated, an API returned success, or a task was marked complete.

## 2. Reuse existing MEDFLOW foundations

Do not create a second workflow engine or parallel task database.

| Existing foundation | Reuse | Boundary or remaining work |
|---|---|---|
| Identity and institutional authorization | Resolve tenant, facility, purpose, role, permissions and service identity server-side | Live institutional identity provider and delegated-authority registry remain institution-specific |
| Workflow definitions and instances | Pin approved pathway version/hash and preserve instance state | Institutional pathway authoring and approval lifecycle remain commissioning work |
| Durable tasks and handoffs | Assign role-owned work, claim, transfer custody by acceptance, escalate and preserve history | Existing handoff proves task custody, not clinical communication acknowledgement |
| Safety Hook | Gate transitions using pinned policies and server-resolved facts | Domain fact adapters and policy coverage are incomplete; unknown must remain unknown |
| Verified evidence resolver | Resolve canonical source evidence and bind it to task completion | Each additional domain needs its own authoritative resolver |
| Transactional outbox/inbox | Publish domain events and make consumers idempotent | Production broker/worker and partner reconciliation still need validation |
| AI Gateway and governed agents | Produce structured candidates and invoke typed application use cases | No direct SQL, shell, arbitrary HTTP or cross-domain table writes |
| PISET | Supply governed operational, capacity and economic read models | Analytical projections do not become authoritative finance or clinical records |

The existing durable workflow documentation is the implementation source of truth. Any difference between this target design and executable code must be resolved through repository inspection and tests.

## 3. Canonical case lifecycle

A case carries a stable identifier, institution/facility scope, case type, source event, responsible owner, pathway version, status, timestamps, evidence references, policy evaluations, commands, outcomes and audit trail.

Suggested case-level states:

1. received — source event or authorized request accepted idempotently;
2. classified — case type, purpose, risk class and owner domain identified;
3. evidence_pending — required source facts and documents are being resolved;
4. validated — deterministic requirements, freshness and provenance checks pass;
5. awaiting_authority — a person or role must approve, sign or attest;
6. ready_to_execute — policy allows a typed command and preconditions are current;
7. executing — an owning-domain command is in progress;
8. verification_pending — the system of record must confirm the intended state change;
9. reconciliation_pending — external acknowledgement, stock movement, invoice, signature or receipt remains outstanding;
10. resolved — all terminal predicates and evidence are verified;
11. escalated — unresolved work has an accountable owner and deadline;
12. cancelled — authorized cancellation and any required compensating action are recorded;
13. failed — technical or business failure has a safe recovery path and preserved evidence.

These are conceptual case states. Map them to existing workflow/task statuses rather than forcing them into the current task enum. A task can complete while its parent case remains unresolved.

## 4. Resolution algorithm

For each event:

1. Accept safely: authenticate source, validate envelope/schema, enforce tenant/facility scope and deduplicate using source identity and idempotency key.
2. Resolve authority: identify the authoritative domain and system of record for each field. The client or model cannot declare a source authoritative.
3. Select pathway: load only an institution-approved, effective pathway. Pin definition hash, policy hash and configuration version to the case.
4. Build evidence set: retrieve minimum necessary data under purpose- and role-scoped access. Preserve source ID/version, timestamps, hash, transformations and reviewer state.
5. Validate deterministically: check required fields, value ranges, cross-record consistency, freshness, authorization, business rules and prerequisites.
6. Generate candidates: a bounded agent may classify, extract, draft, summarize or propose a typed action. Candidate output is untrusted until independently validated.
7. Evaluate policy: return allow, require_approval, defer or deny. Model confidence cannot override policy.
8. Route authority: assign a role-owned task to the authorized person. Preserve separation of duties where required.
9. Execute typed command: call the owning domain use case with expected version, idempotency key, correlation ID and scoped principal context.
10. Verify authoritative state: read back from the owning domain or partner source and compare actual state with intended state.
11. Reconcile: match acknowledgements, inventory movements, invoices, signatures, external references and delayed events. Submission is not completion.
12. Close or escalate: close only when every terminal predicate passes. Otherwise record blocker, owner, due time, fallback and next action.

## 5. Separate risk from autonomy

Keep two independent axes:

- Risk class: preserve existing governed agent policy classes A–D and the institution's clinical/safety classification.
- Execution mode: observe, prepare, execute reversible action, execute under explicit delegation, or initiate a physical mission.

A low-consequence action can still require human review because data are uncertain. A routine-looking action can require a statutory or institutional signature.

| Action | Default policy |
|---|---|
| Read, classify, route, detect missing documents | Automate within scoped read permissions |
| Draft forms, letters, reconciliations or clinical notes | Candidate only; preserve provenance and review state |
| Create reversible ticket or reminder | Execute only if policy explicitly allows |
| Commit inventory, procurement, payroll, finance or legal record | Domain command plus institutional approval and segregation rules |
| Sign, attest, authorize expenditure or make clinical decision | Authorized human unless a separately approved framework permits otherwise |
| Dispatch robot | Approved mission policy, payload, zone, robot capability and required human confirmations |

No agent may impersonate a person, approve its own proposal, change its own permissions, bypass a failed safety gate or write directly to another domain's tables.

## 6. Exceptions and reliability

Explicitly handle incomplete, contradictory, stale or revoked evidence; unavailable source systems; duplicate or delayed events; expired approvals; optimistic concurrency conflicts; timeouts with unknown completion state; missing partner acknowledgement; partial operations; human rejection; non-response; downtime and later reconciliation.

Use bounded retries with backoff only for retryable failures. Use idempotency and deduplication for repeated commands. Do not retry irreversible actions unless the target domain provides a safe idempotency guarantee. Unknown outcome is a reconciliation state, not proof of success or failure.

A retry limit must never silently remove work from queues. Dead-letter handling requires ownership, reason, age, replay permissions and audit.

## 7. First end-to-end pathways

Prioritize workflows with high administrative burden, measurable baselines and low direct clinical risk:

1. Maintenance request → asset/contract/SLA validation → assignment → work verification → closure.
2. Clean-supply replenishment → stock check → authorization → picking → transport request → receipt → inventory reconciliation.
3. Administrative document completeness → source verification → missing-item notice → authorized review → versioned closure.
4. Workforce credential/shift exception → registry check → supervisor review → corrected assignment or escalation.
5. Purchase requisition preparation → catalog/inventory validation → budget evidence → authorized approval → procurement handoff → delivery reconciliation.

Clinical pathways remain separately governed. These examples do not authorize autonomous diagnosis, prescribing, triage override, clinical signing or discharge decisions.

## 8. Operator metrics

Measure completed work, not agent activity:

- cases received, resolved, escalated and cancelled;
- verified resolution rate by pathway and exception class;
- median and p90 end-to-end cycle time;
- manual touchpoints per case;
- handoff acceptance time and unowned-task age;
- missing-evidence and rework rate;
- authoritative read-back mismatch rate;
- duplicate prevention, retry and dead-letter rates;
- cost per verified resolution;
- time released, separated from cash savings;
- user override/rejection rate;
- adverse events and safety/privacy incidents.

Each metric needs a versioned definition, owner, numerator, denominator, source, period, exclusions and data-quality status.

## 9. Acceptance gates

A pathway can be enabled only after source-of-truth and data owners are documented; authority matrix is approved; definition and policy are versioned and institution-approved; commands have schemas/idempotency/concurrency controls; positive and negative authorization tests pass; provenance and read-back verification are implemented; retries/timeouts/duplicates/partial failure/downtime are tested; manual fallback is approved; baseline is defined; and privacy, security, legal, user acceptance and commissioning gates are complete.

Synthetic simulation is an engineering gate, not proof of patient-safety, legal or operational fitness in a real institution.

## 10. References

- MEDFLOW: docs/engineering/durable-workflow-task-runtime.md
- MEDFLOW: docs/architecture/ai-agent-runtime-and-governance.md
- MEDFLOW: docs/architecture/hospital-operating-model.md
- NIST AI Risk Management Framework: https://www.nist.gov/itl/ai-risk-management-framework
- HL7 FHIR: https://hl7.org/fhir/
- CloudEvents: https://cloudevents.io/
- JSON Schema Draft 2020-12: https://json-schema.org/draft/2020-12
