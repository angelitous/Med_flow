# MEDFLOW — Quality, Security & Regulatory Operating System

**Status:** controls design and evidence register; no certification or compliance assertion.

## 1. Regulatory applicability by intended use

Regulatory status is not a single checkbox for the entire MEDFLOW platform. Create a product-module intended-use record for each feature and deployment.

| Product function | Initial working posture | Must be assessed before customer use |
|---|---|---|
| Administrative workflow, bed/census coordination, staff task routing | Hospital operations software; no diagnostic claim | Health information, privacy, availability, safety impact, NOM-024 applicability |
| Clinical record capture, storage, amendment, signature | Clinical-record enabling software | NOM-004, NOM-024, institution-specific record, archive, authentication and signature rules |
| Candidate extraction / summarization from clinical text or media | Draft assistance only; human review required | Intended use, clinical hazards, validation, privacy, traceability, automation boundaries; SaMD assessment based on actual function/claims |
| Diagnostic, prognosis, treatment recommendation or physiological monitoring | Separate regulated-purpose workstream | COFEPRIS / SaMD classification and authorization analysis, QMS and technical/analytical validation where applicable |
| Analytics and research | Separate purpose from direct care | Public/private data law, research ethics/protocol, authorization, minimization and secondary-use assessment |

Do not market a module as "not a medical device" solely because its name says administrative. Conversely, do not assume every software feature is automatically a medical device. Intended purpose, functionality, user, claims and actual use require a documented assessment by qualified Mexican regulatory counsel and the competent authority as appropriate.

## 2. Mexico legal register — verified references to reassess

| Topic | Reference | Engineering consequence |
|---|---|---|
| Clinical record | NOM-004-SSA3-2012 | Preserve author, content, correction/amendment, confidentiality, archive, retention and institution record rules |
| Health information systems / exchange | NOM-024-SSA3-2012 | Assess functions, interoperability, security, catalogues and exchange profiles for each use |
| Medical-device manufacturing / SaMD | NOM-241-SSA1-2025 | If intended use falls within SaMD / device scope, assess design, risk, QMS, validation, traceability and conformity obligations |
| Public data | LGPDPPSO re-issued 20 March 2025 | Assess institution as public-sector obligated subject, supplier role, purposes, instructions, safeguards and applicable authority |
| Private data | LFPDPPP re-issued 20 March 2025 | Separate analysis for private hospital customers and company processing roles |
| Federal public procurement | LAASSP re-issued 16 April 2025 | Procurement strategy, tender integrity, contractual eligibility and platform/transitory rules; state/local routes must be separately reviewed |
| Security management | ISO/IEC 27001:2022 | Risk-based ISMS reference; do not claim certification without audit |
| Healthcare security controls | ISO 27799:2025 | Health-sector security control guidance |
| Application security verification | OWASP ASVS 5.0 | Testable application-security control baseline |

Official references:
- NOM-004: https://platiica.economia.gob.mx/normalizacion/nom-004-ssa3-2012/
- NOM-024: https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/
- NOM-241-SSA1-2025: https://sidof.segob.gob.mx/notas/docFuente/5754074
- Public/private personal-data decree, 20 March 2025: https://www.dof.gob.mx/nota_detalle.php?codigo=5752569&fecha=20/03/2025
- LAASSP decree, 16 April 2025: https://www.dof.gob.mx/nota_detalle.php?codigo=5755217&fecha=16/04/2025
- ISO/IEC 27001:2022: https://www.iso.org/standard/27001
- ISO 27799:2025: https://www.iso.org/standard/84647.html
- OWASP ASVS 5.0: https://asvs.owasp.org/

These are a starting legal/standards register, not a complete determination of applicability. Recheck official current versions and transitional provisions before each release, pilot and procurement.

## 3. Quality management system (QMS)

Create and maintain controlled SOPs for:
- document and record control;
- requirements and traceability;
- design/development planning and review;
- risk management and clinical hazard analysis;
- software verification and validation;
- third-party software / supplier control;
- configuration and change control;
- release / deployment / migration;
- deviation, nonconformity and CAPA;
- complaints, incidents and safety escalation;
- training and competency;
- internal audits and management review;
- records retention and secure disposal.

Each SOP needs an owner, approver, version, effective date, training requirement and audit trail. A document repository alone is not a QMS until procedures are followed and objective records exist.

## 4. Security management

Minimum controls:
- scope / assets / data-flow / trust-boundary inventory;
- threat model per release and deployment class;
- identity lifecycle, MFA/federation expectations, privilege review and service principal control;
- secure defaults, segmentation, egress allowlist, no implicit internet dependence;
- TLS and key custody/rotation, secrets management, least privilege;
- vulnerability management, dependency inventory, SBOM, signed artifacts and patch process;
- centralized security-event triage without PHI leakage;
- audit integrity, backup integrity and legal hold;
- incident response, breach assessment and notification workflow;
- independent penetration testing before real production data;
- access revocation, supplier support controls and customer exit.

Do not use host preflight output as a security certification. Independent assessment and evidence are required.

## 5. Privacy and data protection

For each customer, document:
- applicable public or private law and jurisdiction;
- controller / processor / subprocessor roles;
- purpose and lawful basis / authority;
- categories of data, including sensitive health data;
- data minimization and retention;
- access, rectification, cancellation, opposition and other rights as applicable;
- data sharing / transfers and cross-border risks;
- privacy notice / institutional communication;
- incident/breach assessment and response;
- data export, return, legal hold and disposition;
- research / secondary use approval separate from direct care.

Customer data is not used to train general or MEDFLOW models by default. Any proposed secondary use needs separately approved purpose, contract, legal basis, minimization, ethics and re-identification risk assessment as applicable.

## 6. Clinical safety and human factors

For each clinical-purpose workflow:
1. Define intended use, excluded use, users, setting and decisions affected.
2. Identify hazards from omission, wrong patient, stale source, wrong mapping, duplicate, delay, automation bias, downtime and ambiguous authority.
3. Assess severity, likelihood, detectability and controls with clinical owners.
4. Maintain traceability from hazard → requirement → test → residual risk → approval.
5. Conduct representative usability tests under interruptions, workload, handoffs and degraded modes.
6. Validate on the intended version, configuration and target workflow.
7. Monitor incidents, near misses, complaints and post-release changes.
8. Stop or roll back when risk controls fail.

No model confidence, workflow completion, administrative status or generated draft is a clinical authorization.

## 7. AI / model governance

Every model or AI-enabled function needs:
- intended use and prohibited uses;
- data provenance and licensing;
- dataset version, inclusion/exclusion, splits and leakage checks;
- evaluation protocol, subgroup performance, calibration and uncertainty;
- human oversight / override / escalation;
- model card, version/hash and deployment configuration;
- drift, performance, abuse and incident monitoring;
- rollback, retirement and change review.

Do not train on customer data by default. Do not let model outputs grant permissions or directly commit clinical records, diagnoses, medication orders or patient identity matches.

## 8. Nonconformity and CAPA

For each finding, record severity, scope, immediate containment, affected versions/customers, root-cause method, corrective action, preventive action, accountable owner, due date, verification of effectiveness and closure authority.

An issue is not closed because a patch merged. Verify the original failure, regression coverage, affected deployments, data integrity, customer communication and residual risk.

## 9. Release acceptance checklist

A production candidate requires:
- approved scope / intended-use record;
- requirements and risk traceability complete;
- code review and security checks;
- unit, integration, migration, API, RLS, concurrency and failure tests;
- clinical/human-factors validation if in scope;
- performance and capacity evidence for stated workload;
- signed build, pinned dependencies, SBOM and provenance;
- migration compatibility and database backup;
- restore / rollback or forward-fix plan;
- institution profile review and configuration approval;
- interface acceptance and source reconciliation;
- user training, support coverage and downtime plan;
- no unresolved critical defect or unaccepted residual risk;
- named release, clinical, security, operations and customer approvers.

CI green is necessary, not sufficient.
