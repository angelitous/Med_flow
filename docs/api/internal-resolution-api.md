# MEDFLOW Internal Resolution API — R1

**Version:** v1  
**Status:** initial durable intake and queue only  
**Institutional route prefix:** `/core/v1`

## Authentication and scope

Every request uses the existing institutional OIDC access-token flow and server-resolved authorization context. Required headers:

- `Authorization: Bearer <access-token>`
- `X-Medflow-Tenant-Id: <tenant UUID>`
- `X-Medflow-Facility-Id: <facility UUID>`
- `X-Medflow-Purpose: operations | quality`
- `Idempotency-Key: <8–128 safe characters>` for case creation
- `Content-Type: application/json` for POST

The server resolves actor identity, tenant membership, facility membership, active role binding and permission grant. The request body cannot set actor, reporter, tenant, facility, purpose, case ID, role or authorization. A body that contains unknown fields is rejected.

Purpose is domain-bound in the repository and database:
- `patient_safety`, `data_quality`, `privacy_security` → `quality`
- `operational`, `technical` → `operations`

The institution must explicitly grant the required role/permission/purpose tuple. The role names in client data are never treated as proof of access.

## Create a case

`POST /core/v1/resolution-cases`

Required permission: `resolution.case.create`.

The JSON body follows `contracts/v2/resolution-case-report.schema.json`. For this public staff endpoint, `source_channel` must be `staff_ui`; the server rejects client claims of `authorized_monitor`, `institutional_integration` or `workflow_handoff`. Those channels will be accepted only by dedicated server-authenticated adapters, not by a staff-supplied field:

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

A successful new report returns HTTP 201. An exact replay using the same actor, purpose, idempotency key and body returns HTTP 200 with the original case and event identifiers. Reusing the key with a different request digest returns HTTP 409.

Creation atomically persists:
1. case row (initial status `reported`, version 1);
2. initial append-only transition;
3. protected reporter identity row;
4. command idempotency result;
5. access audit event;
6. opaque domain event in the transactional outbox.

The outbox event contains a protected case reference and digest, not the free-text summary, reporter issuer/subject or attached evidence. Safety/data-quality events are classified `sensitive`; privacy/security events are `restricted`; other operational/technical reports are `operational`.

## List the authorized queue

`GET /core/v1/resolution-cases?domain=<domain>&status=<status>&limit=50`

Required permission: `resolution.case.read` for ordinary operational, technical, patient-safety and data-quality queues. A query with `domain=privacy_security` is routed to `resolution.case.security.read`; that permission is granted separately to the institution's designated privacy/cybersecurity responders. Ordinary case readers cannot retrieve the privacy/security case envelope.

Allowed domains: `patient_safety`, `operational`, `technical`, `data_quality`, `privacy_security`. The `privacy_security` domain is available only through the dedicated security-read permission and must be requested explicitly.

Allowed statuses are the case-state contract values. `limit` is an integer 1–100; default 50. Results are restricted to the authenticated tenant, facility and purpose by PostgreSQL RLS and are audited.

Reporter identities are stored separately. Ordinary read permission can access identified-mode reporter references for non-security cases through RLS, but confidential reporter identity requires `resolution.case.reporter_identity.read`. Privacy/security case content requires `resolution.case.security.read`; its reporter identity requires the separate `resolution.case.security.reporter_identity.read`. Neither reporter-identity permission grants access to case summaries or transition history. The current queue response intentionally does not return reporter issuer/subject.

## Current limitations

R1 implements report creation and listing only. It does not yet implement triage commands, assignment/handoff, case transition mutation, investigation and corrective action plans, reporter feedback, SLA escalation, role-specific production UIs or AI triage.

The summary is stored as protected operational text but is **not automatically de-identified**. The current public intake also does not validate `category_code` against an institution's approved taxonomy; it validates only the normalized code syntax. The API schema warns against including patient names, national IDs, credentials or unnecessary clinical detail. Link to appropriately secured evidence references rather than copying full source records into this field. Before hospital use, the institution must implement and validate its privacy, retention, evidence-resolution and reporting policies.

The API is not a substitute for the hospital's established emergency reporting or patient-safety escalation channels.
