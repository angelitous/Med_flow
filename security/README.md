# MEDFLOW security verification

This directory contains **synthetic-only** adversarial and bounded-load checks. The test target is created by `deployment/compose.demo.yaml` inside an isolated Docker network (`internal: true`). No hospital, external identity provider, third-party service, production host, or patient dataset is in scope.

## Automated controls

- Gitleaks scans current files and the full Git history for exposed credentials.
- CodeQL performs JavaScript/TypeScript static analysis using the `security-extended` query suite.
- OSV-Scanner checks dependency lockfiles against known vulnerability advisories.
- Trivy scans repository configuration and the exact built Distroless runtime image for vulnerabilities and misconfiguration. The runtime image uses the official Node 22 / Debian 13 nonroot variant; Gitleaks is the dedicated source/history secret scanner. The container gate also builds a separate, non-shipped audit target against the exact runtime root filesystem and checks that the only locale selecting CP1255 (`yi_US`) cannot be resolved. A narrowly scoped OpenVEX statement covers only the exact `libc6` PURL/version after the probe passes; the SBOM-to-VEX binding is checked in CI. This is not a global CVE ignore. If the locale becomes available or the package version changes, the gate fails and the VEX must be re-reviewed.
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


## CVE-2026-146838: runtime locale reachability

The Debian tracker reports the glibc issue as affecting the CP1255 character set, which is only used by the `yi_US` locale; Debian currently records the Trixie package as vulnerable/no DSA rather than claiming a package fix. MEDFLOW does not replace this with a package-version assumption.

The shipped Node 22 Distroless Debian 13 image is built without the optional locale data package. CI builds a separate audit stage derived from the same runtime stage and runs `security/glibc-locale-probe.c`, which calls glibc `newlocale(LC_CTYPE_MASK, ...)` for `yi_US` and CP1255 aliases. It fails if any candidate resolves with CP1255. The probe binary exists only in the audit target and is not copied into the release image.

After the runtime probe passes, `scripts/verify-vex-purl.mjs` verifies that the OpenVEX document names the exact `libc6` package/version found in the CycloneDX runtime SBOM. Trivy loads that VEX file for its container SARIF and blocking scans. The statement uses `vulnerable_code_not_in_execute_path` only for that exact package version and is re-evaluated whenever the base image, locale assets, mounts, package version or native dependencies change.

Do not mount host locale archives or locale-definition directories into the runtime container. If a future deployment needs additional locales, re-evaluate this VEX and the base image before release. The VEX is an evidence-backed exploitability assessment, not a claim that upstream glibc has fixed the package.
