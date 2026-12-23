# MEDFLOW Internal Resolution API — R2 (partial)

**Version:** v1  
**Implementation status:** R1 durable intake/queue plus the initial R2 human triage and recipient-accepted assignment commands. This is not a production-readiness claim.  
**Institutional route prefix:** `/core/v1`

## Authentication and scope

Requests use the institutional OIDC access-token flow and server-resolved authorization context. Required headers:

- `Authorization: Bearer <access-token>`
- `X-Medflow-Tenant-Id: <tenant UUID>`
- `X-Medflow-Facility-Id: <facility UUID>`
- `X-Medflow-Purpose: operations | quality`
- `Idempotency-Key: <8–128 safe characters>` for all state-changing POST commands
- `Content-Type: application/json` for POST

The server resolves actor identity, tenant membership, facility membership, active role binding and permission grant. The request body cannot set actor, reporter, tenant, facility, purpose, case ID, role or authorization. Unknown fields are rejected.

Purpose is domain-bound in the repository and database:

- `patient_safety`, `data_quality`, `privacy_security` → `quality`
- `operational`, `technical` → `operations`

The institution must explicitly grant the required role/permission/purpose tuple. Role names submitted as assignment targets are checked against active institutional role bindings and permissions; they are never evidence of authorization by themselves. Recipient eligibility is verified by a narrow database `SECURITY DEFINER` function owned by the dedicated `medflow_resolution_target_checker` role. The application role cannot directly read another staff principal's identity rows. The checker role is `NOLOGIN`, non-superuser, `NOINHERIT`, has `BYPASSRLS` only to evaluate the minimum granted identity columns, and returns only a boolean within the caller's transaction tenant/facility/purpose and assignment permission. It is not granted to any application login. Administrators must provision it with `db/roles/003_resolution_target_checker.sql` and grant membership to the migration owner only; see the PostgreSQL IAM engineering guide.

For privacy/security commands and queues, append `?domain=privacy_security`. This selects the separate security permission. The repository and RLS still verify the actual case domain, so the query parameter cannot convert an ordinary permission into security access.

## Create a case

`POST /core/v1/resolution-cases`

Required permission: `resolution.case.create`.

The JSON body follows `contracts/v2/resolution-case-report.schema.json`. For the public staff endpoint, `source_channel` must be `staff_ui`; the server rejects client claims of `authorized_monitor`, `institutional_integration` or `workflow_handoff`. Those channels require dedicated server-authenticated adapters.

```json
{
  "domain": "patient_safety",
  "event_type": "near_miss",
  "category_code": "medication.near_miss",
  "summary": "Potential medication process interruption",
  "reported_severity": "moderate",
  "observed_at": "2026-12-18T15:30:00-06:00",
  "evidence_refs": [],
  "reporter_visibility": "confidential",
  "source_channel": "staff_ui"
}
```

A new report returns HTTP 201. An exact replay by the same actor, purpose, idempotency key and body returns HTTP 200 with the original case and event identifiers. Reusing the key with a different digest returns HTTP 409.

Creation atomically persists the case (status `reported`, version 1), initial append-only transition, protected reporter-identity row, idempotency result, access audit and opaque outbox event. The outbox event contains a protected reference and digest, not the free-text summary, reporter issuer/subject or evidence content. Safety/data-quality events are `sensitive`; privacy/security events are `restricted`; other operational/technical reports are `operational`.

## Read the authorized case queue

`GET /core/v1/resolution-cases?domain=<domain>&status=<status>&limit=50`

Permissions:

- `resolution.case.read`: ordinary operational, technical, patient-safety and data-quality queues.
- `resolution.case.security.read`: the privacy/security queue, requested explicitly with `domain=privacy_security`.

Allowed statuses follow the case-state contract. `limit` is an integer 1–100; default 50. Results are scoped to the authenticated tenant, facility and purpose by PostgreSQL RLS and audited.

R2 queue records expose human triage metadata and the current assignment identifier/role where present. They do not return reporter issuer/subject or the target principal hash. A role that can read assignment offers is not automatically authorized to read the corresponding case summary; grant `resolution.case.read` or the dedicated security read permission separately.

## Acknowledge a case

`POST /core/v1/resolution-cases/{case_id}/acknowledge`

Required permission: `resolution.case.acknowledge`; security equivalent: `resolution.case.security.acknowledge` with `?domain=privacy_security`.

Body:

```json
{ "expected_version": 1 }
```

Only a `reported` case can be acknowledged. The command changes it to `acknowledged`, increments the case version, appends a transition, writes an opaque outbox event and audit record, and stores the idempotent response. A stale version or invalid state returns HTTP 409.

## Human triage

`POST /core/v1/resolution-cases/{case_id}/triage`

Required permission: `resolution.case.triage`; security equivalent: `resolution.case.security.triage` with `?domain=privacy_security`.

Body:

```json
{
  "expected_version": 2,
  "triage_severity": "moderate",
  "triage_category_code": "medication.delivery",
  "triage_reason_code": "reviewed_by_quality"
}
```

Only an acknowledged or `triage_required` case can be triaged. `reported_severity` is the reporter's signal; `triage_severity` is a separate value supplied by an authorized human. The command records triage role, timestamp, category, reason, case version, audit and outbox transition. No model score or AI output authorizes or performs this decision.

**Taxonomy limitation:** `triage_category_code` currently receives syntax validation only. It is not yet checked against a versioned, institution-approved taxonomy. This must be completed before hospital use.

## Offer investigation ownership

`POST /core/v1/resolution-cases/{case_id}/assignments`

Required permission: `resolution.case.assign`; security equivalent: `resolution.case.security.assign` with `?domain=privacy_security`.

Body (targeting a role queue):

```json
{
  "expected_version": 3,
  "target_role_code": "biomedical_engineering",
  "reason_code": "technical_specialist_review"
}
```

Body (targeting a specific active staff principal):

```json
{
  "expected_version": 3,
  "target_role_code": "biomedical_engineering",
  "target_issuer": "https://identity.example.invalid/",
  "target_subject": "institutional-principal-id",
  "reason_code": "technical_specialist_review"
}
```

Only `triaged` or already `assigned` cases accept offers. The target is validated against active tenant, facility, principal, role binding and domain/purpose-specific response permission. A target principal must be supplied as an issuer/subject pair. One pending offer per case is enforced by a partial unique index.

**An offer does not transfer ownership.** While the offer is pending, the current owner remains accountable. The response is an assignment ID and state, not a case summary. The event contains an opaque assignment reference, not the target's raw identity.

## Read a recipient assignment queue

`GET /core/v1/resolution-assignments?limit=50`

Required permission: `resolution.case.assignment.read`; security equivalent: `resolution.case.security.assignment.read` with `?domain=privacy_security`.

The queue returns pending assignment envelopes for the authenticated active role and, for individually targeted offers, the matching principal hash. It does not by itself grant access to case content. Read the case separately under the appropriate case-read permission.

## Accept or decline an offer

`POST /core/v1/resolution-assignments/{assignment_id}/respond`

Required permission: `resolution.case.assignment.respond`; security equivalent: `resolution.case.security.assignment.respond` with `?domain=privacy_security`.

Accept:

```json
{
  "decision": "accepted",
  "expected_version": 1,
  "reason_code": "review_responsibility_accepted"
}
```

Decline uses `"decision": "declined"` and a reason code.

Only the target active role/principal can respond. The requester cannot accept or decline their own offer. The command locks both case and assignment, checks versions/state and current responder authorization, records the response and assignment history, and appends audit/outbox records. Acceptance additionally changes case status to `assigned` and updates current assignment/owner role in the same transaction. Decline leaves existing ownership unchanged. Concurrent or stale responses return HTTP 409.

## Cancel a pending offer

`POST /core/v1/resolution-assignments/{assignment_id}/cancel`

Required permission: `resolution.case.assignment.cancel`; security equivalent: `resolution.case.security.assignment.cancel` with `?domain=privacy_security`.

Body:

```json
{
  "expected_version": 1,
  "reason_code": "offer_withdrawn_by_requester"
}
```

Only the requester may cancel a pending offer. Cancellation does not change the current case owner. A cancelled offer remains in the append-only assignment history.

## Versioning, idempotency and audit

All mutation commands require `Idempotency-Key`. The key is bound to actor, command type and request digest. Same-key/same-body retries replay the original committed response; same-key/different-body conflicts. Commands use `expected_version` and row locking/conditional updates to prevent lost updates and double acceptance.

Case transitions and assignment transitions are append-only to the runtime role. Actor issuer/subject columns on case transitions and case creator columns remain protected by column grants. Assignment records store pseudonymous actor hashes rather than raw issuer/subject values; these hashes are not anonymous data. The separate audit subsystem records the authenticated actor and action.

## Current limitations and safety boundaries

- R2 implements human acknowledgement, human triage, role/principal assignment offers, recipient queue, accept/decline and requester cancellation. It does **not** implement an expiry scheduler, escalation worker, notifications, reporter feedback, corrective-action workflow, independent effectiveness verification UI or production role workspaces.
- Although the schema reserves an `expired` assignment status, the current command set does not set an expiry timestamp or process expired offers. No silent timeout transfer exists.
- Assignment ownership is coordination of investigation work only. It never transfers the clinical responsibility for a patient, grants authority to diagnose/order/treat, or signs a clinical record.
- There is no AI triage, auto-assignment or autonomous transfer of clinical/organizational authority.
- Case summary text is stored as protected operational text but is **not automatically de-identified**. The API cannot guarantee that staff did not enter patient identifiers in the summary.
- `category_code` and `triage_category_code` receive normalized syntax validation but are not yet checked against an approved, versioned institutional taxonomy.
- Evidence references are syntax-checked but are not yet resolved against ownership, source, integrity and retention policy.
- Reporter identity is stored separately; confidential reporting is access-restricted, not anonymous.
- The API is not a substitute for existing emergency reporting or patient-safety escalation channels.

Before hospital use, the institution must approve domain taxonomies, role grants, purpose mapping, evidence-resolution and retention policies, privacy controls, expiry/escalation behavior, service recovery and the operational response model. Run migrations and all CI/database/adversarial tests on the intended on-prem installation before any controlled pilot.
