# MEDFLOW — Legal Entity, Intellectual Property & Commercial Launch Readiness

**Jurisdictional design center:** Mexico.  
**Status:** founder checklist for review with Mexican corporate, IP, tax, privacy and public-procurement counsel. Not a legal opinion.

## 1. Establish a company that can own and license the product

Before accepting a commercial deployment, decide and document:
- legal entity and tax regime appropriate to ownership, investors, liability and contracting;
- founders, equity, vesting / reverse vesting, good-leaver / bad-leaver rules and deadlock resolution;
- administrator / director authority, powers of attorney and reserved matters;
- capital contributions, founder loans and reimbursement;
- corporate purpose and activities reviewed for the intended product and service scope;
- registered address, accounting, tax registrations, invoicing and e.firma processes as applicable;
- bank accounts and separation of company/personal funds;
- beneficial ownership / corporate books / shareholder or member records and statutory obligations;
- employment, contractor, advisor, confidentiality, invention and IP agreements;
- insurance and liability strategy as appropriate to the actual activities and contracts.

Do not select a legal form merely because it is quick to create. Ask counsel/accountant to compare governance flexibility, share transfers, outside investment, tax treatment, annual duties, procurement qualification and founder control. Keep a signed corporate decision record.

## 2. MEDFLOW intellectual-property asset register

Maintain an asset register with one row per material asset:

| Asset | Minimum record | Control |
|---|---|---|
| Brand / product name | Name, logo, first use, owner, classes, search and filings | Clearance and IMPI trademark strategy |
| Source code | Repository, commit/tag, contributors, dependencies, license, release | Access control, review, SBOM, contributor assignment |
| Schemas / contracts | File path, version, author, change rationale, license | Version control and license notices |
| Architecture / know-how | Document ID, creator, reviewers, classification, access | Confidentiality and trade-secret controls where appropriate |
| Documentation / UX | Original files, authors, third-party assets, license | Rights and source attribution |
| Dataset / model | Source, permission, license, personal data, preprocessing, model lineage | Dataset/model governance and use limitations |
| Invention | Inventors, disclosure date, technical contribution, prior art, filing decision | Counsel review before public disclosure |
| Domain / accounts | Owner, registrar, recovery route, MFA, administrator | Company—not personal—control |

An idea, workflow concept or broad system architecture is not protected by merely writing it in a protocol or registering a document. Copyright, trademarks, patents and trade secrets have different objects and conditions.

## 3. Software copyright and human contribution

For each material release:
1. Preserve repository history, issue decisions, requirements, diagrams, human-authored changes and review records.
2. Create a list of human contributors and what each contributed: architecture, original code, review, integration, documentation, designs, datasets or inventions.
3. Identify AI-assisted code and content, the tool, version/terms in force, the prompt/output provenance available, and the human editing/review that occurred.
4. Identify pre-existing code, templates, libraries, sample content and other third-party assets.
5. Confirm written assignment/licence from employees, contractors and co-founders for rights capable of transfer; identify excluded background IP.
6. Scan dependencies and assets for license obligations; retain notices, source offers and attribution where required.
7. Have Mexican copyright counsel establish whether and how the concrete computer program / documentation can be registered at INDAUTOR, who is the correct author/rights holder, and which contracts or evidence must accompany the filing.

Do not name an AI system as a human author. Do not automatically assert that a company owns every AI-assisted output. Copyright and contractual ownership depend on applicable law, actual human contributions, tool terms, third-party inputs and valid chain of title. The repository's AI-directed development history is evidence to organize and review, not a substitute for that analysis.

Official starting points:
- INDAUTOR computer-program registration and forms: https://www.indautor.gob.mx/servicios/registro/registro_obras.html
- INDAUTOR general registration information: https://www.gob.mx/indautor/acciones-y-programas/registro-publico-del-derecho-de-autor
- IMPI trademark services and online filings: https://www.gob.mx/impi/acciones-y-programas/servicios-que-ofrece-el-impi

## 4. Brand protection

Before broad public use or an institutional procurement:
- search the exact word mark, phonetic variants and similar marks;
- review existing marks, pending applications, owners, relevant classes and related goods/services;
- select the applicant/owner and exact goods/services descriptions with counsel;
- file in the appropriate Nice classes, not a broad class chosen by guesswork;
- track publication, office actions, oppositions, renewals and evidence of use as applicable;
- secure matching domains and social handles in the company name;
- establish a brand-use guide and prohibit unauthorized co-branding.

A successful search is not a registration guarantee. The IMPI register and current filing requirements must be checked immediately before filing.

## 5. Trade-secret and confidential know-how controls

Treat an asset as confidential only if the company actually restricts access and takes reasonable secrecy measures:
- label and classify sensitive architecture, pricing, security design, deployment secrets and customer materials;
- grant access based on business need; use MFA and managed accounts;
- keep production credentials and customer configurations outside public repositories;
- require confidentiality and permitted-use clauses before disclosure;
- record disclosure, recipient, purpose, duration and return/deletion;
- separate public protocol/demo materials from confidential deployment details;
- revoke access promptly at role change or exit;
- maintain incident and suspected disclosure response.

Do not put secrets into GitHub issues, public protocols, AI prompts or support tickets unless explicitly authorized by policy and contract.

## 6. Customer contract / licence baseline

Every institutional agreement should distinguish:
- MEDFLOW pre-existing software, marks, documentation, adapters, know-how and improvements;
- customer-owned data, source records and institution-authored policies;
- customer-specific configuration and interface mappings;
- independently developed customer deliverables;
- third-party components / licences;
- permitted users, sites, environments and licensed modules;
- support, updates, security fixes, hosting / on-prem responsibilities and service windows;
- confidentiality, privacy roles, instructions, subprocessors, incident notice and transfers;
- audit, acceptance, uptime definition, exclusions, maintenance and remedies;
- change control, fees, taxes, renewals, suspension and termination;
- data export, return/deletion, legal hold and vendor-exit support;
- ownership of background IP and scope of any new development assignment/licence.

Avoid accidental assignment of the entire platform through generic "work made for hire" clauses. Define background IP, project-specific deliverables and licence scope explicitly with counsel.

## 7. Data and research agreements are separate

A software licence does not itself authorize access to health data or research.
- Define controller / processor / subprocessor roles and written instructions for each public/private deployment.
- Identify lawful authority / purpose, data subjects, data categories, retention, access, recipients, incident handling and rights requests.
- For research or secondary use, obtain the required institutional, ethics, legal and data-governance approvals separately.
- Prohibit product analytics, model training, commercial reuse and external disclosure unless separately authorized and contractually documented.
- Use synthetic data by default before the institution has approved a real-data pathway.

## 8. Public-sector contracting integrity

Before submitting a proposal:
- verify the contracting authority and applicable federal, state or local procurement route;
- check eligibility, registration, tax status, required declarations, conflict-of-interest and partner requirements;
- document technical specification, pricing breakdown, bill of materials, support coverage and acceptance evidence;
- maintain bid/no-bid approval, meeting minutes, question/answer trail and versioned submission;
- prohibit facilitation payments, gifts, undisclosed commissions and privileged bid information;
- retain evidence required under the specific tender and contract.

Do not assume the federal procurement statute alone governs a state hospital or health network. Legal counsel must establish the contracting entity, current rules, transitional provisions and procurement procedure.

## 9. Launch gate

Do not sign a customer contract until these items exist and are reviewed:
- entity, authority, tax and bank records;
- founder equity and contributor agreements;
- IP, open-source and dependency registers;
- brand search and filing decision;
- product intended-use / regulatory applicability register;
- customer MSA/licence, SOW, support, data-processing and security schedules;
- public-sector procurement and conflict-of-interest checklist;
- privacy, security, incident, retention and exit policies;
- pricing, delivery cost model, support capacity and cash forecast;
- a technical scope that MEDFLOW can deliver with evidence.

## 10. Current evidence boundary

This repository has architecture decisions, source history, open-source dependencies, deployment design and business process documents. It does **not** establish that a Mexican entity has been incorporated, that MEDFLOW's mark is available or registered, that all copyright ownership has been established, that all contributors have assigned rights, or that a customer contract is signed. These must be completed outside the code repository and recorded by authorized professionals.
