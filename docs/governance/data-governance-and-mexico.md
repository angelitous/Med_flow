# MEDFLOW Data Governance & Mexico Deployment Considerations
This document is an engineering checklist, not legal advice or a certification of compliance.

## 1. Governing principles
- Purpose limitation: collect/use data only for defined, authorized purposes.
- Data minimization: capture the minimum necessary for each workflow.
- Least privilege: access by role, context and purpose.
- Accountability: attributable access, changes, exports and decisions.
- Accuracy: preserve source, uncertainty, corrections and provenance.
- Retention limitation: configurable schedules with legal holds and documented disposition.
- Security: encryption in transit/at rest, key management, secure development and incident response.
- Data subject rights: operational workflows for applicable access, rectification, cancellation, opposition and other statutory rights.
- Separation: care delivery, administration, legal/incident handling, analytics and research must not inherit permissions from one another.

## 2. Mexico-specific assessment
For each customer and deployment, counsel and the institution must determine applicable obligations, including:
- NOM-004-SSA3-2012 for the clinical record where applicable.
- NOM-024-SSA3-2012 and applicable technical requirements for health information systems and exchange.
- Applicable personal-data law for the controller and sector (public or private), current regulations, notices, security measures, processor/controller roles and cross-border transfer requirements.
- Institutional rules, professional obligations, archive/retention requirements, procurement and public-sector contracting.
- Applicable medical-device/software regulation if intended functionality crosses into regulated clinical decision support or medical-device use.

Do not assume that a single checklist establishes compliance. Applicability, amendments, implementing guidance and customer obligations require current legal/regulatory review before deployment.

## 3. Customer governance package
Before production data:
- Data flow and system-context diagrams.
- Controller/processor and subprocessor roles.
- Data inventory, classification and purpose register.
- Privacy notice/consent/other legal basis assessment.
- Data processing and security agreement.
- Retention, backup, legal hold, deletion and exit procedures.
- Access matrix and privileged access policy.
- Incident response and breach notification playbook.
- DPIA/privacy impact and threat assessment where required or appropriate.
- Research protocol and ethics/institutional authorization when research use is intended.
- Cross-border and cloud-region assessment.

## 4. AI and secondary use
Customer data is not used to train general or MEDFLOW models by default. Any model improvement or secondary use requires a separate purpose and authorization assessment, contractual terms, minimization, de-identification/pseudonymization risk review and opt-in/approval as applicable. Model outputs retain version, source, uncertainty and human disposition. Do not represent de-identification as irreversible anonymization without evidence.

## 5. Legal intelligence boundary
MEDFLOW can manage evidence, deadlines, document completeness, access records, incident timelines and policy workflows. It cannot guarantee legal immunity, determine liability, replace counsel or certify institutional compliance.
