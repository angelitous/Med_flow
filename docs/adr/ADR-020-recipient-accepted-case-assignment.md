# ADR-020 — Recipient-accepted assignment for internal resolution cases

- **Status:** Accepted target design; initial R2 commands implemented in PR #28, pending full CI/database validation and institution pilot gates
- **Date:** 2026-12-18
- **Evidence:** R-15 through R-18 in `docs/research/internal-resolution-learning-evidence-review.md`
- **Architecture:** `docs/architecture/internal-resolution-and-learning-system.md`
- **Depends on:** ADR-013, ADR-019, migrations 0019–0024, role script 003, institutional authorization context

## Implementation status (initial R2 slice)

The current branch implements:
- human acknowledgement (reported → acknowledged);
- human triage from acknowledged/triage_required with a separate triage severity, normalized category code and reason;
- role- or principal-targeted assignment offers from triaged/assigned;
- one pending offer per case, enforced by a partial unique index;
- recipient-scoped pending queue, explicit accept/decline and requester-only cancellation;
- accepted transfer of investigation ownership and case revision in one PostgreSQL transaction;
- idempotency, expected-version checks, audit, opaque outbox events and domain-separated RLS.

This is a partial implementation, not the full ADR target. The current database stores pseudonymous actor hashes in assignment records/transitions; the audit subsystem retains the authenticated actor identity. The API exposes the owner role and assignment ID, not the target principal hash or raw identity.

Not implemented in this slice: assignment expiry scheduling, expiry execution, supervisor escalation, notifications, complete role workspaces, clinical handoff supplements, taxonomy version registry, evidence dereferencing, reporter feedback, corrective-action and effectiveness-review workflow. The reserved expired status is not automatically reached. Current migration 0024 and command integration still require successful PostgreSQL migration/integration tests and all CI/security workflows before this implementation can be considered validated.

## Context

R1 now supports durable case intake and scoped queues. R2 must establish accountable investigation ownership and safe transfer between institutional roles without turning an incident report into a clinical order or silently transferring responsibility.

Clinical handoff research supports structured transfer context, explicit responsibility, receiver acknowledgment/synthesis and implementation feedback:
- I-PASS was evaluated as a multicomponent bundle in nine hospitals; the study cannot attribute the outcome to a form or electronic acknowledgment alone.
- A later I-PASS implementation across 32 hospitals supports the importance of coaching, local champions and ongoing measurement.
- The 2025 Making Healthcare Safer IV systematic review found moderate-certainty evidence for I-PASS and low-certainty evidence for SBAR for within-hospital clinical handoffs.
- AHRQ TeamSTEPPS guidance emphasizes that handoff transfers authority/responsibility and that unclear ownership is a hazard.

These studies concern patient-care handoffs. They do not directly validate MEDFLOW operational ticket routing, assignment optimization, or software-only authority transfer. MEDFLOW adopts only the transferable engineering principle: no handoff is complete until the authorized recipient explicitly accepts the responsibility being transferred.

## Decision

1. **A case has an accountable investigation owner.** This is ownership of case review/action coordination only. It never changes the clinician responsible for patient care, the author of the clinical record, or authority over orders, triage or treatment.
2. **Offer != transfer.** Creating an assignment offer leaves current case ownership unchanged. The target accepts or declines. Ownership changes only in the same authorized transaction that records an acceptance, updates the case revision, appends the case transition, emits the outbox event and writes audit.
3. **One pending offer per case.** Enforce this at database level with a partial unique index. A recipient cannot accept an expired, cancelled, declined, stale or superseded offer.
4. **Target must be institutionally authorized.** Resolve target role and optional target principal against active tenant/facility membership, role binding, valid time window, purpose and domain-specific permission. Never accept a role or identity supplied by the client as proof of authorization.
5. **Recipient acceptance is explicit.** The receiving user must be a distinct principal from the requester, have the target role at the same facility and have the appropriate permission at response time. The current implementation records a pseudonymous actor hash, role, timestamp, reason and expected revisions in assignment history; the audit subsystem retains the authenticated actor identity.
6. **Decline/cancel never silently transfers ownership.** A decline or cancellation records a reason and leaves the current owner responsible. Reassignment is a new offer. The current implementation does not yet expire offers or escalate them; a future institution-configured expiry/escalation worker must create an escalation/notification event and must never silently transfer the case.
7. **Use domain-separated management authority.** General operations/quality case assignment and privacy/security case assignment use separate grants and RLS predicates. A security-case reader must not become a security-case assigner by implication.
8. **Use optimistic concurrency and idempotency.** Commands bind to case and offer record versions; duplicate requests replay the previous outcome; conflicting payloads return an idempotency conflict.
9. **Keep an append-only assignment history.** Record offer created, accepted, declined, cancelled and escalated events with actor, active role, reason, timestamps, version and correlation/causation references.
10. **Handoff content is minimal and domain-specific.** Include current case status, what is known, what remains, pending actions, due date, dependencies and opaque evidence references. Do not copy patient records or protected narrative into notifications or outbox event payloads.
11. **Use clinical handoff structure only for clinical-care handoffs.** For a case linked to a patient-care transition, clinical governance may configure an I-PASS-compatible structured supplement. Non-clinical facilities, staffing, IT and security cases use their own domain schema; do not put clinical content in those queues.
12. **Do not force case assignments into encounter-bound workflow tasks.** Existing workflow tasks/handoffs remain authoritative for encounter pathway work. Internal resolution case ownership stays in the resolution bounded context; it can emit events and notifications through shared Core infrastructure.
13. **Separate triage from assignment.** A case must be acknowledged and human-triaged before an investigation owner can accept it. A report's self-declared severity is not a final triage result. The initial command validates category-code syntax only; institution-approved, versioned taxonomy validation remains a required gate.
14. **Role-specific workspaces use one case identity.** Interns, residents, attending physicians, nurses, transport/orderly staff, quality/safety, operations, IT/security and biomedical engineering see the same case identity through their server-resolved role and purpose permissions, not through separate unsynchronized case databases.

## Target lifecycle

Case lifecycle:
`reported → acknowledged → triage_required → triaged → assigned → in_progress → awaiting_verification → resolved → closed`

Assignment-offer lifecycle:
`pending → accepted | declined | cancelled | expired`

Rules:
- A case may have at most one pending offer.
- The case's current owner remains owner while an offer is pending.
- Only the target role/target principal can accept or decline.
- The requester cannot accept their own offer.
- Accepted assignment binds the case to the recipient and creates an append-only case transition.
- Decline/cancel leaves ownership unchanged and records the reason.
- If an offer expires, the case remains with its previous owner or in the unassigned triage queue according to institution policy; a durable escalation is created.
- Reopened cases preserve the prior assignment history.

## Proposed R2 data contract

### `resolution.case_assignments`
- composite institution scope: `tenant_id`, `facility_id`, `purpose_code`;
- `id`, `case_id`, `case_record_version_at_offer`;
- prior assignment reference where present; current schema keeps target/requester actor hashes and roles, not raw issuer/subject values in the assignment row;
- target role code and optional target actor hash derived from the issuer/subject pair; raw target identity is not persisted in the assignment row;
- requester actor hash and role;
- status `pending|accepted|declined|cancelled|expired`;
- record version, expiry timestamp, created/updated/responded timestamps;
- responder actor hash and role, reason code; audit event retains authenticated identity;
- uniqueness: at most one pending offer per case;
- foreign keys to institution-scoped case and prior assignment; the assignment stores no raw identity foreign key.

### `resolution.case_assignment_transitions`
- assignment ID, prior/new status, actor hash/role, reason code, assignment version, case version, correlation ID and occurred timestamp; audit retains the authenticated actor identity;
- one transition per assignment revision;
- append-only for runtime role.

### Case ownership columns
- current owner role code, assignment ID and assigned-at timestamp;
- nullable before first acceptance;
- updated only by the accepted-offer command in a transaction that locks the case and assignment.

### Commands
- `resolution.case.acknowledge`
- `resolution.case.triage`
- `resolution.case.assign`
- `resolution.case.assignment.respond`
- `resolution.case.assignment.cancel`

The initial R2 API wires these commands with explicit permissions, request validation, idempotency, audit and outbox. Privacy/security variants are separately scoped. PostgreSQL integration tests exercise the HTTP path, but final CI/database validation remains a merge gate.

## Transaction contract for acceptance

One PostgreSQL transaction must:
1. set and verify the authenticated actor's institutional context;
2. lock the assignment and case rows;
3. verify current case status/version, offer status/version/expiry and current case revision;
4. verify the recipient is not the requester;
5. verify the active recipient role binding and purpose/domain grant again at acceptance time;
6. update assignment status to accepted and append assignment transition;
7. update case owner and status to assigned, increment case record version and append case transition;
8. append opaque outbox event and access audit;
9. store the idempotent response and commit.

Any failed precondition rolls back all changes. A duplicate accept returns the stored response; a concurrent second acceptance cannot transfer ownership twice.

## Security and privacy

- Apply RLS and restricted database grants to case assignments and transition history.
- General queue readers cannot see privacy/security assignments.
- Identity visibility follows the reporter/case domain permissions; assignment history does not expose confidential reporter identity.
- No case summary, patient identifier or clinical record content is written into notifications or outbox payloads.
- Assignment notifications should carry an opaque case reference and only the minimum preview permitted by the recipient's access scope.
- Log offer creation, accept/decline, cancellation, expiry, escalation, ownership changes and rejected attempts without logging sensitive free text.

## Evaluation

R2 pilot measures include:
- median and p90 time from triage to accepted assignment;
- pending-offer age and expiry rate;
- decline and reassign rates by domain/role with contextual analysis;
- percentage of accepted handoffs with complete transfer fields;
- ownership gaps (no accountable owner) and concurrent double-acceptance attempts;
- false assignment/authorization denials;
- user-reported clarity of ownership.

Do not interpret faster assignment as improved patient outcomes. Clinical outcomes require a separately governed evaluation protocol.

## Implementation gates

1. R1 migrations/API/RLS and current CI pass.
2. Add R2 forward-only schema and domain contracts with migration/recovery tests.
3. Validate migration 0024 and R2 triage/assignment commands with PostgreSQL integration tests, idempotency, optimistic concurrency, audit/outbox and negative RLS tests.
4. Build recipient queue and accept/decline UI using existing institutional identity; do not enable auto-assignment by AI.
5. Add timeout/escalation worker using the existing durable worker/lease infrastructure.
6. Shadow-mode hospital simulation with synthetic and institution-approved operational scenarios before real users.
7. Pilot only after quality/safety, medical, nursing, operations, IT/security and privacy/legal owners approve the taxonomy and assignments.

No production readiness or safety-effectiveness claim follows from this ADR alone.
