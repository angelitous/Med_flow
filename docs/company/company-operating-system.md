# MEDFLOW — Company Operating System

**Version:** 1.0 · **Baseline:** 2026-12-18 · **Objective:** build a durable, repeatable health-technology company around an institution-controlled hospital operating platform.

> This is an operating design, not evidence that a legal entity, executive team, QMS, certification, revenue stream or hospital customer already exists.

## 1. Company thesis and strategic constraints

MEDFLOW should become the institution-controlled operating and orchestration layer for hospitals: coordinate workflows and people across incumbent clinical, diagnostic, administrative and infrastructure systems while preserving each institution's data custody and source-of-truth responsibilities.

The company is not a government EHR replacement, a generic chatbot vendor, a custom software consultancy, or a data broker.

Strategic constraints:
1. On-premises / institution-controlled operation remains the default for the public-sector beachhead.
2. One product architecture, versioned configuration and adapters; no customer-specific source forks.
3. Customer data is not used to train general or MEDFLOW models by default.
4. Clinical and other consequential actions require the authority and approvals defined by the institution.
5. No patient-data monetization, resale or exploitation as a hidden business model.
6. No production, regulatory, performance or clinical-outcome claims without scoped evidence.
7. Services are a controlled bridge to repeatable product delivery, not the only source of value.

## 2. Company architecture: eight operating systems

| Company system | Accountable executive/function | Core assets | Evidence of operation |
|---|---|---|---|
| Corporate governance & finance | CEO / finance owner | Entity, cap table, authority matrix, budget, cash controls | Approved decisions, reconciliations, monthly close |
| Product & portfolio | Product leader | Product strategy, intended-use register, roadmap, discovery | Prioritized outcomes, release adoption |
| Engineering & platform | CTO | Core, deployment, integration contracts, release pipeline | Repeatable build, tests, upgrade and rollback |
| Clinical safety & quality | Clinical safety / quality lead | Hazard register, QMS procedures, clinical workflow validation | Approved safety evidence and defect closure |
| Security, privacy & regulatory | Security/privacy/regulatory lead | ISMS, data-flow inventory, legal register, incident response | Risk treatment, audits, incident drills |
| Commercial & public procurement | Revenue / public-sector lead | Qualification, proposals, procurement file, pricing and contract templates | Qualified pipeline, signed and accepted contracts |
| Delivery & customer success | COO / implementation lead | Discovery, implementation, training, support, renewal playbooks | Acceptance, adoption, measured value |
| People, knowledge & IP | CEO / people lead / counsel | Hiring, access, IP assignments, training, succession | Chain of title, competencies, accountable owners |

In an early company, one person may temporarily cover several functions. Do not remove independent review from high-risk decisions merely because the team is small. Use external specialists for legal, tax, regulatory, clinical safety, penetration testing and procurement matters where internal competence is absent.

## 3. Governance and decision rights

### Reserved decisions
The founder/board (as the company matures) retains decisions on equity, debt, acquisitions, intellectual-property transfer, exclusive licensing, material related-party transactions, entering a regulated intended use, use of customer data for secondary purposes, changes to security/data custody, and contracts that exceed approved risk or concentration limits.

### Product and release authority
- Product owner defines customer problem and measurable outcome.
- Clinical owner approves clinical workflow intent, hazards, human authority and pilot scope.
- Engineering owner approves architecture, implementation and technical verification.
- Security/privacy owner approves trust boundaries, data flows, access, keys and release security findings.
- Quality/regulatory owner verifies controlled records, traceability, validation applicability and release evidence.
- Customer/institution owner approves institutional configuration, interfaces, acceptance and production go-live.
- No single developer may self-approve a high-risk production release or clinical workflow change.

### Minimum governance cadence
- Weekly: engineering delivery, blockers, defects, customer implementation and cash commitments.
- Monthly: operating review—product, delivery, customer value, revenue, margin, cash, hiring and top risks.
- Quarterly: strategy, portfolio, regulatory change, security posture, vendor review, IP and investment allocation.
- Per release: formal readiness decision and retained evidence.
- Per incident: containment, disclosure/notification assessment, root cause, corrective/preventive action and follow-up verification.

Meeting frequency is a proposed cadence; adjust it as the team grows, but keep decision records and owners.

## 4. Product portfolio and boundaries

Manage MEDFLOW as a platform with separately governed capabilities, not a promise that all hospital modules are ready on day one.

| Layer | Product responsibility | Activation gate |
|---|---|---|
| Institutional core | Identity context, tenancy, facility, audit, workflows, data contracts | Security and durability verification |
| Hospital operations | ADT, census, beds, tasks, handoffs, logistics | Institution workflow mapping and reconciliation |
| Clinical documentation | Capture, drafts, provenance, amendment, signatures | Clinical governance, privacy and human-factors validation |
| Interoperability | HIS/EHR, LIS, RIS/PACS, pharmacy, ERP, HR, devices | Partner contract, source authority, mapping and conformance tests |
| Intelligence / AI | Descriptive analytics, forecasting, candidate extraction, decision support | Intended-use review, data quality, model validation, human oversight and monitoring |
| Medical-purpose software | Diagnostic / treatment / monitoring functions, if pursued | Separate regulatory assessment, QMS/validation and authorization where applicable |

Every capability needs: owner, intended use, non-intended use, user, data classification, dependencies, source of truth, automation authority, hazards, validation plan, support model and retirement plan.

## 5. Quality and secure product lifecycle

Use one controlled lifecycle:
1. Discovery: problem evidence, workflow observation, buyer/user distinction, baseline.
2. Intended use: user, environment, purpose, exclusions, claims and regulatory screen.
3. Requirements: uniquely identified, testable, risk-linked and institution-specific where needed.
4. Design: domain ownership, contracts, data flow, threat model, failure/degraded modes.
5. Implementation: reviewed changes, dependency provenance, secret scanning, static checks and unit tests.
6. Verification: contract, integration, migration, security-negative, concurrency and failure tests.
7. Validation: representative intended users/workflows and deployment environment; distinguish software verification from clinical or institutional validation.
8. Release: signed/tagged artifact, SBOM, provenance, migration compatibility, backup and rollback/forward-fix, known limitations.
9. Operation: observability, incident response, vulnerabilities, complaints, changes and feedback.
10. Retirement: customer notice, data export/return, secure disposition, credential revocation and evidence retention.

No release is considered production-ready solely because CI is green.

## 6. Security, privacy and data governance

Operate a risk-based Information Security Management System (ISMS) and health-information control set. ISO/IEC 27001:2022 is an ISMS reference; ISO 27799:2025 gives health-sector security control guidance; OWASP ASVS 5.0 is an application verification baseline. Their use in design does not mean MEDFLOW is certified or compliant.

Mandatory company controls:
- Asset inventory, data-flow maps, classification, trust boundaries and threat models.
- Least privilege, identity lifecycle, privileged access, service accounts and periodic access reviews.
- Encryption, institution-held keys, backup/restore, key rotation and secret isolation.
- Secure SDLC, pinned dependencies, SBOM, vulnerability disclosure and patch policy.
- Audit integrity, retention, export, access review and legal hold.
- Incident response, breach assessment, notification decision process and tabletop exercises.
- Vendor/subprocessor register, contract, data access and exit review.
- Separate environments, synthetic test data, no PHI in developer telemetry.
- A tested customer exit path, including structured export and evidence handover.

Public and private deployments require separate legal assessment. Do not use an old law, authority name or public-sector process as a universal rule.

## 7. Commercial model

Proposed revenue components:
- Institutional annual platform license or subscription, scoped by capacity / facilities / modules under contract.
- One-time implementation and commissioning fee.
- Integration adapter and data-mapping work, scoped and estimated separately.
- Annual support, maintenance and security-update service.
- Training, change-management and approved professional services.
- Optional modules only after product acceptance and measurable demand.

Principles:
- Keep license, implementation, third-party costs, travel, support and custom work visible.
- Charge for bounded discovery / pilot delivery; do not provide unlimited bespoke work under a free pilot.
- Avoid per-patient pricing that creates incentives to maximize patient-data processing.
- No sale, advertising or exploitation of patient data.
- Do not promise savings or clinical improvements before a measured baseline and evaluation.
- Price to cover implementation labor, integration uncertainty, support, security maintenance and product investment; use actual delivery costs rather than invented market averages.
- Contracts define acceptance tests, data custody, roles, security controls, service levels, downtime, support, changes, fees, taxes, renewals, liability, exit and dispute route.

## 8. Enterprise sales and public-sector ethics

A prospect is not qualified until the company knows:
- Executive sponsor and budget owner.
- Clinical / operational process owner.
- IT, architecture and security owner.
- Data protection / legal governance contact.
- Procurement route and contracting authority.
- Incumbent systems, interface owners and data authority.
- Problem baseline and success measure.
- Approved data access and pilot authority.
- Funding source, timeline and decision process.

Public-sector pursuit is transparent and documented. Maintain gift / hospitality restrictions, conflict-of-interest declarations, meeting records, bid/no-bid review, partner due diligence, segregation of sales and technical acceptance, and a no-facilitation-payment rule. Never seek privileged procurement information or make payments to influence a public decision.

## 9. Delivery and customer success

A delivery is not "done" when software is installed. Completion requires:
- Signed scope and named accountable owners.
- Approved environment and security boundary.
- Profile and configuration version.
- Interface and source-of-truth inventory.
- User acceptance and training records.
- Downtime and escalation process.
- Backup/restore and export evidence.
- Operational baseline and post-go-live measures.
- Support handover, incident contact and change authority.
- Contractual acceptance signed by authorized institution representative.

Every customer has one implementation owner, one support owner, a configuration registry, a decision log, open-risk list and a data/contract exit plan. Product defects return to the common backlog; custom requests are assessed for product fit, cost, long-term maintenance and architecture integrity.

## 10. People and IP

Before any employee, founder, contractor, advisor, researcher or AI-assisted external contributor contributes to a commercial release, document:
- identity and capacity;
- employment / services / collaboration agreement;
- confidentiality and access obligations;
- ownership/licensing of deliverables and pre-existing materials;
- open-source and third-party license compliance;
- repository and account access; and
- termination, return/deletion and access revocation.

Maintain an IP register covering trademarks, source code, schemas, documentation, datasets, inventions, know-how, designs, domains and third-party rights. Preserve commit history, provenance and human design decisions. AI use does not substitute for chain-of-title review; counsel must examine authorship, assignment, tool terms and third-party inputs.

Registering source code or documentation is not the same as protecting an abstract idea, business method or architecture. Treat confidential know-how as a controlled trade secret only when reasonable secrecy measures are actually maintained.

## 11. Financial and operating discipline

Minimum finance controls:
- Separate company and personal finances.
- Weekly 13-week cash forecast.
- Monthly close, bank reconciliation, accounts receivable/payable and tax review.
- Approved budget by product, delivery, security, legal, sales and overhead.
- Contract-level gross margin estimate and post-delivery actual margin.
- Purchasing and expense approval limits.
- Receivables aging, renewal forecast and customer concentration.
- Hiring only against approved role, expected leverage and runway.

Do not infer profitability from contract value. Separate bookings, recognized revenue, invoiced revenue, cash collected and deferred obligations with accountant-approved policy.

## 12. Scale gates

| Gate | Evidence required | Decision |
|---|---|---|
| Product truth | One vertical workflow works with persistent state, authority, provenance and recovery | Continue product build |
| Pilot authorization | Legal/privacy, clinical, security, procurement and institution approvals; no unresolved critical risks | Permit bounded pilot |
| Pilot acceptance | Workflow, security, backup, support, baseline/outcome and user acceptance evidence | Convert to paid operation or remediate |
| Repeatability | Same release/configuration model works at another site without source fork; implementation effort and support burden measured | Invest in repeatable rollout |
| Sustainable scale | Renewals, customer value, gross margin, support capacity, security maintenance and cash are positive against board-approved thresholds | Expand sales and team |
| Platform expansion | New module has paying demand, owner, integration plan, risk case, validation and maintainable margin | Add to portfolio |

A "megaempresa" is the cumulative result of repeatable customer value, defensible product/IP, reliable operations, strong unit economics, trusted governance and a capable team—not a large feature count.

## 13. Founder launch and IP controls

Use the [Legal Entity, Intellectual Property & Commercial Launch Readiness](legal-entity-ip-and-commercial-launch-readiness.md) checklist to establish the entity, shareholder governance, contributor chain of title, software/brand protection, customer licensing and public-sector contracting controls. The [First 90-Day Founder Operating Plan](first-90-day-founder-operating-plan.md) translates the strategy into staged work, exit gates and explicit stop-doing rules.

## 13. First 12 company artifacts to maintain

1. Corporate/entity, shareholder and reserved-matter records.
2. IP and open-source inventory with signed rights documentation.
3. Product strategy, intended-use and claim register.
4. Requirements traceability and hazard/risk register.
5. QMS procedures, controlled records and CAPA log.
6. ISMS scope, asset/data-flow inventory and risk-treatment plan.
7. Privacy/data-processing and subprocessor register.
8. Release register, SBOM, signatures, test evidence and rollback plan.
9. Customer CRM, qualification, bid/no-bid and procurement file.
10. Standard implementation and acceptance package.
11. Support desk, incidents, complaints, SLA and customer success register.
12. Cash forecast, budget, revenue / margin / receivables scorecard.

Keep these artifacts in controlled repositories with owners, versions, review dates and access restrictions. The repository is not a substitute for the company's legal books, accounting system, secure ticketing or signed customer records.
