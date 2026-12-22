# MEDFLOW deployment assets

## Local synthetic demonstration

Requirements: Docker Engine with the Compose plugin.

From the repository root:

```bash
docker compose -f deployment/compose.demo.yaml up --build -d
```

Open:

- `http://127.0.0.1:4173/`
- `http://127.0.0.1:4173/synthetic-hospital.html`

Stop:

```bash
docker compose -f deployment/compose.demo.yaml down
```

This Compose file is deliberately bound to host loopback and uses an isolated internal network. It has no PostgreSQL, institutional OIDC, production secrets, external integrations or durable application state. It is only a quick-start for the synthetic demonstration. Do not expose it to a hospital network or enter patient data.

## Validate an institution profile

```bash
npm ci
npm run medflow:bootstrap:check
```

Validate a specific non-secret profile:

```bash
node scripts/institutional-bootstrap.js check --profile /path/to/institution-profile.json
```

## Probe a registered FHIR endpoint

The profile must declare the FHIR integration with `activation: "discovery_only"`, `data_direction: "not_configured"`, and the endpoint origin in `integration_policy.allowed_fhir_origins`.

```bash
node scripts/institutional-bootstrap.js probe-fhir \
  --profile /path/to/institution-profile.json \
  --system-id HIS-01
```

The probe makes only an HTTPS GET request to the FHIR `metadata` endpoint. It does not send authorization credentials or request patient data. Network routing, DNS, TLS trust and firewall permissions must already be configured by the hospital's IT team. Never add credentials to the profile or endpoint URL.

## Production installation

No production hospital Compose file is provided in this increment. Production requires institution-managed PostgreSQL roles/migrations, OIDC, keys/secrets, object storage, network policy, backups and approved system integrations. Follow the institutional-bootstrap architecture and the PostgreSQL/IAM commissioning runbook; do not repurpose the synthetic demo profile as production configuration.

## Host commissioning preflight

Read-only technical checks:

    npm run medflow:preflight

Production-mode preflight with a live PostgreSQL role and forced-RLS check:

    npm run medflow:preflight:production

The production command requires institution-provided PostgreSQL, OIDC, identity HMAC keyring, data directory and backup directory configuration. It does not configure those dependencies or certify the host. See [Host Preflight and Commissioning](../docs/runbooks/host-preflight-and-commissioning.md).
