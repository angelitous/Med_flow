# MEDFLOW — Repeatable On-Premises Installation, Update and Recovery

**Target:** second hospital installation without a product source fork.  
**Status:** reference engineering procedure; not a validated hospital deployment.  
**Required operator:** hospital infrastructure, database and security teams.

## 1. Deployment model

The same MEDFLOW release image is configured for each institution through environment-specific settings, institution-managed secrets, database roles, identity-provider settings, network policy and an immutable institutional profile. Do not edit source code for hospital-specific departments, role grants, endpoints or workflows. If a requirement cannot be expressed through a versioned contract or adapter, treat it as a product gap and extend the shared product with a reviewed backward-compatible change.

The synthetic demonstration and institutional runtime are separate. Never run the demo alongside a clinical database. The on-prem Compose file is a reference topology, not a certified installation package.

## 2. Host prerequisites

- Linux host on supported x64 or arm64 architecture; Node 22 is the current container baseline.
- Docker Engine and Compose plugin, configured by hospital IT.
- PostgreSQL 16 or later on a hospital-controlled backend network.
- Hospital-controlled reverse proxy with HTTPS, trusted certificates, appropriate request limits and exact OIDC redirect URIs.
- Institutional OIDC issuer, audience, JWKS, browser client and setup client. MFA and account lifecycle policies remain the institution's responsibility.
- Distinct application and migration PostgreSQL roles; the application login must not be superuser or BYPASSRLS.
- Hospital-managed key custody for identity HMAC material. Historical key versions must remain recoverable for the full retention period.
- Separate data and backup filesystems or failure domains. The backup destination must be off-host or replicated according to institutional policy.
- Protected secret files; never put secrets in environment files, shell history, tickets or Git.

## 3. Prepare host directories and Docker network

Create the data path, backup path and backend network using hospital infrastructure procedures. Ensure data and backup are on separate failure domains. Do not use example paths without capacity, access-control and retention review.

The app container runs as UID/GID 1000 and needs appropriate ownership on the data path. The short-lived preflight container also needs write access to both declared paths to perform a temporary readiness probe. No always-running MEDFLOW service mounts the backup directory.

Create the externally managed network and restrict it to approved PostgreSQL and identity endpoints. Compose does not create host firewall policy.

## 4. Configure secrets

Copy deployment/onprem.env.example to deployment/onprem.env and replace every example. The populated file is not tracked.

Create protected files referenced by:
- MEDFLOW_DATABASE_URL_SECRET_FILE: application-only PostgreSQL URL.
- MEDFLOW_MIGRATION_DATABASE_URL_SECRET_FILE: separate migration-owner URL.
- MEDFLOW_IDENTITY_HMAC_KEYS_SECRET_FILE: JSON object mapping each active/retained version ID to a 32-byte hexadecimal HMAC secret.
- MEDFLOW_IDENTITY_HMAC_ACTIVE_KEY_VERSION: non-secret ID of the active key (for example, v1); the corresponding secret must exist in the keyring file.
- MEDFLOW_OIDC_AUTHORIZATION_ENDPOINT and MEDFLOW_OIDC_TOKEN_ENDPOINT: exact institutional OAuth endpoints, alongside issuer, audience and JWKS URL.

Set owner and permissions so only the MEDFLOW runtime identity or designated maintenance operator can read each file (recommended Linux baseline: mode 0400 or 0440 with controlled owner/group). Do not put secret contents in onprem.env.

Database URLs are read from Docker secret mounts at runtime, not command-line arguments. The migration job receives only the migration URL; the web process receives only the runtime URL.

## 5. Build and transfer a release

On a controlled build host, check out an approved commit and install dependencies from package-lock.json. The release command requires a clean working tree:

    npm run medflow:release:build

It builds an image tagged with the full Git commit SHA, exports the image tarball, emits an npm CycloneDX SBOM and creates SHA-256 checksums. Transfer the image tarball, checksum, SBOM and source commit through the institution-approved artifact channel.

On the receiving host, verify the checksum before loading:

    sha256sum --check medflow-<commit>.tar.sha256
    docker load --input medflow-<commit>.tar

Before production, an institutional release authority must verify/sign the artifact; image signing and provenance verification are not automated by this repository.

The current builder uses a Node 22 Debian slim tag; the base image is not pinned by immutable digest. The npm SBOM covers application dependencies, not base-image OS packages.

## 6. Install the first or second hospital

The Compose file requires a pre-created external network, institutional OIDC settings, host paths and the full image SHA. The same release is used for the second hospital; only external configuration and institution-managed data/keys differ.

1. Create the institution database, roles, grants and network policy from the database runbook. Never run migrations as the application role.
2. For the PISET bed-capacity projection, have the DBA run `db/roles/003_medflow_piset_aggregator_role.sql` before migrations. It creates a NOLOGIN/NOSUPERUSER/NOBYPASSRLS owner role. Never grant it to `medflow_app` or the application login.
3. Temporarily grant `medflow_piset_aggregator` to the migration login so it can become the owner of the aggregate function during migration 0023:

       GRANT medflow_piset_aggregator TO <migration_login>;

4. Validate configuration and image availability:

       docker compose --env-file deployment/onprem.env -f deployment/compose.onprem.yaml config --quiet
       docker image inspect medflow:<full-commit-sha>

5. Apply versioned migrations with the separate maintenance role:

       docker compose --env-file deployment/onprem.env -f deployment/compose.onprem.yaml --profile maintenance run --rm medflow-migrate

Immediately after migration succeeds, revoke the temporary membership:

       REVOKE medflow_piset_aggregator FROM <migration_login>;

6. Start the institutional service:

       docker compose --env-file deployment/onprem.env -f deployment/compose.onprem.yaml up -d medflow

7. Run commissioning preflight as a short-lived maintenance service:

       docker compose --env-file deployment/onprem.env -f deployment/compose.onprem.yaml --profile maintenance run --rm medflow-preflight

8. Configure the hospital reverse proxy using [the Nginx HTTP-context and server examples](../../deployment/nginx/README.md), terminate institution-managed HTTPS, enforce the documented HSTS/rate-limit policy, and proxy only approved Core paths to 127.0.0.1:4173. Register exact callback URLs for /core/identity-review.html and /core/institution-setup.html.

9. Complete tenant/facility, permissions, break-glass, audit, identity, integration and downtime acceptance with the hospital. The health endpoint is process liveness only, not proof of service readiness or clinical safety.

## 7. Encrypted PostgreSQL backup

The host backup operator must install PostgreSQL client tools and age, configure a protected libpq service file and password file, and set PGSERVICEFILE / PGPASSFILE. Use a named service; do not place a database password in a command-line argument.

Set MEDFLOW_BACKUP_DIR, MEDFLOW_BACKUP_AGE_RECIPIENT (age public recipient) and MEDFLOW_BACKUP_PGSERVICE (libpq service name), then run:

    npm run medflow:backup

The script creates a custom-format pg_dump, encrypts the stream with age, writes a SHA-256 sidecar and a non-PHI manifest, and does not automatically prune older backups. Retention and off-host replication are governed by hospital storage policy.

This is a PostgreSQL-only backup. It does not include filesystem media objects, institution-managed KMS/HSM keys, external systems or reverse-proxy/host configuration.

## 8. Restore drill (mandatory before upgrades)

Create a separate, empty PostgreSQL database whose name ends in _restore_drill. Configure a dedicated libpq service for this isolated target. Provide an age identity file through the institution's controlled recovery procedure.

Set MEDFLOW_RESTORE_BACKUP_FILE, MEDFLOW_BACKUP_AGE_IDENTITY_FILE, MEDFLOW_RESTORE_TARGET_PGSERVICE and MEDFLOW_RESTORE_DRILL_REPORT, then run:

    npm run medflow:restore-drill

The script verifies the backup checksum, decrypts the dump, refuses any target database without the required suffix or containing user objects, restores transactionally, verifies migration history and forced RLS on four critical tables, and writes a report tied to the exact backup digest.

This is not full MEDFLOW recovery because media objects and HSM/KMS key restoration are out of scope. A complete recovery package must be validated before production clinical use.

## 9. Upgrade procedure

Before upgrade:
- approve a release and verify its image checksum/signature;
- take a new encrypted PostgreSQL backup;
- run a successful restore drill for that exact backup;
- review migration compatibility and schedule a maintenance window;
- retain the previous image and required encryption keys.

Set MEDFLOW_RELEASE_ID to the new full SHA, MEDFLOW_UPGRADE_BACKUP_FILE to the verified backup and MEDFLOW_RESTORE_DRILL_REPORT to the successful report for that digest. Run:

    npm run medflow:release:upgrade

The script verifies the report and backup digest, validates Compose configuration, runs forward migrations with the maintenance login, updates the app image and waits for the health check and technical preflight. It does not automatically reverse schema migrations.

## 10. Rollback and disaster recovery

Application binary rollback is available only when the prior binary is compatible with the upgraded database:

    PREVIOUS_RELEASE_ID=<previous-full-sha> npm run medflow:release:rollback

The script does not reverse SQL migrations and does not restore a database. If the previous binary is incompatible, restore the pre-upgrade backup to a new isolated database, validate it and perform an institution-approved cutover. Never overwrite the production database as an automated rollback.

A full disaster-recovery exercise must additionally restore media ciphertext, confirm the institution's historical KMS/HSM keys, restore host/reverse-proxy/network configuration, and verify OIDC, audit, outbox/inbox, worker resumption and data reconciliation. These steps are not automated here.

## 11. Operate hospital two without a fork

Institution-specific variation belongs in:
- institution profile JSON schema and immutable revisions;
- institution-granted role/permission policies;
- approved integration endpoint references and adapter configuration;
- institution-controlled identity, keys, backup policy and network policy;
- versioned feature/module configuration after compatibility validation.

Do not create a hospital-specific application branch or schema migration. A feature needed by multiple institutions belongs in the shared product through a reviewed PR, contract versioning, migration compatibility plan and automated tests. Customer-specific secrets, data, configuration and branding must never be committed to the product repository.

## 12. Go-live blockers

Do not interpret this reference package as authorization to enter patient data. Before live go-live, MEDFLOW still requires:
- actual second-hospital installation and acceptance, measured downtime/RPO/RTO and successful full-system restore;
- media-store integration and KMS/HSM backup/key-recovery tests;
- independent authorized penetration test and vulnerability remediation;
- signed images, verified provenance, immutable base-image pin and complete OS SBOM;
- verified reverse-proxy TLS, MFA, external headers, firewall/egress policy and host hardening;
- access review, break-glass, revocation, audit retention and tenant-isolation test;
- integration conformance/reconciliation and clinical/human-factors validation;
- institutional privacy, legal/regulatory and procurement approval.
