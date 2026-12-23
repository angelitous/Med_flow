# MEDFLOW — Private-market entry and product wedge (Mexico)

**Research cut-off:** 21 December 2026 · **Horizon:** 2027–2030  
**Status:** commercial hypothesis for discovery and paid-pilot validation; not a forecast or verified price list.

## Decision

Pursue private healthcare as a controlled design-partner and paid-pilot channel while retaining the accepted public-sector design center and one shared MEDFLOW Core. Do not fork the product or launch a second independent roadmap.

The first commercial proposition should be narrower than the long-term Hospital Operating System: connect an incumbent HIS/ADT and selected departmental systems, turn cross-department exceptions into owned tasks with deadlines, and verify the resulting operational state against its authoritative source.

The first customer hypothesis is an independent/regional hospital with **25–49 censable beds**, active inpatient operations, an incumbent HIS/ADT, repeated bed-turnover delays involving several departments, a named operations sponsor and an IT counterpart willing to approve read-only integration. This is a prospect hypothesis, not a validated buyer list.

## Market evidence

INEGI's ESEP 2025 report (published 31 July 2026) records 2,689 private hospital establishments with censable beds, 35,732 beds and 2,329,690 discharges. Outpatient-only practices without inpatient beds are excluded.

| ESEP 2025 bed band | Establishments | Share |
|---|---:|---:|
| 1–4 | 563 | 20.9% |
| 5–9 | 1,071 | 39.8% |
| 10–14 | 451 | 16.8% |
| 15–24 | 310 | 11.5% |
| 25–49 | 184 | 6.9% |
| 50+ | 110 | 4.1% |

There are 604 establishments with 15+ beds (22.5% of units) and 294 with 25+ beds (10.9%). The ESEP analysis indicates the 15+ bed group accounts for 63.2% of discharges and the 25+ group for 46.2%. This supports prioritizing activity and operational complexity over raw establishment count.

For local prospecting, ESEP 2025 reports 26 private establishments and 599 censable beds in Querétaro municipality, and 10 establishments and 68 beds in San Juan del Río. These are geographic universes, not qualified buyers.

Sources:
- INEGI ESEP 2025 results: https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2026/salud/ESEP2025_RR.pdf
- INEGI ESEP 2025 release: https://www.inegi.org.mx/contenidos/saladeprensa/boletines/2026/salud/ESEP2025_CP.pdf

## Segment decision

- **1–9 beds:** deprioritize integrated platform; simpler practice-management needs and price sensitivity.
- **10–14 beds:** later single-workflow package only if there is a painful, measurable problem and budget owner.
- **15–24 beds:** qualified secondary segment; test lighter deployment economics.
- **25–49 beds:** primary private beachhead hypothesis.
- **50+ beds and groups:** second wave after repeatable installation, adapters, security and support evidence.
- Specialty clinics, imaging and labs are adjacent connector/workflow markets, not substitutes for the inpatient beachhead.

Bed count alone does not qualify a site. Confirm operating beds, inpatient activity, ownership/group structure, incumbent systems, payer mix, integration access, IT staffing, procurement route and named owners.

## First product wedge: discharge-to-bed-turnover

The hospital's designated HIS/ADT emits an authoritative discharge event. MEDFLOW validates partner identity, facility, event identity, source revision and patient/encounter crosswalk; creates an operational bed-turnover case; and routes a housekeeping task to an authorized role. A human operator records completion evidence. MEDFLOW waits for the HIS/ADT to confirm that the bed is available. The case closes only when human evidence and authoritative read-back agree in scope and chronology.

MEDFLOW does not make the discharge decision, declare official bed status, sign a clinical record or write back to the HIS in the initial wedge. If records disagree, the case remains open for reconciliation with an owner.

Expansion order: bed-turnover and discrepancy queue; transfer coordination and cleaning/maintenance blockers; discharge-document and authorization work queues as evidence-linked tasks; charge/payer reconciliation only after finance/ERP/insurer contracts and CFO-approved attribution; multi-site intelligence after repeatable deployment and approved aggregation.

## Competition and differentiation

Do not assume an empty market. Mexican vendors such as EMA Salud, Medsi HIS, SIHOWIN/Gacse, Hospisoft/SiHO and SADHOS advertise hospital administration, EHR, billing, pharmacy, inventory or related modules. Philips Tasy and international platforms compete in larger deployments. Product pages and customer counts are vendor statements until verified with versioned documentation, customer references and implementation evidence.

MEDFLOW should not compete on “more modules” or “AI for hospitals”. The near-term claim to test is **closed-loop orchestration across systems already installed**, with source authority, task ownership, evidence and verified read-back.

Vendor discovery (not exhaustive or independently ranked):
- https://www.emasalud.mx/productos/
- https://www.emasalud.mx/ema-his-erp-hospitales-privados/
- https://medsi.com.mx/his.html
- https://sihowin.com/modulos
- https://hospisoft.mx/
- https://sadhos.com/
- https://www.philips.com.mx/healthcare/resource-catalog/landing/tasy

## Buyer and paid-pilot gates

Economic buyer: hospital director/general manager or CFO. Operational sponsor: COO/operations, bed management or nursing leadership. Technical veto: IT/security. Clinical governance and medical records are required stakeholders if patient/clinical context is touched. Users include admissions, housekeeping, bed management and service coordinators.

Before a paid pilot require: named sponsor/process owner; baseline source records and timestamps; process map; authorized data path; field-level source-of-truth declarations; IT/security and privacy review; approved contract/data-processing terms; measurable acceptance criteria; support and rollback plan.

Do not advance without sponsor, process owner, lawful data access, authoritative integration path, measurable baseline or budget route. Stop/change the wedge if MEDFLOW duplicates work, creates competing bed status, cannot reconcile stale/reordered events or cannot demonstrate operational benefit.

## Pricing and scenarios — assumptions, not observed market prices

No public price list or independently verified Mexican HIS quotation was confirmed for shortlisted suppliers. These are **planning assumptions to test**, not market-observed prices or approved tariffs:

| Segment | Hypothetical annual recurring fee | Hypothetical implementation |
|---|---:|---:|
| 15–24 beds | MXN $420,000 | MXN $250,000 |
| 25–49 beds | MXN $720,000 | MXN $400,000 |
| 50+ beds / small group | MXN $1,200,000 | MXN $650,000 |

Do not use these numbers in proposals before validating willingness to pay, site complexity, integration count, implementation days, support burden, taxes, term and procurement rules. Illustrative scenarios—not forecasts—are 3 sites / MXN $1.26m ARR / 55% assumed gross margin; 8 sites / MXN $5.76m / 68%; 20 sites / MXN $24m / 75%. Actual segment mix and delivery/support cost are needed before investment use. On-prem support can destroy margin if every deployment requires bespoke connectors or unlimited customization.

## Shared public/private architecture

Common core: institution/facility identity, contextual authorization, domain-owned records, Workflow/Task runtime, evidence/provenance, policy engine, integration registry, outbox/inbox, audit, metrics and release/recovery lifecycle. Configure per institution: terminology, source authority, partner profiles, roles, SLA, retention, network trust, deployment and enabled modules.

Private-specific packages may include insurer authorization, account completeness, charge reconciliation, cash/credit and CFDI integrations. Public-specific packages may include procurement, budget, accounting and government reporting. These domains retain their own data authority and controls. No default cross-institution PHI sharing.

## AI and regulatory boundaries

AI may classify an operations request, draft a task summary or identify missing non-clinical evidence. It does not grant authority, choose the authoritative record, infer missing source facts, sign, approve discharge, issue clinical orders or commit financial transactions. Each action remains a typed domain command guarded by server-side identity, tenant/facility/purpose permissions, deterministic policy, idempotency, audit and human approval where consequential.

Create a module-by-module applicability matrix for Mexico's LFPDPPP, NOM-004-SSA3-2012 when clinical records are created/handled, and NOM-024-SSA3-2012 where intended functionality falls within SIRES/interchange scope. Do not claim NOM certification, medical-device authorization, ISO certification or full legal compliance without evidence for the exact version and intended use.

- LFPDPPP: https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPDPPP.pdf
- NOM-004: https://dof.gob.mx/normasOficiales/4909/SALUD/SALUD.html
- NOM-024 status: https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/
- NOM-024 DOF: https://dof.gob.mx/nota_detalle.php?codigo=5280847&fecha=30/11/2012

## Entry plan

**0–12 months:** interview 20–25 stakeholders; observe discharge-to-bed-turnover; establish a 3–4 week baseline; qualify a 25–49 bed prospect; run synthetic tests; conduct authorized read-only shadow mode; then an 8–12 week paid pilot only after privacy/security approval and named owners.

**12–24 months:** convert pilots to annual contracts; reuse first two or three partner adapters; standardize commissioning, upgrades, rollback and support; add payer/finance workflow only with partner contract and CFO-approved ROI method.

**24–36 months:** expand through Bajío based on conversion and support economics; pursue a regional group contract with local data custody per institution; add public-sector packages through the same core after procurement/data/service requirements are validated.

Measure discharge-to-task dispatch, task acceptance and cleaning latency, official bed-available latency, bed-turnover interval, discrepancy rate, duplicate/out-of-order events, stale-state age, unresolved exceptions, staff minutes per case, integration availability, implementation days/cost, support hours per site, willingness-to-pay and renewal. Do not infer improved clinical outcomes from operational metrics alone.

**Kill criteria:** no sponsor; no lawful data path; incumbent cannot expose trustworthy status; two systems claim write authority; event ordering corrupts state; duplicate work increases; no operational benefit; customization is not reusable; or implementation/support cost eliminates recurring margin.

## Evidence classification

- INEGI ESEP counts: Level A official statistics; outpatient-only practices without beds are outside its universe.
- AMIS communications: sector-level context, not hospital-specific revenue.
- Vendor sites: Level C vendor claims; deployments, prices, certification and integrations require diligence.
- Willingness-to-pay, prices, CAC, margins and adoption scenarios: Level D until validated in interviews and signed pilots.