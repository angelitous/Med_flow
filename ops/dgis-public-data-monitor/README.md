# MEDFLOW DGIS public-source monitor

This is an isolated Cloudflare Worker subproject. It is not the MEDFLOW clinical Core and does not run a data importer.

## Purpose

The Worker runs monthly and monitors:

1. The official DGIS open-data index for the two pinned 2025 resource ZIP links.
2. The separate SINAISCAP public dashboard as a secondary reference, while explicitly recording its displayed estimate cutoff.

It logs a structured JSON report to Cloudflare Workers observability. It does not download ZIP files, retain source rows, update the source registry, or import data.

## Schedule

Cron: `23 13 1 * *` (07:23, America/Mexico_City; Cloudflare Cron runs in UTC).

## Safety

- TLS certificate and hostname verification remain enabled using the Worker's normal fetch implementation.
- Redirects are followed only when they stay on the exact approved HTTPS hostname.
- DGIS source links are checked against both exact filenames and pinned release URLs.
- Any transport failure, missing link, ambiguous link, release change, or external redirect is recorded as review-required.
- A SINAISCAP summary is never accepted as a replacement for the DGIS 2025 packages.
- No credentials or bindings are required.
- No raw clinical data or PHI are processed.
- No institutional or clinical Core write-back occurs.

## Deployment status

<badge-not-rendered>

The Worker is deployed in the connected Cloudflare account as `medflow-dgis-source-monitor`.

- Cloudflare deployment ID: `392f99891446466b9aa2ad151a343ec3`
- Cron schedule verified through the Cloudflare API: `23 13 1 * *`
- Time: 07:23 on the first day of each month in `America/Mexico_City` (Cloudflare Cron expressions are UTC).
- Persistent invocation logs: enabled.
- First scheduled run after deployment: 2027-02-01 at 07:23 Mexico City time.

The current deployment was uploaded from this tracked `worker.js` source. Future source changes must be explicitly redeployed; this GitHub workflow does not deploy Worker code automatically.

The Worker is intentionally a monitor only. The separate GitHub Actions workflow in `.github/workflows/dgis-resource-package-refresh.yml` remains responsible for eventual ZIP acquisition and package inspection after DGIS transport is verifiably trusted.

## Tests

From the repository root:

```bash
node --test ops/dgis-public-data-monitor/worker.test.js
```
