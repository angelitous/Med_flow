# MEDFLOW — Evidence review for the Internal Resolution and Learning System

**Review date:** 2026-12-18  
**Review type:** targeted scoping review for architectural decisions; not a completed PRISMA systematic review  
**Project context:** institution-controlled, on-premises hospital operating system in Mexico  
**Decision status:** evidence-informed architecture proposal; no claim of clinical effectiveness or institutional validation

## 1. Research question and scope

How should an integrated hospital information system receive, classify, route, resolve, verify and learn from internal operational problems, technical failures, data-quality exceptions and patient-safety events, while preserving clinical authority, staff trust, auditability and local institutional control?

Two problem spaces must remain distinct:

1. **Operational and technical resolution:** service failures, workflow exceptions, handoffs, facilities/equipment requests, staffing/transport coordination, integration failures and data-quality issues.
2. **Patient-safety learning:** incidents, near misses and unsafe conditions that require a governed reporting, investigation, corrective-action and organizational-learning pathway.

They may share identity, case tracking, event provenance and assignment infrastructure. They must not share unrestricted automation authority or collapse into one undifferentiated ticket category.

## 2. Search method and limitations

A targeted search was performed on 2026-12-18 using PubMed/PMC, Cochrane, indexed journal records, ScienceDirect/IEEE bibliographic records, WHO and AHRQ/PSNet publications. Search concepts included:

- patient-safety incident reporting, near-miss reporting, incident-reporting software and patient-safety learning systems;
- reporting effectiveness, organizational learning, feedback, non-punitive culture and human factors;
- sociotechnical models, health information technology safety and clinical workflow;
- self-adaptive systems, MAPE-K, autonomic computing and architecture-based self-adaptation;
- healthcare process mining, event logs, workflow deviations and patient pathways.

Eligible material included peer-reviewed systematic reviews, qualitative syntheses, a Cochrane review, foundational socio-technical and self-adaptive architecture papers, and current official technical guidance. Vendor marketing and unsupported claims were excluded.

**Important limitation:** this was not an exhaustive database review. No licensed institutional search/export was run in Scopus, Web of Science, CINAHL, Embase, ACM Digital Library or IEEE Xplore; no dual-reviewer screening, formal risk-of-bias aggregation or PRISMA flow count was completed. Search-engine retrieval is not equivalent to an exhaustive bibliographic database search. The references below are the complete set of sources directly used to derive this first architecture, not a claim that every relevant publication was found.

## 3. Included research and guidance

### Patient-safety reporting and organizational learning

**R-01 — Stavropoulou C, Doherty C, Tosey P. (2015).** *How Effective Are Incident-Reporting Systems for Improving Patient Safety? A Systematic Literature Review.* Milbank Quarterly. 93(4):826–866. DOI: [10.1111/1468-0009.12166](https://doi.org/10.1111/1468-0009.12166).  
**Method:** systematic review of 43 studies: eight compared reporting systems with other methods and 35 examined structures, settings and outcomes.  
**Finding:** reporting systems can produce some local process changes, but evidence of improved patient outcomes and deeper organizational learning was limited. The authors recommend explicit incident definitions, clinical-team ownership and integration into wider safety programs.  
**Design consequence:** MEDFLOW must not count reports submitted or cases closed as proof of safer care. It needs accountable investigation, corrective actions, effectiveness verification and clinical-team governance.

**R-02 — Health Quality Ontario, Lambrinos A, Holubowich C. (2017).** *Patient Safety Learning Systems: A Systematic Review and Qualitative Synthesis.* Ontario Health Technology Assessment Series. 17(3):1–23. PMID: 28326148. [PMC full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC5357133/).  
**Method:** systematic review and qualitative synthesis of barriers, facilitators and design components for patient-safety learning systems.  
**Finding:** barriers include fear of blame, legal penalties, weak organizational support, inadequate feedback and unclear reporting criteria. Facilitators include a non-accusatory environment, clear guidance, usable forms, analytical capability and feedback to reporters and the wider workforce.  
**Design consequence:** acknowledgement, case tracking, clear categories, confidentiality controls, feedback and a named investigation owner are functional requirements.

**R-03 — World Health Organization (2020).** *Patient safety incident reporting and learning systems: technical report and guidance.* ISBN 978-92-4-001033-8. [WHO publication](https://www.who.int/publications/i/item/9789240010338).  
**Type:** official technical guidance, not a clinical trial.  
**Finding:** incident-report data have strengths and limitations; learning depends on data quality, careful interpretation, analysis and organizational response.  
**Design consequence:** reports are signals, not unbiased estimates of incidence or complete surveillance. Keep report counts separate from event-rate estimates and combine reports with other approved detection methods only where lawful and validated.

**R-04 — Macrae C. (2016).** *The problem with incident reporting.* BMJ Quality & Safety. 25(2):71–75. DOI: [10.1136/bmjqs-2015-004732](https://doi.org/10.1136/bmjqs-2015-004732).  
**Contribution:** critical analysis of the gap between collecting reports and producing reliable safety improvement.  
**Design consequence:** do not create a report-and-forget repository; require ownership, investigation quality, action tracking and feedback.

**R-05 — Parmelli E, Flodgren G, Fraser SG, Williams N, Rubin G, Eccles MP. (2022).** *Interventions to increase clinical incident reporting in health care.* Cochrane Database of Systematic Reviews. CD005609. DOI: [10.1002/14651858.CD005609.pub2](https://doi.org/10.1002/14651858.CD005609.pub2).  
**Method:** Cochrane review of randomized, controlled before-after and interrupted-time-series evidence; four studies met inclusion criteria.  
**Finding:** results were heterogeneous; only two studies showed significant increases in reporting and rigorous evidence was insufficient to support a confident practice conclusion.  
**Design consequence:** locally evaluate reporting interventions with a robust design; adoption and higher report volume are not validated clinical outcomes.

**R-06 — Koskiniemi S, Syyrilä T, Hämeen-Anttila K, Manias E, Härkänen M. (2024).** *Health professionals’ perceptions of the development needs of incident reporting software: A qualitative systematic review.* Journal of Advanced Nursing. 80(9):3533–3546. DOI: [10.1111/jan.16106](https://doi.org/10.1111/jan.16106).  
**Method:** qualitative systematic review; 10 studies included after screening and appraisal.  
**Finding:** professionals wanted fast, accessible and user-friendly reporting; specialist forms; flexible fields and predefined choices; integration with hospital systems; report tracking and feedback. Views on anonymity differed by event seriousness and accountability needs.  
**Design consequence:** role-specific entry experiences should share a governed case model but use concise forms adapted to the reporting context. Confidentiality and anonymity must be explicit, not conflated.

**R-07 — Alfayez A, Althumairi A, Aljuwair M, Althukair D, Aljabri D. (first published 2025-06-26; journal issue 2026).** *Factors Affecting Patient Safety Near Miss Reporting: A Systematic Review.* Journal of Advanced Nursing. 82(3):2022–2035. DOI: [10.1111/jan.70033](https://doi.org/10.1111/jan.70033).  
**Method:** PRISMA 2020 systematic review of 20 studies; five databases searched for research from 2013–2024.  
**Finding:** knowledge, attitudes, leadership support, communication and a non-punitive safety culture affect near-miss reporting.  
**Design consequence:** make near-miss reporting easy, communicate what happened after submission and avoid staff-performance scoring based on report counts.

**R-08 — AHRQ PSNet Editorial Team (reviewed 2025-03-15).** *Reporting Patient Safety Events.* [AHRQ PSNet primer](https://psnet.ahrq.gov/primer/reporting-patient-safety-events).  
**Type:** current evidence primer, not a primary trial.  
**Finding:** voluntary reports commonly originate from frontline personnel; systems should protect reporter privacy, accept reports from a broad workforce, disseminate summaries and support structured review/action plans. Voluntary reporting is passive surveillance and cannot replace active hazard detection.  
**Design consequence:** residents, interns, attending physicians, nurses, transport/orderly personnel and support teams must be able to report. Automated signals and other approved surveillance channels must be identified separately.

### Sociotechnical design and internal resolution

**R-09 — Sittig DF, Singh H. (2010).** *A new sociotechnical model for studying health information technology in complex adaptive healthcare systems.* Quality & Safety in Health Care. 19(Suppl 3):i68–i74. DOI: [10.1136/qshc.2010.042085](https://doi.org/10.1136/qshc.2010.042085).  
**Contribution:** eight interacting dimensions: hardware/software, clinical content, human-computer interface, people, workflow/communication, internal organizational policies/culture, external rules/pressures, and measurement/monitoring.  
**Design consequence:** root-cause analysis must not stop at user error or a software defect. Cases can involve people, handoffs, configuration, workflow design, content, infrastructure and organizational policy.

**R-10 — Aversano L, Iammarino M, Madau A, Pirlo G, Semeraro G. (2025).** *Process mining applications in healthcare: a systematic literature review.* PeerJ Computer Science. 11:e2613. DOI: [10.7717/peerj-cs.2613](https://doi.org/10.7717/peerj-cs.2613).  
**Method:** systematic review of process-mining applications and event-log/data characteristics used in healthcare.  
**Finding:** process mining uses chronological event logs to discover, monitor and analyze process execution, including activities, timestamps and resources. Data quality, availability and context remain critical.  
**Design consequence:** MEDFLOW can later analyze de-identified, permission-filtered workflow events to identify bottlenecks and deviations. It must not infer fault, negligence or clinical appropriateness from an event log alone.

### Self-adaptive software and bounded remediation

**R-11 — Kephart JO, Chess DM. (2003).** *The Vision of Autonomic Computing.* IEEE Computer. 36(1):41–50. DOI: [10.1109/MC.2003.1160055](https://doi.org/10.1109/MC.2003.1160055).  
**Contribution:** foundational vision of software that manages aspects of its own operation using explicit control mechanisms.  
**Design consequence:** automation must be a governed control loop, not unconstrained self-modifying behavior.

**R-12 — Garlan D, Cheng S-W, Huang A-C, Schmerl B, Steenkiste P. (2004).** *Rainbow: Architecture-Based Self-Adaptation with Reusable Infrastructure.* IEEE Computer. 37(10):46–54. DOI: [10.1109/MC.2004.175](https://doi.org/10.1109/MC.2004.175).  
**Contribution:** externalized architectural models, monitors and reusable adaptation strategies to detect conditions and select controlled runtime adaptations.  
**Design consequence:** separate reusable remediation infrastructure from institution-specific policies, thresholds and playbooks. A generic remediation framework must not decide clinical or institutional policy.

**R-13 — *Self-adaptive systems: A systematic literature review across categories and domains.* (2022).** Information and Software Technology. 148:106934. DOI: [10.1016/j.infsof.2022.106934](https://doi.org/10.1016/j.infsof.2022.106934).  
**Contribution:** systematic literature review of self-adaptive systems across domains; describes adaptation as context-aware action intended to sustain goals as environments change.  
**Design consequence:** explicit goals, monitored signals, adaptation constraints and side-effect evaluation are required; self-healing is not automatically safe or beneficial.

**R-14 — Jilderda H, Raibulet C. (2024).** *MAPE-K Based Guidelines for Designing Reactive and Proactive Self-adaptive Systems.* In: Software Architecture, ECSA 2023 proceedings. DOI: [10.1007/978-3-031-66326-0_4](https://doi.org/10.1007/978-3-031-66326-0_4).  
**Contribution:** guidelines for Monitor, Analyze, Plan, Execute and Knowledge activities in self-adaptive architectures.  
**Design consequence:** every automatic remediation requires a monitored trigger, deterministic analysis, a pre-approved plan, bounded execution and a recorded outcome.

## 4. Evidence synthesis — supported and unsupported claims

1. **Supported as a design direction:** structured reporting, accessible multi-role intake, clear taxonomies, reporter feedback, organizational ownership, analysis capacity and corrective-action tracking.
2. **Supported with limitations:** process mining can derive process insights from event logs, provided data are reliable, contextualized and governed.
3. **Supported as a software-engineering pattern:** MAPE-K and architecture-based self-adaptation can organize monitored, policy-constrained runtime remediation.
4. **Not established by these sources:** that MEDFLOW will reduce adverse events; that report volume measures safety; that process deviations prove negligence; that an AI model can reliably identify root cause; or that autonomous remediation is safe for clinical workflows.
5. **Not a permitted inference:** software self-healing literature does not authorize clinical decision-making, record signing, medication ordering, triage override, bed allocation or patient-care actuation.

## 5. Architecture requirements derived from evidence

| Requirement | Derivation | MEDFLOW response |
|---|---|---|
| ER-01 — broad workforce access | R-02, R-06, R-07, R-08 | Role-aware intake for residents, interns, attending physicians, nurses, transport/orderly and support teams; access provisioned by institution policy. |
| ER-02 — distinct event semantics | R-01, R-03, R-08 | Separate patient-safety incidents, near misses, unsafe conditions, operational issues, technical incidents, data-quality exceptions and security incidents. |
| ER-03 — feedback and traceability | R-02, R-04, R-06 | Acknowledgement, tracking, owner, state transitions, reason-coded closure and reporter feedback. |
| ER-04 — non-punitive reporting safeguards | R-02, R-07, R-08 | Confidentiality controls, restricted reporter-identity visibility and prohibition on using reporting volume as a staff-performance score. |
| ER-05 — sociotechnical investigation | R-09 | Contributory-factor template includes technology, people, workflow, communication, content, organizational conditions and external constraints. |
| ER-06 — action effectiveness verification | R-01, R-03, R-04 | A corrective action is not successful merely because it is marked done; effectiveness is independently reviewed and recorded. |
| ER-07 — bounded automation | R-11–R-14 | MAPE-K loop, deterministic policy, allow-listed playbooks, narrow service identities, preconditions, idempotency, bounded retries, rollback and kill switch. |
| ER-08 — process analytics | R-03, R-08, R-10 | Event-log analytics only after authorization, minimization, data-quality checks and domain review; no automated attribution of blame. |
| ER-09 — local evaluation | R-01, R-05, R-07 | Pilot evaluates adoption, process reliability, action completion and recurrence; patient outcomes require separate study design and clinical governance. |

## 6. Proposed evaluation measures

Measure the process without treating raw report counts as a safety score:

- time from submission to acknowledgement, triage and accountable assignment;
- proportion of cases with a named owner, reason-coded classification and documented disposition;
- time to containment for high-risk events, measured against institution-approved policy;
- corrective-action completion and independent effectiveness-review rates;
- reopening and recurrence by category, service and time window;
- reporter feedback completion and staff-reported usability/trust;
- percentage of automated actions meeting preconditions, succeeding and passing post-action verification;
- false-positive/false-negative rates of any future automated monitor against adjudicated reference cases;
- process-mining data completeness, event-order validity and reviewer agreement.

Do not use low incident counts as proof of safety; low reporting can indicate underreporting. Do not compare departments or staff without exposure denominators, reporting-culture and governance analysis.

## 7. Items not selected for immediate implementation

The architecture does not yet select a root-cause-analysis framework, process-mining engine, AI model, workflow vendor or clinical safety taxonomy. These require a separate comparison using local use cases, licensing, data residency, interoperability and validation criteria. AHRQ Common Formats may inform field design, but they are US-origin materials and are not Mexican legal requirements.

## 8. Next research gate

Before a hospital pilot, extend the review with institutional database access, two independent screeners, full-text assessment, risk-of-bias/transferability assessment and a prospective local evaluation protocol. Obtain hospital safety, clinical, nursing, operations, IT, privacy/legal and labor/HR governance input. Re-check applicable Mexican law and standards with qualified institutional counsel.


## 9. Additional evidence for R2 — assignment, handoff and transfer of responsibility

These sources were added before designing the recipient-accepted case assignment flow. They concern **clinical handoffs**, not software ticket queues. Their transferable design principles are explicit responsibility, standardized minimum information, time for receiver questions, acknowledgment/synthesis, and measurement of handoff quality. They do not prove that a MEDFLOW assignment module will reduce patient harm.

**R-15 — Starmer AJ, Spector ND, Srivastava R, et al.; I-PASS Study Group. (2014).** *Changes in Medical Errors after Implementation of a Handoff Program.* New England Journal of Medicine. 371:1803–1812. DOI: [10.1056/NEJMsa1405556](https://doi.org/10.1056/NEJMsa1405556).  
**Method:** prospective multicenter intervention study in nine hospitals. The I-PASS bundle included standardized written and verbal handoff content, communication training, faculty development/observation and a sustainability campaign; error surveillance was active.  
**Finding:** the bundle was associated with lower medical-error and preventable-adverse-event rates, alongside better handoff communication. As a bundled intervention, it does not isolate the effect of an electronic form or a single acknowledgment control.  
**Design consequence:** the transfer protocol should include structured context, current condition/status, explicit next actions/contingencies, and confirmation by the receiving role. Implementation and feedback matter as much as the UI.

**R-16 — Starmer AJ, Spector ND, O’Toole JK, et al.; I-PASS SHM Mentored Implementation Study Group. (2023; version of record online 2022-11-03).** *Implementation of the I-PASS handoff program in diverse clinical environments: A multicenter prospective effectiveness implementation study.* Journal of Hospital Medicine. 18(1):5–14. DOI: [10.1002/jhm.12979](https://doi.org/10.1002/jhm.12979). PMID: 36326255. [PubMed record](https://pubmed.ncbi.nlm.nih.gov/36326255/).  
**Method:** prospective Type 2 hybrid effectiveness-implementation study across 32 hospitals (12 community and 20 academic), with longitudinal coaching over 18 months and monthly metric review.  
**Finding:** implementation was associated with improved presence of key elements in written and verbal handoffs and lower reported handoff-related adverse events. This is implementation evidence in clinical handoffs, not validation of an operational incident-management product.  
**Design consequence:** do not regard a one-time "accept" click as sufficient. Include role onboarding, recipient confirmation, feedback and ongoing measures for completeness and reliability.

**R-17 — McCarthy S, Motala A, Lawson E, Shekelle PG. (2025).** *Use of structured handoff protocols for within-hospital unit transitions: a systematic review from Making Healthcare Safer IV.* BMJ Quality & Safety. 34(10):680–690. DOI: [10.1136/bmjqs-2024-018385](https://doi.org/10.1136/bmjqs-2024-018385). [Full text](https://pmc.ncbi.nlm.nih.gov/articles/PMC12232517/).  
**Method:** systematic review of 12 handoff tools; GRADE-informed assessment.  
**Finding:** moderate-certainty evidence that I-PASS reduces medical errors/adverse events; low-certainty evidence for SBAR. Other tools lacked repeated evidence across settings.  
**Design consequence:** for cases that involve a clinical-care handoff, offer configurable I-PASS-compatible fields under clinical governance. For non-clinical operational, technical or facilities cases, use a smaller domain-specific transfer envelope rather than copying clinical data fields. Receiver acceptance and responsibility transfer must be explicit and auditable.

**R-18 — AHRQ TeamSTEPPS. (2022).** *Tool: Handoff.* [AHRQ guidance](https://www.ahrq.gov/teamstepps-program/curriculum/communication/tools/handoff.html).  
**Type:** implementation guidance, not a controlled evaluation.  
**Finding:** a handoff transfers information together with authority and responsibility; unclear responsibility and the moment at which authority changes are recognized contributors to error. The tool promotes a structured transfer and opportunity for questions.  
**Design consequence:** an assignment request does not transfer ownership. The pending owner remains accountable until the designated recipient accepts; decline, timeout, cancellation and escalation are explicit state transitions. MEDFLOW must record both the request and the acceptance actor/time.

## 10. R2 architecture requirements derived from the additional sources

| Requirement | Evidence | MEDFLOW response |
|---|---|---|
| ER-10 — explicit acceptance | R-15, R-17, R-18 | Offer a case to a role/person; the existing owner remains owner until an authorized recipient accepts. |
| ER-11 — transfer context | R-15–R-17 | Include current case state, verified context, outstanding actions, due dates, dependencies, and safe opaque evidence references. Do not put clinical narrative in non-clinical queues. |
| ER-12 — role-scoped receiver | R-16, R-18 | Validate active tenant/facility role bindings and case-domain permission at acceptance time, not only when the offer is created. |
| ER-13 — auditable handoff lifecycle | R-15, R-18 | Persist pending/accepted/declined/cancelled transitions with actor, role, reason, version and correlation ID. Idempotency and optimistic concurrency prevent double acceptance. |
| ER-14 — implementation feedback | R-16, R-17 | Measure complete/accepted handoffs, time-to-accept, declines, reassignment and missing transfer context; do not score individuals from raw report counts. |
| ER-15 — keep clinical handoff separate | R-15–R-18 | Use I-PASS-compatible transfer only for a governed clinical-care handoff. Ordinary incident assignments use domain-specific case-transfer fields and opaque evidence references. |

**Critical transferability boundary:** clinical handoff research supports careful transfer of information and responsibility in care transitions. It does not validate automated assignment, staffing optimization, incident triage, or transfer of clinical authority by software. MEDFLOW assignment will transfer *case-investigation ownership* only; it will not change who is responsible for a patient's care, diagnosis, order or clinical record.
