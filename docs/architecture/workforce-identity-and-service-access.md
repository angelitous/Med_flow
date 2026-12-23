# Workforce identity and service-scoped access

## Canonical identity

A person is identified by the OIDC pair `issuer + subject`. Email, display name or employee number is not the primary key. The person must already have active tenant membership, facility membership, an institution-provisioned role binding and an approved permission grant.

A workforce assignment links that principal and an existing authorization role to a facility service for a defined period. It does not create roles or grants.

## Service and workforce lifecycles

Hospital services are created as `draft`, independently approved, then activated. The author cannot approve or activate their own service.

Workforce assignments are created as `pending_approval`, then activated only by a different actor. Residents and interns require a supervisor identity and opaque credential references. Assignments have validity windows and can be suspended with an attributed reason.

## Service-scoped authorization

The optional `x-medflow-service-id` header is a selector, not a credential. When present, MEDFLOW verifies an active assignment, active service, current validity and exact match between the assignment's `authorization_role_code` and the existing role binding that grants the requested permission. The transaction layer repeats this check inside PostgreSQL.

HR/SCIM synchronization must remain separate from authorization: imported employment data may create pending candidates, but it must not grant roles or activate access automatically.

## API increment

- `GET/POST /core/v1/services`
- `POST /core/v1/services/{id}/approve`
- `POST /core/v1/services/{id}/activate`
- `GET /core/v1/workforce/me`
- `GET/POST /core/v1/workforce/assignments`
- `POST /core/v1/workforce/assignments/{id}/approve`
- `POST /core/v1/workforce/assignments/{id}/suspend`

Management routes require the operations purpose and explicit institution-granted permission codes. The actor comes from a verified OIDC token; tenant, facility and service identifiers are selectors checked against persisted authorization.

## Patient-specific care-team authorization

A verified clinical service context is required for patient, encounter, bed, capture and clinical-workflow routes. The `x-medflow-service-id` header remains a selector; authorization-context resolution verifies an active workforce assignment whose authorization role matches the institutional grant, and the transaction layer repeats that check.

That service relationship is still not sufficient to access a particular patient's clinical data. The active access decision intersects:

1. an active OIDC principal;
2. active tenant and facility memberships;
3. an active institutional role binding and permission grant for the requested purpose;
4. an active, time-valid workforce assignment to the selected facility service;
5. a time-valid patient-care-team assignment for the same patient, facility and service;
6. an active patient-access scope for the current facility and purpose.

PostgreSQL RLS checks the intersection on patient rows, encounters, intake imports and clinical workflow aggregates. Restrictive policies on workflow tasks, transitions, handoffs, evidence, safety evaluations and SLA events inherit the same parent-workflow decision. The application does not treat a patient ID, user-selected department, role label or client-supplied issuer/subject as authorization evidence.

Patient creation records the registering clinician as `initial_intake` in the same transaction. Additional staff are created as `pending_approval` delegated assignments and cannot access the patient until a different institutional actor approves them. A database trigger seals approval/ending timestamps and prevents changes to the patient, service, identity, workforce assignment, role or validity window. Ending an assignment or suspending the target workforce assignment removes clinical visibility on the next protected transaction; permissions are never copied or restored automatically.

Care-team manager permissions can inspect the service roster and minimal patient registry needed for governance, but this does not grant encounter or clinical-workflow access. HR/SCIM attributes remain separate: a department/title change does not mutate a care-team assignment.

## API increment

- `GET /core/v1/patients/{patient_id}/care-team`
- `POST /core/v1/patients/{patient_id}/care-team`
- `POST /core/v1/patient-care-team/{assignment_id}/approve`
- `POST /core/v1/patient-care-team/{assignment_id}/end`

Care-team writes require idempotency keys and optimistic record versions. Delegated creation verifies the target's active principal, membership, role binding, service and workforce assignment. The requester cannot approve their own delegation. The initial registration relation is not created through the delegated endpoint.

## Explicit exclusions

This slice does not implement cross-service referral or transfer, institution-to-institution disclosure, patient-consent adjudication, emergency "break-glass", legal hold, sensitive-data segmentation, or a complete FHIR/SMART authorization server. A clinician in another service cannot gain access by guessing a patient ID or supplying another service ID. Cross-service access requires a separately governed referral/transfer pathway; break-glass must be designed as a distinct, reason-bound, time-limited, independently reviewed flow rather than a broad bypass.

Identity reconciliation remains a narrow minimum-registry exception under its dedicated permissions and purpose-scoped access. It does not grant encounter access. The technical SLA worker can process its own persisted workflow deadline events without becoming a clinical user; maintenance workflows remain under the operations purpose and separate permissions.

## Production gates

Apply migration `0029_patient_care_team_rls.sql` only after the institution has approved the care-role taxonomy, service mappings and delegation authority. Run disposable PostgreSQL migration and integration tests, including same-facility cross-service denial, inactive workforce assignment, expired validity, revoked patient scope, self-approval, idempotent replay and pooled-connection context reset. Commission the workflow and capture RLS boundaries before exposing any production patient route.

## Production gates

Apply and test the migration against disposable PostgreSQL; verify cross-tenant/facility denial, lifecycle, independent approval, expiry/suspension, idempotency, pooled-context reset and audit atomicity. Approve the institutional role matrix and credential authority. HR/SCIM ingestion remains a separate source-observation pathway; patient-specific care-team scoping is implemented in this increment.


## Workforce browser workspace

The OIDC-authenticated workforce page at `/core/workforce.html` consumes only the existing Core routes. It exposes the caller's assignments, the facility service catalogue, the authorized assignment directory, service draft/approval/activation and assignment create/approval/suspension. The browser holds access tokens in memory and uses the existing Authorization Code + PKCE S256 client. A workforce-specific exact callback may be configured with `MEDFLOW_OIDC_WORKFORCE_REDIRECT_URI` and `MEDFLOW_OIDC_WORKFORCE_CLIENT_ID`; otherwise the configured public SPA client is reused on the same MEDFLOW origin.

The UI never creates IdP accounts, assigns role bindings or creates permission grants. Assignment targets must already have an active principal, facility membership and pre-provisioned authorization role. Every operation is authorized by the Core; the page does not use browser role selectors. The service selector is sent only to workforce directory routes. It does not scope patient or encounter records and must not be presented as departmental clinical-data isolation.


## HR / SCIM lifecycle boundary

MEDFLOW accepts a restricted inbound SCIM 2.0 User subset through a separately provisioned connector. Each connector is fixed to one tenant and facility and authenticates with a high-entropy bearer token whose SHA-256 digest is held in a protected secret file. HR `externalId` is a source identifier and is never treated as a canonical identity.

A workforce profile stores source attributes, version/hash metadata and an ingestion-event record. A human operator links the profile to an already-existing OIDC `issuer + subject` principal with active facility membership. A unique constraint prevents the same OIDC identity being linked to two HR profiles in the same facility. Neither SCIM nor the Workforce UI creates accounts, principals, memberships, roles, permission grants or service assignments.

When a linked profile becomes inactive, MEDFLOW creates a facility-scoped access block in the same transaction as the SCIM update. The block is checked during authorization-context resolution and again inside the protected database transaction. An unlinked inactive record is retained for human reconciliation; MEDFLOW will not guess which OIDC identity it represents.

A later `active=true` event does not clear an existing block. The latest active source version must be reviewed by a different actor, then a separately authorized operator may clear the block after all old active role bindings and workforce assignments have been suspended/ended. Clearing the block does not restore privileges. The institution's IdP and IAM authority must provision any required new access explicitly.

The HTTP profile supports a bounded User attribute set, exact `externalId`/`userName` filters and index pagination. Groups, Bulk, sorting, advanced filters, cursor pagination (RFC 9865) and SCIM Security Event Tokens (RFC 9967) are not implemented. Department/title changes remain HR observations and do not automatically move a worker between MEDFLOW services or modify clinical care-team scope.


### Initial clinical responsibility grant

Atomic initial-intake assignment requires both `patient.create` and a separately approved `patient.care_team.initial_intake` permission grant for `treatment`, along with an active workforce assignment in the selected service. `patient.create` alone does not imply clinical responsibility. Registry-only administrative patient registration is not included in this clinical slice; it requires a separate non-clinical admission scope and a subsequent clinician assignment flow.
