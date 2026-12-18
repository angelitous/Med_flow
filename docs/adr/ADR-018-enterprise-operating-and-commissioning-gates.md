# ADR-018 — Enterprise operating model and commissioning gates

- **Status:** Accepted as company/product operating baseline.
- **Date:** 2026-12-18.
- **Scope:** MEDFLOW company operations, customer delivery and technical commissioning.
- **Related:** ADR-008, ADR-011, ADR-013, ADR-016, ADR-017.

## Context

MEDFLOW has a substantial modular-monolith and PostgreSQL Core foundation, institutional IAM, durable workflows, capture, synthetic hospital operations and a persistent institution profile registry. However, the repository still does not demonstrate a full production installation, independent restore, institutional security acceptance, production object-store integration, real partner interoperability, commercial delivery system, QMS, company finance operations or public hospital customer acceptance.

A growing hospital platform cannot be operated as a sequence of disconnected features or customer-specific implementations. It needs a consistent company operating system, controlled product lifecycle, enterprise sales and delivery process, compliance evidence, support, financial controls and scale gates.

## Decisions

1. Maintain one institution-controlled product architecture and configuration model. Do not fork source code per hospital.
2. Keep the initial runtime as a modular monolith and bounded local workers. Do not introduce distributed services absent demonstrated needs and an accountable operator.
3. Define company operating systems for governance/finance, product, engineering, clinical safety/quality, security/privacy/regulatory, sales/procurement, implementation/customer success, and people/IP.
4. Treat each product capability by intended use and actual claims. Administrative workflow, clinical record, clinical decision support and diagnostic software are not automatically the same regulatory scope.
5. Use explicit pilot, production commissioning, customer acceptance and repeatable-scale gates. CI success alone does not authorize production.
6. Add read-only host preflight in CLI and OIDC-protected Setup Wizard. The API requires institution-granted `organization.commissioning.read` with `operations` purpose and creates an attributable audit event. No default network scanning, firewall change, identity provisioning, migration, integration activation or clinical data mutation.
7. Runtime database verification must check that the app role is unprivileged, belongs to medflow_app, uses PostgreSQL 16+, and the critical records enforce and force RLS.
8. Do not claim RPO/RTO, uptime, implementation time, savings, clinical outcomes or gross margin until measured under a defined customer environment.
9. Public and private customer deployments must have separate privacy, legal, procurement and contracting applicability assessments.
10. A medical-device regulatory assessment is performed per intended-purpose module, not by a blanket label for MEDFLOW.

## Consequences

**Positive**
- Product delivery gains a repeatable operating pathway.
- Company decisions, controls, customer acceptance and technical evidence are explicit.
- Host preflight catches common infrastructure and privilege misconfiguration before deployment.
- The company can scale through standard configuration, contracts, support and operating metrics rather than custom code.

**Limits**
- Host preflight is not a commissioning approval, certification, penetration test, backup-restore proof, workload benchmark or regulatory finding.
- Data and backup directories are operator-declared readiness paths; durable object storage and a tested backup system must be implemented and independently validated.
- Company artifacts define processes; they do not prove the legal entity, contracts, controls, staff or QMS are already operating.
- Production profile activation remains blocked in the existing profile registry until full commissioning is implemented.

## Validation

CI must verify host-preflight syntax and tests, sanitized reports, PostgreSQL runtime role and forced RLS inspection with the restricted runtime login, authenticated API denial/allowance and commissioning audit event, while preserving all existing Core tests and simulation.
