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

## Explicit limitation

This increment makes workforce service assignment part of authorization-context resolution when a service selector is supplied. Until a patient-to-service/care-team relationship model is implemented and tested, the API rejects service-selected requests to patient, encounter and other clinical domain routes with `SERVICE_DATA_SCOPE_NOT_IMPLEMENTED`. Service selection is currently accepted only for service-catalogue and workforce endpoints. Existing patient and encounter data remain tenant/facility/purpose scoped. A service assignment must not be represented as complete departmental patient-data segregation.

## Production gates

Apply and test the migration against disposable PostgreSQL; verify cross-tenant/facility denial, lifecycle, independent approval, expiry/suspension, idempotency, pooled-context reset and audit atomicity. Approve the institutional role matrix and credential authority. HR/SCIM adapters and patient-to-service data scoping remain separate increments.


## Workforce browser workspace

The OIDC-authenticated workforce page at `/core/workforce.html` consumes only the existing Core routes. It exposes the caller's assignments, the facility service catalogue, the authorized assignment directory, service draft/approval/activation and assignment create/approval/suspension. The browser holds access tokens in memory and uses the existing Authorization Code + PKCE S256 client. A workforce-specific exact callback may be configured with `MEDFLOW_OIDC_WORKFORCE_REDIRECT_URI` and `MEDFLOW_OIDC_WORKFORCE_CLIENT_ID`; otherwise the configured public SPA client is reused on the same MEDFLOW origin.

The UI never creates IdP accounts, assigns role bindings or creates permission grants. Assignment targets must already have an active principal, facility membership and pre-provisioned authorization role. Every operation is authorized by the Core; the page does not use browser role selectors. The service selector is sent only to workforce directory routes. It does not scope patient or encounter records and must not be presented as departmental clinical-data isolation.


## HR / SCIM lifecycle boundary

MEDFLOW accepts a restricted inbound SCIM 2.0 User subset through a separately provisioned connector. Each connector is fixed to one tenant and facility and authenticates with a high-entropy bearer token whose SHA-256 digest is held in a protected secret file. HR `externalId` is a source identifier and is never treated as a canonical identity.

A workforce profile stores source attributes, version/hash metadata and an ingestion-event record. A human operator links the profile to an already-existing OIDC `issuer + subject` principal with active facility membership. A unique constraint prevents the same OIDC identity being linked to two HR profiles in the same facility. Neither SCIM nor the Workforce UI creates accounts, principals, memberships, roles, permission grants or service assignments.

When a linked profile becomes inactive, MEDFLOW creates a facility-scoped access block in the same transaction as the SCIM update. The block is checked during authorization-context resolution and again inside the protected database transaction. An unlinked inactive record is retained for human reconciliation; MEDFLOW will not guess which OIDC identity it represents.

A later `active=true` event does not clear an existing block. The latest active source version must be reviewed by a different actor, then a separately authorized operator may clear the block after all old active role bindings and workforce assignments have been suspended/ended. Clearing the block does not restore privileges. The institution's IdP and IAM authority must provision any required new access explicitly.

The HTTP profile supports a bounded User attribute set, exact `externalId`/`userName` filters and index pagination. Groups, Bulk, sorting, advanced filters, cursor pagination (RFC 9865) and SCIM Security Event Tokens (RFC 9967) are not implemented. Department/title changes remain HR observations and do not automatically move a worker between MEDFLOW services or modify clinical care-team scope.
