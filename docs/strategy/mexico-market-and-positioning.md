# MEDFLOW — Mexico Market Context & Public-Sector Positioning
**Research date:** 15 December 2026  
**Purpose:** product positioning and market-entry design; not legal advice or a complete competitor census.

## 1. Public-sector direction
Mexico's public health digital agenda is advancing. The Sectoral Health Program 2025–2030 identifies fragmented clinical information and the need to strengthen nominal information, electronic records, interoperability and health intelligence. The 2026 Universal Health Service framework and its operating guidelines establish a direction toward health credentials, portability and interoperable clinical information.

The operating guidelines are important to MEDFLOW's architecture: interoperability does not itself require one centralized clinical database or replacement of institutional source systems. Origin institutions retain responsibility for their records, and exchange must preserve identity, clinical meaning, time context, origin, integrity and traceability.

Official references:
- Programa Sectorial de Salud 2025–2030: https://sidof.segob.gob.mx/notas/docFuente/5767240
- Decreto del Servicio Universal de Salud (17 April 2026): https://imssbienestar.gob.mx/assets/doc/juridico/01_normatividad/01_marcojuridico/03_decretos/4.%20Decreto%20por%20el%20que%20se%20crea%20el%20Servicio%20Universal%20de%20Salud%20del%20Gobierno%20de%20M%C3%A9xico..pdf
- Lineamientos para el acceso y operación del Servicio Universal de Salud: https://sidof.segob.gob.mx/notas/docFuente/5807501
- Secretaría de Salud / IMSS interoperability collaboration (7 August 2026): https://www.gob.mx/salud/prensa/213-secretaria-de-salud-e-imss-firman-convenio-para-impulsar-el-expediente-clinico-electronico-y-fortalecer-el-servicio-universal-de-salud
- DGIS hospital discharge exchange guide (updated 1 June 2026): https://www.dgis.salud.gob.mx/contenidos/intercambio/gegresos_gobmx.html

## 2. Competitive implication
MEDFLOW should not position itself as a government EHR replacement or national patient record. That would place the product directly against a public interoperability program and require a scale and procurement path outside an early startup's control.

Instead position it as:
**The institution-controlled operating and orchestration layer that helps each public hospital run its work, connect its systems, and produce reliable operational intelligence.**

This complements national interoperability: MEDFLOW can preserve institutional source systems while coordinating workflows and exposing authorized, standards-based data exchange. On-premises deployment supports institutional data custody and local operation; it does not remove the need for security, privacy, interoperability or procurement approvals.

## 3. Hospital problems not solved by an EHR alone
An EHR can record clinical information but does not necessarily coordinate:
- bed capacity, patient movement, housekeeping and discharge barriers;
- OR, diagnostic and procedure scheduling dependencies;
- staffing, credentials, shift coverage and supervision;
- pharmacy, inventory, procurement, supplier and equipment workflows;
- facility maintenance, downtime and biomedical asset availability;
- revenue-cycle, authorizations, operational finance and cost visibility;
- task ownership, SLA escalation and cross-department accountability;
- evidence lineage and cross-domain quality improvement.

These are product hypotheses to validate in interviews and site observation, not claims that every incumbent system lacks these capabilities.

## 4. Commercial priority and beachhead
**Public institutions are the primary commercial priority.** Product requirements, deployment packaging, security evidence, integration planning, support, training, multi-facility configuration and total-cost-of-ownership must be designed around public hospitals and health networks first.

The first target should be a bounded public-hospital pilot with an executive sponsor, operational owner, IT/security counterpart, clinical governance counterpart and approved procurement/contract path. Do not assume procurement can be bypassed or that all public institutions share one purchasing route.

Private hospitals and clinic groups remain a supported secondary market. They can provide useful discovery and paid validation opportunities where contracting and access are faster, but they do not change the public-first product roadmap or justify a separate architecture fork.

Initial buyer group: hospital director/COO, medical director, nursing leadership, operations/bed management, CIO/IT, quality and finance. Each pilot needs executive sponsorship and accountable operational ownership.

## 5. Public-sector product requirements
- Institution-controlled on-premises installation and data custody.
- Interoperability inventory, source-of-truth declarations and integration acceptance tests.
- Security controls, software provenance, vulnerability/patch management and incident response evidence.
- Local operation during internet loss, backup/restore, continuity and downtime procedures.
- Procurement-ready technical specification, bill of materials, implementation milestones and TCO.
- Training, support, SLA definitions, data export and vendor-exit plan.
- Multi-facility configuration without customer-specific code forks.

Validate requirements and procurement routes per contracting authority and jurisdiction. This document does not establish legal eligibility, certification or compliance.

## 6. Evidence required before investment claims
Do not claim total addressable market, savings, clinical impact or competitive superiority without primary evidence. Build the case from:
- structured interviews across public hospitals and networks;
- process observation and baseline time-motion data;
- system inventory, integration access and data custody constraints;
- quantified delays, duplicate capture, idle capacity, stockouts and unowned tasks;
- paid pilot conversion, implementation cost, recurring support/maintenance margin and expansion rate;
- security, privacy, procurement and integration delivery costs.
