# MEDFLOW deployment assets

## Synthetic demonstration

The synthetic demo stack is for local demonstration only:

    docker compose -f deployment/compose.demo.yaml up --build -d

The demo binds to host loopback, has no PostgreSQL or institutional identity provider and runs with explicit demo runtime mode. Do not expose it to a hospital network or enter patient data.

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
