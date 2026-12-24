# MEDFLOW Prototype 0.1 — Security Assessment (Baseline Snapshot)

**Subject:** PR #99 candidate HEAD \`e19a073fb1c1895ef644f996b1bea692df1cdf8d\`  
**Assessment date:** 2026-12-23  
**Status:** automated engineering baseline; not a certification, legal conformity opinion or independent penetration test.

## 1. Implemented security architecture

The institutional Core uses the following implemented controls:

- OIDC access-token verification with issuer, audience, token type, key source and claim checks;
- server-side authorization context resolution for tenant, facility, purpose, permission and actor;
- PostgreSQL transaction wrapper and transaction-local security context;
- forced Row Level Security on selected critical tables and explicit policies;
- scoped idempotency and optimistic version checks in implemented command repositories;
- audit events and transactional outbox writes;
- strict request content type, body-size limits, input validation and error envelopes;
- distinct application and migration database roles;
- production/runtime policy that prevents the synthetic demo from writing to clinical Core tables.

The current demo role selector is not institutional authentication. The demo intentionally contains only fictional synthetic records and volatile in-memory state. It must not be exposed as a live hospital workspace or used with PHI.

## 2. Exact CI evidence observed

Six candidate-HEAD workflows reported success:

| Workflow | Result |
|---|---|
| Code quality | Successful |
| Security / CodeQL / dependency audit | Successful |
| Secret protection / Gitleaks | Successful |
| Supply-chain / source and container scans | Successful |
| PostgreSQL-backed test suite | Successful |
| Isolated ZAP and bounded k6 adversarial test | Successful |

Additional log observations:

- npm audit reported 0 vulnerabilities in the test workflow.
- Secret scanning workflow completed successfully.
- Trivy output includes a statement that some vulnerabilities/findings were ignored or suppressed. The relevant suppression configuration and SARIF findings must be reviewed before claiming zero high/critical findings.
- The ZAP 2.17.1 JSON artifact covers 14 endpoints and contains an empty \`site.alerts\` array. Its global insights also report 23 scanner errors, 8 warnings and 4% network failures. The CI command runs warning-tolerant mode; scanner diagnostics still require human triage.
- Adversarial boundary smoke checks passed for health headers, the institutional Core route being closed in demo mode even with a spoofed demo role, synthetic endpoint labelling, oversized body rejection, malformed JSON rejection, unsupported method rejection and path traversal response behavior.

A green workflow is evidence of the configured job completing. It is not evidence that every control in the standards below has been assessed.

## 3. Key trust boundaries and risks

| Boundary | Existing control | Residual risk |
|---|---|---|
| Synthetic demo vs clinical Core | Runtime mode separation; demo Core route returns 404; no synthetic Core writes | The durable synthetic operations plane is not implemented, so do not weaken this boundary to join the demos. |
| Institutional user to Core | OIDC verification and server-resolved permission scope | Actual hospital IdP, MFA, revocation, session expiry, break-glass and role lifecycle must be tested in the installation environment. |
| Core to PostgreSQL | Separate roles, transactions, RLS and audit in implemented slices | RLS coverage and tenant/facility isolation need requirement-level and cross-tenant adversarial tests for all new Prototype 0.1 tables. |
| Browser to application | CSP and security headers; strict static resource allowlist in institutional mode | Reverse proxy, TLS, DNS, ingress/egress and external TLS validation have not been verified from a hospital network. |
| Media custody | AES-256-GCM filesystem adapter and key-provider port | KMS/HSM integration, key rotation, media runtime binding, encrypted backup/restore and institutional approval remain open. |
| Supply chain | npm audit, CodeQL, Trivy, Gitleaks, SBOM-related workflows | Review ignored/suppressed scanner findings; immutable base-image digests, image signing and attestation verification are not proven here. |

## 4. Standards and regulatory register

The following are reference baselines for engineering and applicability review. Their presence in this document does not claim conformity.

### Mexican health and privacy framework

- **NOM-004-SSA3-2012, Del expediente clínico.** The Secretaría de Economía standards catalogue lists the NOM as *vigente*. The 2026 Programa Nacional de Infraestructura de la Calidad includes a modification activity; the catalogue status must be monitored and the published text rechecked before any release or hospital contracting.
- **NOM-024-SSA3-2012, Sistemas de información de registro electrónico para la salud.** The official catalogue also lists it as *vigente*. The 2026 national quality-infrastructure programme includes modification work intended to update SIRES technical criteria and interoperability. Do not assume the 2012 text will remain unchanged for the life of this product.
- **Ley General de Protección de Datos Personales en Posesión de Sujetos Obligados.** The new law was published in the DOF on 20 March 2025; the consolidated text inspected reports a 14 November 2025 reform. It governs public-sector obligated entities, with applicability and allocation of responsible/processor duties requiring institutional legal review.
- **Ley Federal de Protección de Datos Personales en Posesión de los Particulares.** The new law was published in the DOF on 20 March 2025 and applies to private-sector controllers. The healthcare-data context includes sensitive personal data; treatment, transfer, security, rights handling, notices and processor contracts require legal mapping.
- **Ley General de Salud.** A 15 January 2026 reform added a Digital Health chapter, including electronic health records as a digital-health domain. MEDFLOW's intended use, responsibilities and eventual deployment must be assessed against the current consolidated law and the relevant regulations.

Official sources:
- NOM-004 status: https://platiica.economia.gob.mx/normalizacion/NOM-004-SSA3-2012/
- NOM-024 status: https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/
- 2026 National Infrastructure of Quality programme: https://sidof.segob.gob.mx/notas/docFuente/5780781
- 2025 public-sector data law: https://www.diputados.gob.mx/LeyesBiblio/pdf_mov/Ley_General_de_Proteccion_de_Datos_Personales-Posesion-Sujetos_Obligados.pdf
- 2025 private-sector data law: https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPDPPP.pdf
- 15 January 2026 Health Law reform: https://dof.gob.mx/abrirPDF.php?anio=2026&archivo=15012026-MAT.pdf

### Engineering standards

- **NIST SP 800-218 SSDF v1.1** is the final publication inspected. NIST lists SP 800-218 Rev. 1 / SSDF v1.2 as a draft published 17 December 2025; use the applicable final publication as the controlled baseline and monitor the revision.
- **OWASP ASVS 5.0.0** is the stable release (30 May 2025). A complete control-to-test matrix has not yet been completed.
- **IHE ITI ATNA** defines node authentication, user authentication, event logging and secure communications; an audit table alone is not ATNA conformance.
- **IEC 62304:2006 + Amd 1:2015** requires applicability assessment if an implemented function falls within medical-device software scope. No regulatory classification is asserted.
- **ISO/IEC 25010:2023** is the product quality reference model; it is not a certification.

Official/reference links:
- NIST SP 800-218: https://csrc.nist.gov/pubs/sp/800/218/final
- NIST SSDF publications: https://csrc.nist.gov/projects/ssdf/publications
- OWASP ASVS 5.0.0: https://asvs.owasp.org/
- IHE ATNA: https://profiles.ihe.net/ITI/TF/Volume1/ch-9.html
- IEC 62304 amendment: https://www.iso.org/standard/64686.html
- ISO/IEC 25010:2023: https://www.iso.org/standard/78176.html

## 5. Required actions before any live patient data

1. Complete threat model and data-flow inventory for institutional and synthetic modes.
2. Produce an OWASP ASVS 5.0.0 requirement-level matrix with evidence references; do not use a generic “ASVS passed” label.
3. Triage all Trivy ignored/suppressed findings and all ZAP errors/warnings; retain SARIF, scanner versions, configuration and disposition.
4. Run cross-tenant and cross-facility authorization tests against every new persistent resource, including identifier substitution and stale/missing authorization context.
5. Verify deployed TLS, reverse proxy, certificate trust, network segmentation and egress policy.
6. Test hospital OIDC lifecycle, MFA, emergency access, token revocation, privileged access review and audit retention.
7. Complete backup/restore with encrypted media, database metadata, key lifecycle and institution-controlled KMS/HSM.
8. Commission an authorized independent penetration test and close critical/high findings.
9. Complete legal assessment of data-controller/processor roles, lawful basis, sensitive health data, notices, rights handling, retention, transfers and incident obligations.
10. Determine intended use and regulatory classification for each clinical decision-support feature before clinical deployment.

**Security gate status: BLOCKED.** Automated CI is strong baseline evidence, but full institutional security, privacy, regulatory and clinical-safety review has not occurred.
