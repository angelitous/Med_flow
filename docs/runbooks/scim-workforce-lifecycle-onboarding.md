# MEDFLOW — HR / SCIM 2.0 workforce lifecycle connector

**SCIM base URL:** `https://<medflow-origin>/scim/v2`  
**Supported resource:** `Users`  
**Status:** restricted SCIM 2.0 User subset; institutional connector commissioning required.

## 1. Authority boundaries

The SCIM connector receives workforce facts from an institution-authorized HR system. It does not create OIDC accounts, principals, tenant/facility memberships, role bindings, permission grants or workforce service assignments.

The connector's `externalId` is an HR-system identifier, not a MEDFLOW or OIDC identity. A separate, authorized MEDFLOW reviewer links a workforce profile to an already-provisioned OIDC pair `issuer + subject`. The OIDC principal and active facility membership must already exist.

A title, department, employee type or HR status is not an authorization role. A department change updates the HR observation and leaves the record pending review; it does not move an employee between MEDFLOW services or modify their authorization grants.

## 2. Connector secret and scope

Create one connector per institution facility (or another explicitly approved isolated HR scope). Its registry entry binds a connector ID to one tenant and one facility. The bearer secret is high entropy and is stored in the HR connector's secret vault; MEDFLOW stores only its SHA-256 digest.

Generate the raw token in an institution-controlled secret-management session:

```sh
openssl rand -hex 32
```

Calculate its digest without a newline and store the digest, not the raw token, in `scim-connectors.json`:

```json
{
  "version": 1,
  "connectors": [
    {
      "id": "hospital-rh",
      "tenant_id": "00000000-0000-4000-8000-000000000001",
      "facility_id": "00000000-0000-4000-8000-000000000002",
      "token_sha256": "<64-character-lowercase-sha256-digest>"
    }
  ]
}
```

The values above are structural examples, not deployable institution identifiers or credentials. Create the digest with `printf '%s' '<raw-token>' | sha256sum`; distribute the raw token only through the HR system's approved vault. Do not place it in Git, a ticket, a spreadsheet, a log, or an API query string.

Configure:
- `MEDFLOW_SCIM_CONNECTORS_SECRET_FILE`: absolute host path to the protected registry JSON file.
- `MEDFLOW_PUBLIC_ORIGIN`: the exact external HTTPS origin, with no path or trailing application route.
- The institutional reverse proxy must expose `/scim/v2/` over TLS and proxy it to the loopback-bound MEDFLOW application.

The on-prem Compose stack mounts this registry as a read-only secret at runtime. When SCIM is not commissioned, use `{"version":1,"connectors":[]}`; the endpoint returns 503 and no connector is accepted. The registry accepts one current token digest and one optional previous digest for controlled rotation. After the HR system switches to the new token, remove the previous digest and redeploy.

Every SCIM request must carry:
- `X-MedFlow-SCIM-Connector: hospital-rh`
- `Authorization: Bearer <raw-high-entropy-token>`
- `Content-Type: application/scim+json` for requests with a body.

The connector header selects a configured connector but is not itself a credential. The bearer secret is verified in constant time against the configured digest. A credential from one connector cannot select a different tenant or facility.

## 3. Supported SCIM surface

The current profile implements a deliberately constrained subset of SCIM 2.0:

| Endpoint | Operations |
|---|---|
| `GET /ServiceProviderConfig` | Discovery |
| `GET /ResourceTypes` | Resource discovery |
| `GET /Schemas` | Supported schema discovery |
| `POST /Users` | Create a workforce observation |
| `GET /Users` | Index-paginated list; filters below |
| `GET /Users/{id}` | Read one workforce observation |
| `PATCH /Users/{id}` | Update supported attributes |
| `DELETE /Users/{id}` | Logical employment deactivation; returns 204 |

Supported User attributes are `externalId`, `userName`, `displayName`, `name.givenName`, `name.familyName`, `title`, `active`, and Enterprise User `department`. `externalId` is immutable after creation. The only supported filters are exact equality for `externalId` and `userName`. Pagination uses `startIndex` and `count`, with a maximum page size of 200. The application body limit is 64 KiB.

Bulk, Groups, sorting, password changes, arbitrary filters, multi-valued attributes and cursor pagination are not implemented. The SCIM delete operation is a logical deactivation rather than physical erasure: the workforce observation and hashed event history remain in the institutional audit record. Use PATCH `active=false` for the same employment-inactive transition where the HR system supports it.

MEDFLOW returns an ETag for each User. PATCH and DELETE require `If-Match` with the current ETag (or the explicit wildcard `*` where the institution has approved that concurrency policy). Send an `Idempotency-Key` on mutating requests; replay with the same key and same request returns the prior resource, while reusing a key for a different request returns a conflict. A changed ETag returns 412 rather than overwriting a concurrent update.

## 4. Joiner, mover and leaver behaviour

### Joiner

1. HR creates a SCIM User.
2. MEDFLOW stores a pending-review workforce profile with source ID, source version, current attributes and hashes. It does not provision a user account.
3. The institution's identity authority separately provisions the person's OIDC account, principal and active facility membership.
4. An authorized MEDFLOW reviewer selects the HR record in **Workforce → HR / SCIM lifecycle** and confirms the exact OIDC `issuer + subject`.
5. MEDFLOW records the identity link and review attribution. The IAM authority must separately create the appropriate role binding and permission grants; the workforce operator must separately request and approve a service assignment.

### Mover

A change in department, title, name or `userName` increments the HR record version and returns it to pending review. A different authorized reviewer validates the change. This is an HR observation only: it does not automatically change a MEDFLOW service assignment, care-team relationship, role or permission. Perform those changes through the institution's approved workforce and IAM workflows.

### Leaver

When a mapped profile receives `active=false` or SCIM DELETE, MEDFLOW creates a facility-scoped access block in the same database transaction as the ingestion event. Authorization-context resolution and the transactional authorization check both reject the blocked principal in that facility. The block does not alter the user's principal in the external IdP or other facilities.

If a leaver record arrives before the identity link is established, MEDFLOW stores the inactive HR observation but cannot infer which OIDC identity it belongs to. The subsequent human review/link operation creates the block. This is why HR provisioning must complete identity reconciliation before it is treated as an automated offboarding control.

### Rehire / reinstatement

A later `active=true` event does **not** clear a previous access block. The latest active HR version must be reviewed by an actor distinct from the reviewer who first linked the identity. A separate actor with `workforce.lifecycle.reinstate` must clear the block. Reinstatement is rejected while any prior active role binding or workforce assignment remains active. MEDFLOW never restores those privileges; the institutional IAM operator must explicitly provision only the required, current grants and service assignments. Profile patch/delete, human review and reinstatement take the same transaction-scoped advisory lock derived from tenant, facility and profile ID, so a concurrent HR deactivation cannot race a block release. The reinstatement permission does not include HR-profile UPDATE privilege.

## 5. MEDFLOW operator permissions

All lifecycle Core routes require purpose `operations` and institution-approved grants:
- `workforce.lifecycle.read`: inspect HR profiles and active blocks.
- `workforce.lifecycle.review`: review a source version and link an existing OIDC identity.
- `workforce.lifecycle.reinstate`: clear an access block after independent review and role/assignment deactivation.

Grant these codes through the normal role-permission governance process. SCIM ingestion is authorized by the connector secret and its fixed database tenant/facility scope, not by a browser role or human bearer token.

## 6. Network and operational controls

- Terminate TLS at the institution-managed Nginx edge; the app itself remains loopback-bound.
- Use the provided separate SCIM request limit (2 requests/sec average, burst 10 and max 10 concurrent connections per IP) as a starting point, not as a capacity guarantee.
- Restrict source IPs to the institution's HR connector network where possible. If another load balancer is in front of Nginx, trust only its configured real-client-IP ranges.
- Keep the SCIM bearer token in a secret vault and rotate it using the current/previous digest fields.
- Monitor 401, 429 and 5xx responses, connector event volume, stale HR record versions, inactive profiles without an identity link, and active access blocks.
- Do not log bearer headers, request bodies, HR payloads or patient data. SCIM ingestion history stores hashes and lifecycle metadata rather than raw request bodies.

## 7. Standards profile and known interoperability gaps

The wire format and User/PatchOp model are based on SCIM Core Schema and Protocol (RFC 7643 and RFC 7644). This implementation is not a claim of complete SCIM conformance. It implements a bounded User subset and the explicit limitations above.

RFC 9865 updates SCIM with cursor-based pagination; this implementation currently supports index-based `startIndex`/`count` pagination only. RFC 9967 defines the SCIM profile for Security Event Tokens (SETs) and asynchronous event exchange; that profile is not implemented here. A future interoperability increment should evaluate SET-based offboarding events and cursor pagination against the actual HR vendor's capabilities and the hospital's network/security policy.

## 8. Standards references

- [RFC 7643 — SCIM Core Schema](https://www.rfc-editor.org/rfc/rfc7643)
- [RFC 7644 — SCIM Protocol](https://www.rfc-editor.org/rfc/rfc7644)
- [RFC 9865 — SCIM Cursor-Based Pagination](https://www.rfc-editor.org/rfc/rfc9865)
- [RFC 9967 — SCIM Security Event Tokens (SETs)](https://www.rfc-editor.org/rfc/rfc9967)

The implementation uses the core User/PatchOp and index pagination profile. Cursor pagination and SET-based asynchronous event exchange are explicitly deferred, not claimed as implemented.

## 9. Validation before enabling an institution connector

1. Apply migration `0028_workforce_scim_lifecycle.sql` through the migration owner.
2. Provision a synthetic connector with a facility-limited digest and test over the protected reverse proxy.
3. Verify unknown connector IDs and invalid bearer credentials receive 401; connector registry disabled returns 503.
4. Verify SCIM create, filter, patch, ETag conflict, idempotent replay and logical DELETE using synthetic HR users.
5. Verify a mapped `active=false` event blocks the account in that facility during authorization-context and transactional authorization checks.
6. Verify `active=true` does not remove an existing block and that reinstatement fails until active roles/assignments are independently suspended.
7. Review audit events and lifecycle event hashes; exercise credential rotation and connector disablement.
8. Do not connect production HR or provision real users until the hospital's IAM, HR, privacy, security and operations owners approve the mapping and rollback plan.


## 10. Patient-care-team access commissioning

The care-team model is independent from the HR/SCIM connector. Enabling an HR source does not create patient relationships or clinical access. Before enabling clinical routes for a facility:

1. Apply `0029_patient_care_team_rls.sql` through the institutional migration owner and verify the recorded checksum.
2. Approve the local service catalogue and care-role taxonomy. Roles in this slice are `initial_intake`, `primary_clinician`, `consulting_clinician`, `covering_clinician` and `care_coordinator`; the codes are workflow classifications, not independently granted authorization roles.
3. Provision each clinician's active OIDC principal, tenant/facility memberships, institutional role binding and service workforce assignment before clinical access is attempted.
4. Supply the selected service as `x-medflow-service-id` on clinical Core routes. Treat this header only as a selector; MEDFLOW resolves it against persisted workforce authorization and checks it again inside each protected transaction.
5. On patient registration, verify that the registering actor receives the initial `initial_intake` relationship. Add other staff through `POST /core/v1/patients/{patient_id}/care-team`; the relationship remains pending until an independent actor calls `POST /core/v1/patient-care-team/{assignment_id}/approve`.
6. End relationships using the reason-coded `/end` action when care is completed, transferred, discharged, coverage expires or a correction is required. Workforce suspension and termination also invalidate the relationship for clinical access even if its status field has not yet been administratively ended.
7. Verify that an unassigned clinician cannot list the patient, read an encounter, read a clinical capture or access clinical workflow children in the same facility. Verify that ending the relationship removes visibility and that a new assignment does not inherit old access.
8. Verify that identity reconciliation, maintenance workflows and the technical SLA worker retain only their separately authorized narrow pathways.
9. Do not use this slice for cross-service referrals, patient consent overrides or emergency break-glass. Those require independent policy, auditing, clinical governance and tests.
10. Obtain sign-off from the hospital's clinical governance, IAM, privacy, records-management, legal and information-security owners. The software tests prove technical properties under synthetic fixtures; they do not establish legal compliance or validate a hospital's role matrix.

The current implementation follows a resource- and context-based authorization model. HL7 FHIR describes RBAC/ABAC building blocks and contextual inputs (identity, role, patient relationship, purpose and workflow state), while security labels connect resource metadata to a wider policy framework; labels alone are not an authorization system. The Mexican NOM-004 and NOM-024 records remain separate institutional requirements to map and validate during commissioning. No certification or legal-compliance conclusion is implied.


### Initial clinical responsibility grant

A role allowed to register a patient must have both `patient.create` and the separately approved `patient.care_team.initial_intake` grant for `treatment`, plus an active workforce assignment in the selected service. The latter capability authorizes the atomic initial care-team relationship; it must not be assigned to registration clerks merely because they maintain demographic records. A role with `patient.create` but without `patient.care_team.initial_intake` receives `INITIAL_INTAKE_AUTHORITY_REQUIRED`. Registry-only administrative intake is not implemented by this clinical slice and requires a distinct non-clinical admission pathway followed by a separately authorized clinician assignment.
