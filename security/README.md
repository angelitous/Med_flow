# MEDFLOW security verification

This directory contains **synthetic-only** adversarial and bounded-load checks. The test target is created by `deployment/compose.demo.yaml` inside an isolated Docker network (`internal: true`). No hospital, external identity provider, third-party service, production host, or patient dataset is in scope.

## Automated controls

- Gitleaks scans current files and the full Git history for exposed credentials.
- CodeQL performs JavaScript/TypeScript static analysis using the `security-extended` query suite.
- OSV-Scanner checks dependency lockfiles against known vulnerability advisories.
- Trivy scans repository configuration and the exact built Distroless runtime image for vulnerabilities and misconfiguration. The runtime image uses the official Node 22 / Debian 13 nonroot variant; Gitleaks is the dedicated source/history secret scanner.
- OpenSSF Scorecard assesses repository and software-supply-chain posture.
- Biome linting intentionally retains control-character validation regexes in healthcare identifiers and OIDC configuration; its single `noControlCharactersInRegex` heuristic is disabled because those ranges are deliberate input-boundary controls. Other recommended rules remain active.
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
docker run --rm --network medflow-security_isolated-demo -e MEDFLOW_TEST_HOST=medflow-demo -e MEDFLOW_TEST_PORT=4173 -v "$PWD/security/adversarial-smoke.mjs:/tmp/adversarial-smoke.mjs:ro" --entrypoint node medflow:synthetic-demo /tmp/adversarial-smoke.mjs
```

The network inspection must print `true`. The demo has no host-published port. Run the adversarial smoke checks, ZAP and k6 only as containers attached to that internal network. Stop it with `docker compose -p medflow-security -f deployment/compose.demo.yaml down --volumes --remove-orphans`. Never replace the target with a hospital, public hostname, or production address.

## Safety and interpretation

- These are CI controls, not a certification, independent penetration test, or proof of absence of vulnerabilities.
- The ZAP active scan generates attack-shaped requests. It must remain pointed at the local synthetic demo container only.
- The k6 scenario is a bounded resilience probe (maximum 20 virtual users), not a denial-of-service test.
- Reports and test records must not contain PHI, credentials, bearer tokens, database URLs, private keys, or institutional hostnames.
- A finding must be triaged, corrected and regression-tested; do not silence it with an ignore rule without a documented owner, justification and expiry.
- A production or hospital assessment requires separate written authorization, an agreed scope, maintenance window, rollback plan, monitoring contact and hospital security approval.


## Model inference capacity lab

A separate local-only inference saturation harness is documented in docs/engineering/ai-inference-capacity-validation.md. It calls an OpenAI-compatible local model endpoint directly; it does not test the MEDFLOW AI Gateway, which is not yet implemented, and it does not establish model quality or clinical safety. It is a manually invoked lab exercise, excluded from routine CI, and must run only against an institution-controlled inference service on a private isolated network.
