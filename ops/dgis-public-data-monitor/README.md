# MEDFLOW DGIS public-source monitor

This is an isolated Cloudflare Worker subproject. It is not the MEDFLOW clinical Core and does not run a data importer.

## Purpose

The Worker runs monthly and monitors:

1. The official DGIS open-data index for the two pinned 2025 resource ZIP links, plus the official resource catalogue, descriptor workbook and annual CLUES 2025 registry.
2. The separate SINAISCAP public dashboard as a secondary reference, while explicitly recording its displayed estimate cutoff.

It logs a structured JSON report to Cloudflare Workers observability. It does not download ZIP files, retain source rows, update the source registry, or import data.

## Schedule

Cron: `23 13 1 * *` (07:23, America/Mexico_City; Cloudflare Cron runs in UTC).

## Safety

- TLS certificate and hostname verification remain enabled using the Worker's normal fetch implementation.
- Redirects are followed only when they stay on the exact approved HTTPS hostname.
- DGIS source links are checked against exact filenames and pinned release URLs for the sector-wide ZIP, SSA/IMSS-Bienestar ZIP, resource catalogues, resource descriptors and annual CLUES 2025 CSV.
- Any transport failure, missing link, ambiguous link, release change, or external redirect is recorded as review-required.
- A SINAISCAP summary is never accepted as a replacement for the DGIS 2025 packages.
- No credentials or bindings are required.
- No raw clinical data or PHI are processed.
- No institutional or clinical Core write-back occurs.

## Deployment status

 The Worker is deployed in the connected Cloudflare account as `medflow-dgis-source-monitor`.

- Cloudflare deployment ID: `e9eb638f6abc41b4a706f66955a624c0`
- Cron schedule verified through the Cloudflare API: `23 13 1 * *`
- Time: 07:23 on the first day of each month in `America/Mexico_City` (Cloudflare Cron expressions are UTC).
- Persistent invocation logs: enabled; query-string redaction: enabled.
- `workers.dev` public subdomain: disabled. No public diagnostic route is deployed.
- A temporary per-minute smoke-test schedule did not produce a verifiable telemetry invocation; the monthly schedule was restored. A live execution has not yet been confirmed.
- A GitHub-hosted Ubuntu 26.04 runner independently reproduced `SSL: CERTIFICATE_VERIFY_FAILED: EE certificate key too weak` for both `www.dgis.salud.gob.mx` and `dgis.salud.gob.mx` using default verified TLS.
- The same strict-TLS probe returned HTTP 200 from `sinaiscap.salud.gob.mx`; this is a separate secondary dashboard and is not accepted as a substitute for the DGIS 2025 packages.
- The DGIS acquisition workflow therefore fails closed before ZIP download and package inspection. No certificate bypass or weakened OpenSSL security level is permitted.
- First scheduled run after deployment: 2027-02-01 at 07:23 Mexico City time.

The current deployment was uploaded from this tracked `worker.js` source (Git blob `cec16cbaa36707ae02c6197c72300bc1c42553a0`). The deployed monitor now checks five DGIS links: two annual resource ZIPs, the catalogue ZIP, descriptor workbook and annual CLUES 2025 CSV. Future source changes must be explicitly redeployed; this GitHub workflow does not deploy Worker code automatically.

The official DGIS page currently lists both 2025 resource packages, the resource catalogue/descriptors, and the annual CLUES 2025 file. The page also notes that the 2025 institutional transfer resulted in 10,417 CLUES with the `IMB` acronym; treat this as a major longitudinal identity/crosswalk issue, not a simple count increase.\n\nThe Worker is intentionally a monitor only. The separate GitHub Actions workflow in `.github/workflows/dgis-resource-package-refresh.yml` remains responsible for eventual ZIP acquisition and package inspection after DGIS transport is verifiably trusted.

## Tests

From the repository root:

```bash
node --test ops/dgis-public-data-monitor/worker.test.js
```
