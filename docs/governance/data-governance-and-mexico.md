# MEDFLOW Data Governance & Mexico Deployment Considerations

**Review date:** 2026-12-16  
**Purpose:** Engineering preparation for institution-specific legal and privacy assessment.  
**Boundary:** This document is not legal advice, a privacy impact assessment, a compliance certification or a determination of regulatory applicability.

## 1. Governing engineering principles
- Purpose limitation: collect/use data only for defined, authorized purposes.
- Data minimization: capture the minimum necessary for each workflow.
- Least privilege: access by role, context, facility/care relationship and purpose.
- Accountability: attributable access, changes, exports, disclosures and consequential decisions.
- Accuracy and provenance: preserve source, uncertainty, corrections and lineage.
- Retention limitation: configurable schedules with legal holds and documented disposition.
- Security: encryption in transit/at rest, key management, secure development, incident response and supply-chain controls.
- Rights handling: workflows for applicable access, rectification, cancellation, opposition and other statutory rights.
- Separation: care delivery, administration, legal/incident handling, analytics and research do not inherit permissions from one another.
- Customer data is not used to train general or MEDFLOW models by default.

## 2. Mexico legal and regulatory map

### 2.1 Clinical record and health information systems
- **NOM-004-SSA3-2012, Del expediente clínico:** the official standard registry displayed the norm as vigente when checked on 2026-12-16. Its scope includes clinical-record integration, content, use, handling, archive, conservation, ownership/titularity and confidentiality; it applies to healthcare personnel and providers in public, social and private sectors.
- **NOM-024-SSA3-2012, Sistemas de información de registro electrónico para la salud. Intercambio de información en salud:** the official standard registry displayed the norm as vigente when checked on 2026-12-16. Determine which provisions, technical profiles and information-exchange requirements apply to the customer's product and deployment.

The registry status is a dated verification, not a permanent assumption. Recheck official sources and applicable modifications before each pilot and major release.

### 2.2 Personal-data regimes: distinguish public from private
The DOF decree published on **20 March 2025** re-issued:
- **Ley General de Protección de Datos Personales en Posesión de Sujetos Obligados (LGPDPPSO)** for personal data held by obligated public-sector entities.
- **Ley Federal de Protección de Datos Personales en Posesión de los Particulares (LFPDPPP)** for personal data held by private parties.

The decree entered into force on the following day, subject to its transitory provisions, and abrogated the former 2017 public-sector and 2010 private-sector laws described in those provisions. Do not base current deployments on the superseded statutes or assume that the public and private regimes have identical institutional roles, competent authorities, procedures or obligations.

For each deployment, qualified counsel and the institution must establish:
- which public/private and federal/state rules apply to each controller and processor;
- the institution's and supplier's roles and written instructions;
- defined purposes, legal basis and sensitive-data handling;
- privacy notices and applicable rights procedures;
- security measures, access logging and incident/breach handling;
- transfers, disclosures, subprocessors and any cross-border processing;
- retention, archive, legal hold, export and disposition duties;
- the competent authority and applicable review/complaint route at that date.

Do not hard-code a historic regulator name or a single supervisory route into the platform. Keep authorities, escalation contacts and legal references in versioned institutional configuration only after counsel verifies them.

### 2.3 Other institution-specific controls
Assess professional obligations, archive and public-record requirements, procurement, public-sector contracting, accessibility, research ethics, institutional rules and any applicable medical-device/software requirements. A feature's intended use and actual claims—not merely its label—determine whether a separate medical-device assessment is needed.

## 3. Customer governance package before production data
- System-context and data-flow diagrams, including trust boundaries and egress.
- Data inventory, classification, purposes and source-of-truth register.
- Controller/processor/subprocessor roles and processing instructions.
- Privacy notice, consent or other legal-basis assessment as applicable.
- Data-processing/security agreements and subcontractor register.
- Access matrix, privileged access policy, service identity register and break-glass review.
- Retention, archive, backup, legal hold, deletion/disposition, export and exit procedures.
- Incident response and breach-notification playbook with institution contacts.
- Threat assessment and privacy impact assessment where required or appropriate.
- Research protocol, ethics and institution authorization where secondary/research use is intended.
- Cross-border, remote-support, telemetry, update and model-download assessment.
- Evidence of backup restore, identity, access, audit and secure configuration tests.

## 4. AI, analytics and secondary use
Customer data is not used to train general or MEDFLOW models by default. Any model improvement or secondary use requires a separate purpose and authorization assessment, contractual terms, minimization, de-identification/pseudonymization risk review and institutional approval as applicable. Outputs retain model/rule version, source, uncertainty and human disposition. Do not represent de-identification as irreversible anonymization without evidence.

## 5. Legal intelligence boundary
MEDFLOW can manage evidence, deadlines, document completeness, access records, incident timelines and policy workflows. It cannot guarantee legal immunity, determine liability, replace counsel or certify institutional compliance.

## 6. Primary references
- [NOM-004-SSA3-2012 — official text, SIDOF](https://sidof.segob.gob.mx/notas/docFuente/5272787)
- [NOM-004-SSA3-2012 — official standards registry](https://platiica.economia.gob.mx/normalizacion/NOM-004-SSA3-2012/)
- [NOM-024-SSA3-2012 — official standards registry](https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/)
- [DOF decree, 20 March 2025 — public and private personal-data laws](https://dof.gob.mx/nota_detalle.php?codigo=5752569&fecha=20/03/2025)
- [MEDFLOW evidence register](../research/evidence-register.md)

A customer-specific legal opinion is required before production and whenever the institution, jurisdiction, purpose, data flow or applicable law changes.
