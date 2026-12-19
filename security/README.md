# MEDFLOW security verification

This directory contains **synthetic-only** adversarial and bounded-load checks. The test target is created by `deployment/compose.demo.yaml` inside an isolated Docker network (`internal: true`). No hospital, external identity provider, third-party service, production host, or patient dataset is in scope.

## Automated controls

- Gitleaks scans current files and the full Git history for exposed credentials.
- CodeQL performs JavaScript/TypeScript static analysis using the `security-extended` query suite.
- OSV-Scanner checks dependency lockfiles against known vulnerability advisories.
- Trivy checks source/configuration files and the exact built container image for vulnerabilities, secrets, misconfiguration, and license findings.
- OpenSSF Scorecard assesses repository and software-supply-chain posture.
- ZAP performs an active scan only against the ephemeral synthetic demo service on its isolated internal Docker network.
- k6 runs a bounded 20-virtual-user ramp/burst and checks availability, latency and the synthetic/institutional boundary.
- `adversarial-smoke.mjs` verifies request-size limits, malformed JSON rejection, method restrictions, security headers, path traversal handling, and that the synthetic runtime cannot expose institutional APIs even when a demo role header is supplied.

## Run locally

Requirements: Docker Engine with Compose v2, Node.js 22+, and internet access only for pulling the versioned scanner images and build dependencies.

```bash
docker pull zaproxy/zap-stable:2.17.1
docker pull grafana/k6:1.8.2
docker compose -p medflow-security -f deployment/compose.demo.yaml up --build -d
docker network inspect medflow-security_isolated-demo --format '{{.Internal}}'
```

The network inspection must print `true`. The demo has no host-published port. Run the adversarial smoke checks, ZAP and k6 only as containers attached to that internal network. Never replace the target with a hospital, public hostname, or production address.

## Safety and interpretation

- These are CI controls, not a certification, independent penetration test, or proof of absence of vulnerabilities.
- The ZAP active scan generates attack-shaped requests. It must remain pointed at the local synthetic demo container only.
- The k6 scenario is a bounded resilience probe (maximum 20 virtual users), not a denial-of-service test.
- Reports and test records must not contain PHI, credentials, bearer tokens, database URLs, private keys, or institutional hostnames.
- A finding must be triaged, corrected and regression-tested; do not silence it with an ignore rule without a documented owner, justification and expiry.
- A production or hospital assessment requires separate written authorization, an agreed scope, maintenance window, rollback plan, monitoring contact and hospital security approval.
