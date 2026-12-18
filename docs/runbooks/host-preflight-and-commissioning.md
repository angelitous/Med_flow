# MEDFLOW — Host Preflight and Commissioning Runbook

**Commands:** npm run medflow:preflight and npm run medflow:preflight:production  
**Status:** read-only technical preflight; it is not a full production commissioning or approval process.

## 1. Purpose and safe behavior

Host preflight checks host facts, selected environment configuration, designated data/backup directories and (when explicitly requested) the live PostgreSQL runtime role. It does not:
- run migrations or create database roles;
- change firewall, DNS, routes or host services;
- scan the network or probe unapproved partner systems;
- create users, grant permissions or configure OIDC;
- activate modules, workflows or external integrations;
- create, read, modify or export patient records;
- make backup snapshots or prove recoverability.

It does not print database URLs, credentials, HMAC keys, access tokens or secret values. Never paste raw environment files into issue trackers or support tickets.

## 2. Run technical preflight

Developer / sandbox mode:

    npm run medflow:preflight

Machine-readable report:

    node scripts/host-preflight.js --json

The report uses blocked, conditional or technical_checks_passed. The last status means only that these technical checks passed; it is not production-ready.

## 3. Designated host configuration

For a production commissioning attempt, explicitly supply these settings through the approved institution secret/configuration mechanism:

- MEDFLOW_DATABASE_URL — PostgreSQL connection for the application runtime role.
- MEDFLOW_OIDC_ISSUER, MEDFLOW_OIDC_AUDIENCE, MEDFLOW_OIDC_JWKS_URL — institutional identity verifier configuration.
- MEDFLOW_IDENTITY_HMAC_KEYS_JSON, MEDFLOW_IDENTITY_HMAC_ACTIVE_KEY_VERSION — versioned identifier-tokenization keyring.
- MEDFLOW_DATA_DIR — operator-designated local data path.
- MEDFLOW_BACKUP_DIR — operator-designated backup path.
- MEDFLOW_PREFLIGHT_MIN_FREE_GB — optional free-space warning threshold; default 10 GiB.

The directory variables are host readiness declarations, not proof that every MEDFLOW storage adapter is wired to them or that the backup system is working. The current application does not automatically configure an object store or backup agent from these paths.

## 4. Production-mode preflight

    npm run medflow:preflight:production

This requires production configuration and attempts a live PostgreSQL connection using MEDFLOW_DATABASE_URL. It verifies:
- PostgreSQL 16 or newer;
- current runtime login is neither superuser nor BYPASSRLS;
- runtime login inherits medflow_app;
- patient_administration.patients, organization.institution_profiles, organization.institution_profile_revisions and audit.access_events exist with RLS enabled and FORCE RLS enabled.

The connection is a read-only technical check. Do not pass the migration-owner URL as the app runtime URL.

## 5. Preflight interpretation

- blocked: resolve the failed control before proceeding.
- conditional: at least one warning exists; document risk owner and compensating action.
- technical_checks_passed: the limited checks passed; commissioning gates remain.

Warnings include provisional CPU, memory and disk planning thresholds. They are not validated performance or capacity requirements.

## 6. Remaining commissioning gates

The following are still separate mandatory deliverables:
1. Signed artifact / image provenance and SBOM review.
2. Institution-approved topology, DNS, time synchronization, firewall and TLS trust.
3. Database migration audit, privilege inventory, encrypted backup and actual restore drill.
4. Institution-controlled object store, keys, malware scanning and retention configuration.
5. OIDC / MFA, user and service lifecycle, break-glass and revocation tests.
6. Data-flow / privacy / legal / regulatory applicability sign-off.
7. Interface contracts and partner acceptance tests; FHIR CapabilityStatement discovery alone is insufficient.
8. Downtime, queue saturation, incident response, data reconciliation, export and exit test.
9. Clinical, human-factors and user acceptance for each intended workflow.
10. Written institution authorization and named accountable operators.

Production activation of an institutional profile is intentionally blocked in the profile registry until the commissioning package is completed in a later increment.

## 7. Authenticated Setup Wizard preflight

The Setup Wizard provides a read-only report at `GET /core/v1/commissioning/preflight`. The calling actor must have the institution-granted `organization.commissioning.read` permission for the selected tenant and facility, with purpose `operations`.

The permission is provisioned through the institution's role-permission grant process; the wizard does not grant it. The Core re-resolves identity and authorization, checks the runtime database role and forced RLS, then appends an access event with resource type `commissioning_preflight`. The response includes the report, authorization scope and audit correlation ID.

An unavailable permission results in 403. Do not work around it with a demo role, direct database login or an untracked host command. Host administrators can still use the CLI when permitted by their local operational procedures.

This report is a point-in-time technical preflight, not a commissioning approval. It does not include raw secrets or patient information.
