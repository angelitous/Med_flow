# MEDFLOW deployment assets

## Synthetic demonstration

The presentation stack is local-only and uses a dedicated PostgreSQL volume for the synthetic operations workspace. It is not an institutional installation and must never receive real patient data.

**Windows (PowerShell):**

```powershell
powershell -ExecutionPolicy Bypass -File .\deployment\start-demo.ps1
```

**Linux/macOS:**

```bash
cp deployment/demo.env.example deployment/demo.env
# Replace both example values with different random 64-character hex secrets.
docker compose --project-name medflow-demo --env-file deployment/demo.env -f deployment/compose.demo.yaml up --build -d
```

Open:
- `http://127.0.0.1:4173/` — command center with persisted task queue and PostgreSQL-backed operational census.
- `http://127.0.0.1:4173/synthetic-operations.html` — PostgreSQL-backed patient journey, transfer, discharge, bed census and Workforce demo.
- `http://127.0.0.1:4173/synthetic-hospital.html` — spatial campus explorer and discrete-event scenario simulator.

Check the running stack with `npm run medflow:demo:smoke`. Stop it with `powershell -ExecutionPolicy Bypass -File .\deployment\stop-demo.ps1` on Windows or `docker compose --project-name medflow-demo --env-file deployment/demo.env -f deployment/compose.demo.yaml down` elsewhere. `down` intentionally preserves the named PostgreSQL volume; do not add `--volumes` unless you intentionally want to erase the synthetic demo database.

The application attaches to a private internal network for PostgreSQL access and a separate loopback-published bridge for the browser. The bridge disables IP masquerading and inter-container communication; only `127.0.0.1:4173` is published. PostgreSQL and the migration job are never attached to the published bridge. This preserves the host presentation path without granting the demo containers general Internet egress.

The main command center and spatial simulator retain explicitly labeled volatile sample areas; the patient journey, bed census, Workforce projection and task workflow are persisted in the isolated `synthetic_demo` PostgreSQL schema. Task state transitions are versioned and idempotent, and task history is append-only. The synthetic/Core and institutional boundaries remain separate.

## Institutional on-premises reference deployment

The institutional stack is separate:

    cp deployment/onprem.env.example deployment/onprem.env
    # Edit onprem.env and configure institution-managed secret files.
    docker compose --env-file deployment/onprem.env -f deployment/compose.onprem.yaml config --quiet

It requires a pre-created external hospital backend network, institution-managed PostgreSQL roles, OIDC, protected secrets and host data/backup directories. The app is not exposed beyond loopback; place an institution-managed HTTPS reverse proxy in front.

For the optional institution HR connector, create the protected SCIM registry file referenced by `MEDFLOW_SCIM_CONNECTORS_SECRET_FILE`. Use an empty `{"version":1,"connectors":[]}` registry to leave SCIM disabled. For connector provisioning, supported SCIM attributes, joiner/mover/leaver controls and IAM review requirements, see [HR / SCIM Workforce Lifecycle](../docs/runbooks/scim-workforce-lifecycle-onboarding.md).

Build an image and npm SBOM:

    npm run medflow:release:build

Run migrations with the separate maintenance role:

    docker compose --env-file deployment/onprem.env -f deployment/compose.onprem.yaml --profile maintenance run --rm medflow-migrate

Start the service:

    docker compose --env-file deployment/onprem.env -f deployment/compose.onprem.yaml up -d medflow

Run commissioning preflight:

    docker compose --env-file deployment/onprem.env -f deployment/compose.onprem.yaml --profile maintenance run --rm medflow-preflight

## Backup, restore and release

See [On-Premises Installation, Update and Recovery](../docs/runbooks/onprem-install-upgrade-and-recovery.md).

The PostgreSQL backup job uses a libpq service file and age encryption. It excludes media objects and institution-controlled KMS/HSM keys. A PostgreSQL restore drill is required before upgrade, but it is not a full platform disaster-recovery test.

## Deployment security boundary

- Institutional runtime fails closed without PostgreSQL, OIDC and the identity HMAC keyring.
- Synthetic demo APIs and generic demo pages are inaccessible in institutional mode.
- The demo Compose file must never be reused for hospital deployment.
- Host reverse proxy, HTTPS, firewall, database roles, storage replication, HSM/KMS, monitoring and clinical/regulatory approval remain institution-controlled.
- This reference configuration is not a certified or validated hospital installation.

## Optional partner sandbox worker

The partner pull worker is deliberately not included in the default `up -d medflow` command. Start it only after the institution has provisioned its service principal, permissions, partner certificate material and reviewed crosswalk adapter:

    docker compose --env-file deployment/onprem.env -f deployment/compose.onprem.yaml --profile partner-worker up -d medflow-partner-worker

The worker has its own process, readiness probe and 90-second shutdown grace period. It reads the short-lived OIDC access token from `MEDFLOW_PARTNER_WORKER_CREDENTIAL_HOST_DIR/access-token` on each cycle; a host secret agent can rotate this file atomically without placing token contents in the environment file. The token file must be a regular, owner-only file (mode 0400).

### Required institution-managed mounts

- `MEDFLOW_PARTNER_MTLS_SECRET_HOST_DIR`: read-only directory containing one credential directory for each approved connector reference. For the synthetic example `vault://medflow/partners/synthetic-his/client-certificate`, mount:
  - `medflow/partners/synthetic-his/client-certificate/client-cert.pem`
  - `medflow/partners/synthetic-his/client-certificate/client-key.pem` (mode 0400; no group/other access)
  - `medflow/partners/synthetic-his/client-certificate/server-ca.pem`
- `MEDFLOW_PARTNER_WORKER_CREDENTIAL_HOST_DIR`: read-only directory containing the short-lived `access-token` file.
- `MEDFLOW_PARTNER_WORKER_MODULE_HOST_DIR`: read-only directory containing an institution-reviewed `ports.mjs` module.

The `ports.mjs` module must export `createPartnerSandboxPorts({ pool, env, scopes })` and return:
`resourceReferenceStore.resolve({ tenantId, facilityId, connectorId, sourceReferenceDigest, protectedReferenceRef })`,
`resolveEncounter({ tenantId, facilityId, partnerId, resourceId, subjectReference })`, and
`resolveLocation({ tenantId, facilityId, partnerId, locationReference })`.
It is trusted executable institution code. It must resolve external identifiers only from protected reference custody, enforce the supplied tenant/facility scope for every crosswalk, and return MEDFLOW internal UUIDs only after operator-approved matching. Do not place raw patient identifiers, tokens or private keys in this module or its logs.

### Network and identity prerequisites

The OIDC token must be an access token accepted by MEDFLOW's configured issuer/audience/JWKS verifier and identify an active MEDFLOW service principal. That principal needs the `integration.partner.sandbox.process` grant for every exact facility in `MEDFLOW_PARTNER_WORKER_SCOPES_JSON`. Scopes are explicit and processed sequentially; the worker does not enumerate all tenants.

The transport performs a real client-certificate TLS handshake and verifies the server certificate chain against the mounted CA bundle plus the configured DNS hostname. The host firewall and hospital network must still restrict egress to the approved partner FHIR hosts and identity/JWKS endpoints, protect DNS resolution against rebinding, and block cloud metadata/private destinations not intentionally approved. Do not expose the worker health port outside the container.

No worker should be enabled until the partner's implementation guide, authority mapping, crosswalks, token rotation process, certificate lifecycle, outage policy, audit/retention requirements and security/privacy/clinical approvals have been reviewed. The synthetic profile remains inbound-only and shadow-only.
