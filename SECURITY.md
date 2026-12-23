# Security Policy

MEDFLOW processes workflows intended for healthcare institutions. Security reports must never contain patient information.

## Reporting a vulnerability

Use GitHub's private vulnerability reporting / Security Advisories feature for this repository. Do not publish exploit details in an issue or pull request before maintainers have assessed the report.

Do not include PHI, credentials, access tokens, database connection strings, encryption keys or production hostnames. Provide a minimal reproducible example using synthetic data.

## Supported scope

The supported scope is the MEDFLOW source repository, release artifacts produced from it, and a test environment explicitly owned and authorized by the reporter. Do not test hospital networks, identity providers, HIS/LIS/RIS/PACS services, third-party services or production patient environments without separate written authorization.

## Response expectations

Reports are triaged by severity, exploitability, affected trust boundary, data exposure and availability impact. A fix should include a regression test, a forward-compatible migration if needed and a release note. A patch is not verified until relevant CI checks pass.
