# MEDFLOW — Repository Hardening and Secure Release Gates

**Status:** repository inspection findings and required GitHub settings. Observed controls are separated from settings that still need administrator verification.

## 1. Snapshot findings

Repository inspected: `angelitous/Med_flow`. The active feature line used for this security change already contains:
- `SECURITY.md` with private reporting instructions and prohibited scope for unauthorized testing;
- Dependabot for npm, Docker and GitHub Actions;
- CI for tests, linting, shell and Dockerfile analysis;
- CodeQL using extended JavaScript/TypeScript queries;
- Gitleaks full-history scanning;
- npm audit, OSV-Scanner, Trivy filesystem/container scans and CycloneDX SBOM output;
- synthetic-only ZAP and bounded k6 checks against an internal Docker network;
- distroless non-root container and constrained on-prem Compose profile;
- encrypted PostgreSQL backup and isolated PostgreSQL restore drill.

These are actual controls in the inspected feature branch. They are not evidence of independent penetration testing, complete production deployment, certification or full-stack disaster recovery.

### Observed repository governance blocker

At inspection:
- default branch was `main`;
- `main` pointed to an empty Git tree;
- `main` was reported as `protected: false`;
- repository rulesets endpoint returned no rulesets;
- branch-protection API could not be read through the connected integration (permission denied).

Do not assume the default branch is protected, release-ready or representative of the working feature line. This security change is isolated on a separate branch based on the current PISET feature line; it is not merged into `main`.

Before release:
1. designate the authoritative integration/release branch;
2. restore a reviewed, complete tree to the default branch through controlled integration;
3. enable branch protection or repository rulesets on default and release branches;
4. verify settings in GitHub UI/API as repository administrator;
5. record evidence of effective settings.

## 2. Required branch and pull-request rules

For default, integration and release branches:
- require pull requests; prohibit direct pushes and force pushes;
- require at least one independent reviewer for normal changes; require two reviewers for high-risk security, identity, authorization, migrations, cryptography, clinical-record, release and deployment changes where team capacity permits;
- require CODEOWNERS review for sensitive paths once accountable reviewers/teams exist;
- require all review conversations resolved;
- require status checks: tests, schema/contract checks, CodeQL, secret scan, dependency scan, container/config scan, workflow lint, security regression and documentation gates as applicable;
- require branch to be up to date or use a merge queue;
- restrict bypass to minimal, documented emergency roles; audit every bypass;
- prohibit deletion of protected branches and rewriting published release tags;
- require signed commits or verified release tags where policy and contributor tooling support them;
- restrict who can administer Actions, secrets, deployment environments and repository settings.

Do not configure CODEOWNERS for a non-existent team or create an unreviewable single-person gate. Assign actual maintainers first.

## 3. GitHub security features to enable and verify

Repository administrators should enable/verify, where available for this public repository and plan:
- dependency graph;
- Dependabot alerts and security updates;
- secret scanning and push protection;
- private vulnerability reporting / Security Advisories;
- code scanning (CodeQL);
- dependency review on pull requests;
- Actions policy restricted to trusted/approved actions;
- artifact attestations/provenance where available;
- protected deployment environments and required approvals for production workflows.

A configuration file does not automatically enable every GitHub setting. Capture effective state from Settings → Code security and analysis, Actions policies, Branches/Rulesets and Environments. If a feature is unavailable under the plan, record the limitation and alternative.

## 4. GitHub Actions and CI security

- Set workflow permissions explicitly; default to none/read and add write permissions only to the job that needs them.
- Pin third-party actions to verified full commit SHAs. Use trusted, maintained action sources; review action code and transitive dependencies.
- Set `persist-credentials: false` on checkout unless authenticated Git operations are explicitly required.
- Set workflow/job timeouts and concurrency. Avoid broad secret inheritance.
- Never expose secrets to untrusted pull-request code; do not use `pull_request_target` to check out or execute attacker-controlled PR content.
- Separate build, test, signing and deployment identities. Use short-lived OIDC identity for cloud signing/deploy where supported rather than long-lived tokens.
- Store no patient information, credentials, private keys, database URLs or production hostnames in workflow logs/artifacts.
- Test untrusted filenames, generated reports and shell arguments; quote variables and use safe parsers.
- Restrict artifact retention and ensure artifacts do not contain PHI or secrets.

## 5. Secure build and artifact promotion

Release process must:
1. build from a protected reviewed commit in a clean, ephemeral builder;
2. lock npm dependencies and use deterministic installation;
3. pin container base images by verified immutable digest;
4. produce application and OS-package SBOMs (CycloneDX or SPDX);
5. scan dependencies, source, container layers, IaC and configuration;
6. record source SHA, builder/workflow identity, base-image digest, build timestamp and dependency inputs;
7. generate signed provenance/attestation and sign image/artifacts using an approved keyless or institution-managed signing approach;
8. verify signatures and provenance before promotion/deployment;
9. promote the exact digest tested in CI; do not rebuild for production;
10. retain scan, SBOM, signature, provenance, test and approval evidence.

Current workflow produces an npm CycloneDX SBOM, but the inspected baseline documents that image signing/attestation and immutable base-image digest pinning are not yet demonstrated. OS-package SBOM completeness must also be verified.

## 6. Vulnerability management

- Maintain software/asset inventory, including end-of-life runtimes, dependencies, Docker base images, Actions, plugins, medical-device firmware and vendor agents.
- Triage known exploited vulnerabilities first using the [CISA Known Exploited Vulnerabilities Catalog](https://www.cisa.gov/known-exploited-vulnerabilities-catalog), then severity, exploitability, exposure, asset criticality and patient-safety effect.
- Define remediation SLAs by risk and exposure in institutional policy. Scanner severity alone does not determine clinical risk.
- Every exception requires owner, rationale, compensating controls, approving authority, expiry and retest.
- Rebuild patched images and rescan; do not simply update a vulnerability suppression list.

## 7. Production security commissioning gate

Do not declare a live deployment secure until there is accepted evidence that:
- branch protections/release approvals are effective;
- no unresolved critical or exploitable high findings remain without approved risk acceptance;
- no secrets remain in current tree or relevant Git history, and leaked credentials are rotated/revoked;
- OIDC/MFA/revocation and role/tenant/facility/purpose authorization tests pass;
- RLS/FORCE RLS, encryption, key custody and audit tamper controls pass;
- external network segmentation and egress review are complete;
- on-prem host and medical-device/OT security review is complete;
- complete backup/restore includes database, media, configuration, logs/manifests and KMS/HSM key-recovery path;
- incident response and clinical downtime exercises are complete;
- independent authorized penetration-test findings are closed or formally accepted;
- load, failover, recovery and rollback tests are signed off by institutional owners.

## 8. Official references

- [GitHub security features](https://docs.github.com/en/code-security/getting-started/github-security-features)
- [GitHub repository security settings](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-security-and-analysis-settings-for-your-repository)
- [GitHub Actions secure use](https://docs.github.com/en/actions/reference/security/secure-use)
- [GitHub guidance: protect against security threats](https://docs.github.com/en/code-security/tutorials/secure-your-organization/protect-against-threats)
- [NIST SP 800-61 Rev. 3](https://csrc.nist.gov/pubs/sp/800/61/r3/final)
- [CISA Known Exploited Vulnerabilities Catalog](https://www.cisa.gov/known-exploited-vulnerabilities-catalog)
