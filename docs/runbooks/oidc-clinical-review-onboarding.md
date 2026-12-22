# MEDFLOW — Institutional OIDC onboarding for clinical review

**Status:** deployment runbook for the CL-03 draft workspace. No institution IdP or role grants are provisioned by this repository.
**Scope:** `/core/clinical-review.html`, Core v1 clinical assessment/feedback/outcome routes, and the server-side OIDC bearer-token verifier.

## 1. Register the browser client

The clinical-review workspace uses Authorization Code + PKCE (S256), with a dedicated callback path and a separate browser storage namespace.

Register this exact redirect URI with the institution's identity provider:

`https://<medflow-origin>/core/clinical-review.html`

Register the MEDFLOW origin as an allowed web origin. The client must be a public SPA client; no client secret is used or shipped to the browser. Permit the browser to POST to the token endpoint with `Content-Type: application/x-www-form-urlencoded` from the MEDFLOW origin.

The workspace reuses the base browser OIDC client ID unless a dedicated one is configured. A dedicated client is recommended for operational separation.

## 2. Configure on-prem environment

Set the issuer, audience, JWKS, authorization and token endpoints from the institution's trusted OIDC discovery metadata. The clinical-review callback settings are:

```dotenv
MEDFLOW_OIDC_CLINICAL_CLIENT_ID=medflow-clinical-browser
MEDFLOW_OIDC_CLINICAL_REDIRECT_URI=https://<medflow-origin>/core/clinical-review.html
```

The repository's `deployment/onprem.env.example` includes these variables. If they are omitted, the clinical route derives the callback URI from the base MEDFLOW origin and reuses `MEDFLOW_OIDC_CLIENT_ID`; the IdP must still register the exact clinical callback URI. A provider must never wildcard arbitrary callback hosts or paths.

The server exposes the public browser configuration at `GET /core/clinical-review/config` only in institutional runtime. It does not return secrets. The clinical page itself is in the institutional static-asset allowlist; the DEMO runtime does not expose this route.

## 3. Provision the minimum MEDFLOW permissions

A successful OIDC login proves identity only. It does not grant clinical access.

Provision the verified `(issuer, subject)` in `identity.principals`, active tenant and facility memberships, an approved role binding, per-purpose role-permission grants, and the active patient-access scope required by the encounter.

The initial physician review workspace needs these treatment-purpose permissions:

- `encounter.read` — list only encounters visible within the selected institution, facility and patient-access scope.
- `clinical.intelligence.assessment.read` — load an authorized assessment and feedback timeline.
- `clinical.intelligence.hypothesis.feedback` — record a physician's hypothesis-level decision.
- `clinical.outcome.read` — read a reconciled outcome.
- `clinical.outcome.reconcile` — append an outcome reconciliation/amendment.

The Core verifies each permission for every request. PostgreSQL RLS independently constrains tenant, facility, purpose and patient scope. Do not grant quality/research permissions merely to make the treatment workspace work; secondary data use is a separate purpose-bound workflow.

## 4. Initial operational workflow

1. Deploy MEDFLOW behind institutional TLS and configure server-side OIDC/JWKS variables and database secret files.
2. Register the exact callback and allowed origin at the IdP.
3. Provision a synthetic clinician identity and the minimum treatment grants/scopes.
4. Open `/core/clinical-review.html`, authenticate, and enter the assigned tenant/facility UUIDs.
5. Open the authorized encounter worklist. The Core returns only encounters visible in the selected context, including the current ADT `record_version`.
6. Select an encounter to load its existing assessment list and latest outcome. Open an assessment from that list; an assessment must already have been created by an authorized service and linked to the encounter.
7. Review each hypothesis and record a reason code, rationale and opaque evidence reference. The page sends the expected hypothesis-set version; stale submissions return a conflict.
8. Reconcile an encounter against its signed discharge-document reference. The current ADT version is populated from the selected worklist record; the clinician supplies the expected outcome version. First reconciliation uses outcome version 0; amendments use the latest version returned by the Core. A 409 requires refreshing the encounter/outcome before retrying.
9. Review the persisted outcome reference and version. Corrections append linked versions; they do not overwrite signed source documents.

## 5. Current limitations

This is an initial review UI, not a complete encounter worklist. The clinician must obtain the assessment UUID, encounter UUID and current ADT version from an authorized upstream workflow. Patient/encounter search, automatic handoff of worklist references, and a document picker are not implemented yet.

The page does not generate diagnoses, prescriptions or model hypotheses. It displays existing versioned assessment records and records physician feedback. It does not include dataset extraction, model training, recalibration, deployment, or online learning.

## 6. Verification and release boundary

Run:

```bash
npm ci
npm test
npm run simulation:core
```

CI exercises the OIDC callback path and storage namespace, the real Core API router against disposable PostgreSQL, RLS/purpose isolation, idempotency, stale-version conflicts, audit and outbox writes. A known institutional-profile 401 test failure exists on the base branch; it must be tracked separately and must not be suppressed to obtain a green run.

Before real patient use, the institution must complete its own security/privacy/legal approval, professional privilege mapping, threat model, audit monitoring, backup/restore test, workflow usability review, clinical safety analysis, and prospective validation for the declared intended use. Passing software tests is not clinical validation or regulatory clearance.
