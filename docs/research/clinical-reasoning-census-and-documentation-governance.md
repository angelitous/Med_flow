# MEDFLOW — Evidence register: clinical reasoning, documentation, hospital census and request governance

**Review date:** 2026-12-18
**Purpose:** trace architectural decisions to published standards, peer-reviewed research and authoritative patient-safety guidance.
**Limit:** this is a focused evidence review, not a formal systematic review, Mexican legal opinion, clinical guideline or certification.

## 1. Executive synthesis

1. Diagnostic error is multi-factorial. Both individual reasoning and system/process failures matter. A documentation-only intervention will not address communication, access to tests, workflow, staffing, information availability or follow-up failures.
2. Clinical documentation must be sufficiently complete and meaningful, but maximizing note length or mandatory field count is not the same as maximizing clinical quality. Copy-forward and auto-populated text can propagate inaccuracies, create contradictory notes and obscure new findings.
3. Diagnostic checklists and hard stops can help in specific contexts, but evidence is mixed and unintended consequences include time pressure, overdiagnosis, workflow avoidance and delay. MEDFLOW should use risk-stratified hard requirements plus contextual prompts and explicit exception states.
4. Specialist requests need a clear question, relevant evidence, urgency and closed-loop responsibility. A return-for-clarification, an out-of-scope decline, a clinically-not-indicated decision and a capacity failure are different states.
5. Automated census must separate operational occupancy, service/care-team lists, disease cohorts and quality measures. A count is only meaningful when its denominator, time window, source authority, version and missingness are explicit.
6. Longitudinal clinical intelligence requires temporal reasoning and source traceability. Long context windows or an LLM-generated narrative alone do not establish that the system understands a disease or patient trajectory.
7. LLM assistance for clinical summaries has emerging promising evidence, but errors and hallucinations persist. The appropriate first use is a source-linked, clinician-reviewed draft, not an autonomous signed record.
8. Quality incentives based on raw documentation scores are not justified by the current evidence. Use supportive team-level improvement and balanced metrics with safeguards against gaming, patient selection and inequity.

## 2. Evidence-to-decision register

| Ref | Source | Evidence type | Finding relevant to MEDFLOW | Architectural decision | Limit |
|---|---|---|---|---|---|
| R-01 | NOM-004-SSA3-2012, official DOF text | Mexican mandatory standard | Defines the clinical record and requirements for history, evolution notes, interconsultation, admission and hospital notes. Outpatient evolution includes clinical update, relevant vitals/results, diagnoses/problems, prognosis and treatment; medication indication includes dose, route and periodicity. Hospital evolution note is required at least daily. Specialist note includes diagnostic criteria, study plan and diagnostic/treatment suggestions. | Map note templates and consult workflow to the exact requirements by document type, with versioned institution rules. Do not turn the standard into a universal one-size-fits-all form. | This is a standards mapping, not a legal opinion on every institution, specialty or later legal amendment. |
| R-02 | NOM-024-SSA3-2012, official economy/normalization registry | Mexican official standards registry | Registry lists NOM-024 as vigente for electronic health record systems and health information exchange. | Include Mexican interoperability, confidentiality, security, catalogs and exchange traceability in institutional commissioning. | Registry status must be rechecked at procurement, pilot and release. |
| R-03 | Newman-Toker et al., AHRQ Comparative Effectiveness Review 258 (2022), Diagnostic Errors in the Emergency Department | Systematic review / malpractice-claim evidence | In the cited US malpractice-claim dataset, contributing factors included inadequate assessment/premature discharge (9.0%), narrow diagnostic focus without differential (8.6%), failure to reconcile relevant findings (6.8%) and failure/delay obtaining consultation (6.4%). | Prioritize contextual synthesis, reconciliation, consultation closure and follow-up as cross-domain workflow functions. | US emergency-department claims data; not population incidence, not Mexican hospital demand data and not proof of causality. Percentages describe coded contributing factors. |
| R-04 | National Academies of Sciences, Engineering, and Medicine, Improving Diagnosis in Health Care (2015), Chapter 2 | Consensus report | Diagnosis is an iterative, patient-centered process of information gathering, integration, interpretation and communication. Information gathering can continue as uncertainty is reduced; certainty is not always required before treatment. | Make the clinical trajectory and unresolved uncertainty explicit; do not require diagnostic certainty before urgent care. | Consensus report, not a field-level operational threshold. |
| R-05 | Graber et al., Diagnostic Error in Internal Medicine, Archives of Internal Medicine (2005) | Case review | Diagnostic errors commonly involved both system and cognitive factors; faulty synthesis and premature closure were prominent, while system factors included processes, teamwork and communication. | Combine cognitive support with workflow design, diagnostic-result loops and team communication; do not frame error as solely an individual documentation failure. | Selected 100 cases, not a prevalence study. |
| R-06 | AHRQ, Evidence on Use of Clinical Reasoning Checklists for Diagnostic Error Reduction (2020) | Evidence synthesis | Evidence for checklists improving diagnostic accuracy is mixed; benefits appear in selected difficult cases/clinician subgroups and potential harms include time pressure and overdiagnosis. | Use contextual prompts and specific content aids; do not mandate a universal differential checklist for every encounter. | Evidence base was limited and many evaluations were controlled rather than routine practice. |
| R-07 | Efficacy and Unintended Consequences of Hard-Stop Alerts in EHR Systems: A Systematic Review (2018) | Systematic review (32 studies) | Hard stops often improved process/health outcomes, but unintended effects included workflow avoidance, additional alerts and delay to care. | Hard-stop only specific integrity/safety prerequisites; implement emergency bypass, monitoring and continuous human feedback. | Different alerts and settings; does not imply all hard stops are harmful or beneficial. |
| R-08 | Tsou et al., Safe Practices for Copy and Paste in the EHR: Systematic Review and Recommendations (2017) | Systematic review (51 included publications) | Copy/paste use was widespread; risks include new inaccuracies, propagation of errors, internal inconsistency, wrong-patient text and note bloat. Recommendations include making reused text identifiable, preserving provenance, training and monitoring. | Preserve source spans, author/date and copy-forward lineage; require revalidation of carried-forward facts; present a "what changed" view. | Direct patient-harm evidence was limited in included studies. Copy-forward is not inherently unsafe when reviewed and attributed. |
| R-09 | Prevalence and Sources of Duplicate Information in the Electronic Medical Record (2022) | Large retrospective note-text analysis | In one large US EHR corpus, about half of note text was duplicated from previous notes; authors noted duplication can make verification difficult. | Measure new vs repeated content and surface stale carry-forward; do not equate note volume with information completeness. | One EHR data ecosystem; descriptive analysis, not a direct estimate of harm or a universal hospital rate. |
| R-10 | AHRQ PSNet, EHR Copy and Paste and Patient Safety | Patient-safety analysis | Thoughtful reuse may reduce effort; unreviewed copying and automatic population can introduce errors and distract from important current findings. | Reuse only source-verified material with visible freshness and explicit professional review. | Commentary and safety reports; not a randomized intervention study. |
| R-11 | An Evidence-Based Referral Management System: Insights From a Pilot Study (2014) | Pilot / mixed-methods | A referral management process combining guidelines, templates and clinical triage reduced referrals challenged as incomplete or lacking sufficient information; findings were preliminary. | Build specialty-specific request templates, triage and a clear return-for-clarification workflow. | Pilot across 13 practices; not proof for acute inpatient consultations or a Mexican public hospital. |
| R-12 | Follow-up Actions on Electronic Referral Communication in a Multispecialty Outpatient Setting (2010) | Retrospective referral analysis | Despite electronic transmission, unexplained follow-up gaps persisted in a subset of referrals. | Require explicit acceptance, response, requester acknowledgement, task owner and escalation; message delivery alone is not closure. | Single US setting and outpatient referral cohort. |
| R-13 | AHRQ PSNet, Patient Safety in the Ambulatory Care Setting | Patient-safety synthesis | Failure to close diagnostic referral/result loops can delay diagnosis and treatment; reminders and IT alone may not solve low-reliability process design. | Model closed-loop responsibility for tests, referrals and results; create actionable queues and escalations. | Ambulatory synthesis; local workflow validation needed. |
| R-14 | Mathes et al., Pay for Performance for Hospitals, Cochrane Database of Systematic Reviews (2019) | Cochrane systematic review | Evidence for hospital pay-for-performance impact on outcomes, quality, equity and resource use was very low certainty or unavailable; effects may be small. | Do not assume financial incentives improve clinical documentation or patient outcomes. | Evidence concerns hospital P4P, not a specific MEDFLOW documentation prompt. |
| R-15 | Understanding the Intervention and Implementation Factors Associated With Benefits and Harms of Pay-for-Performance Programs in Healthcare (VA Evidence Synthesis, 2015) | Evidence synthesis | Reports concerns about gaming, exception reporting and risk selection; emphasizes stakeholder involvement and precise, simple, evidence-based, realistic measures. | Any incentive must have audit, case-mix, exception review and balancing measures; avoid raw provider scores. | Gaming evidence was limited; potential risks are not proof that every incentive causes gaming. |
| R-16 | AHRQ / National Academies diagnostic safety recommendations | Consensus and patient-safety guidance | Non-punitive team-based analysis, feedback, psychological safety and system-level learning support diagnostic improvement. | Use service/team learning loops and private supportive feedback rather than punitive individual rankings. | Recommendations require implementation and outcome evaluation. |
| R-17 | Advancing Knowledge in Evaluating the Clinical Impact of LLM-Based Clinical Text Summarization (2026) | Narrative review | Clinical summarization errors may propagate misinformation and create patient-safety risks; evaluation should cover utility, failures, safety and bias. | Evaluate clinical impact and traceability, not only readability or language metrics. | Narrative review; rapidly evolving models and evaluation methods. |
| R-18 | Large Language Models With Temporal Reasoning for Longitudinal Clinical Summarization and Prediction (2025) | Empirical model evaluation | Longer context can improve data integration but does not consistently improve clinical reasoning; temporal progression and rare disease prediction remain difficult. | Preserve structured time and evidence; do not use context-window size as proof of longitudinal understanding. | Tested datasets/tasks and model families do not represent every hospital population. |
| R-19 | Computable Longitudinal Patient Journeys From Structured and Unstructured EHR Data (Nature Medicine, 2026) | Research framework / multi-system EHR analysis | Demonstrates a framework combining structured and unstructured EHR data, atomic evidence-backed statements, ontology mapping and longitudinal patient-centered knowledge graphs. | Evaluate a longitudinal evidence graph as an analytical read model, keeping source facts, mapping and derived claims separate. | Research resource and methods are not a validated production diagnostic service; data access and task populations are specific. |
| R-20 | Clinician Acceptance of Large Language Model–Generated Discharge Summaries (JAMA Network Open, published 17 Nov 2026) | Multi-site comparative evaluation | Twelve physicians evaluated 1,294 summaries from five London hospitals. LLM-generated summaries were noninferior and more often approved with no/minor edits, but only 50.8% were approved without edits; hallucinations were reported in 6.0% of LLM summaries. Authors call for clinician oversight and source-provenance mechanisms. | Use AI to create source-linked drafts and summaries with clinician review; never auto-sign or silently promote a generated note. | Retrospective evaluation in one UK hospital network, specific model/workflow, not proof for Mexican Spanish inpatient evolution notes. |
| R-21 | Feasibility and Acceptability of an LLM-Based EHR Summarization Tool in Inpatient Care (2026) | Clinical implementation / usability study | Providers rated summaries as useful; hallucinations were detected in a subset of summaries during routine use. | Run institution-specific shadow-mode evaluation and retain an explicit error-report/review pathway. | Early implementation study; limited sample and not a patient-outcome trial. |
| R-22 | Systematic Temporal Extraction Pipeline for Medical Concepts in Clinical Notes (2023) | NLP methods study | Extracting a diagnosis mention from one encounter is not enough to reconstruct whether a condition is active over time; temporal status and events must be modeled. | Require event-time, status history and temporal relations for disease/progress analytics. | Demonstrated on selected clinical concepts and datasets, not a universal disease model. |
| R-23 | HL7 FHIR R5 Encounter / EncounterHistory | Normative specification | Encounter represents actual care activity including admission, stay, discharge and location; EncounterHistory addresses changes over time. There is no single universal rule for what counts as "admitted"; institutions and local workflows define it. | Version the institutional ADT/occupancy definitions and partner mappings; do not infer occupancy from one status field without local rules. | FHIR R5 semantics do not mean every partner implements R5 or EncounterHistory. |
| R-24 | HL7 FHIR R5 Group | Normative specification | Group is appropriate for defined cohorts; FHIR notes that a Group is preferable to List when a population of patients is meant to support downstream measures/observations. | Use Group or partner-compatible cohort representations for governed patient populations, not arbitrary UI-only lists. | Internal census read models may need separate implementation and version mappings. |
| R-25 | HL7 FHIR R5 Measure / MeasureReport | Normative specification | Measure defines computable quality/population measure logic; MeasureReport carries results for individuals, subject lists or summary populations. | Version census definitions and calculations; expose numerator/denominator and subject list with a standard mapping where appropriate. | A Measure requires explicit logic/terminology and local implementation; a report is not automatically clinically valid. |
| R-26 | GEMINI: Assessing Quality of Clinical and Administrative Data Extracted From Hospitals (2021) | Multi-hospital data quality study | Demonstrates iterative computational assessment, cross-site harmonization, validation and re-extraction of hospital data. | Make census data-quality and reconciliation a first-class pipeline rather than trusting extracts by default. | Specific Canadian hospitals and research dataset; local validation still required. |

## 3. What the evidence supports — and what it does not

### Supported design conclusions
- A longitudinal view should preserve temporal semantics and evidence links.
- Clinical documentation should be meaningful, current and attributable, not simply longer.
- Structured data and narrative each contain useful information; neither should erase the other.
- Requests should carry an explicit question and the minimum context needed for triage, while remaining sensitive to urgency.
- The return-for-clarification path should be closed-loop and should not silently transfer responsibility.
- Automated summaries may improve clinician-facing draft quality, but human review and source verification remain necessary.
- Census definitions must have explicit time, denominator, source authority, freshness and reconciliation.
- Team-based feedback and system improvement have a stronger rationale than punitive individual documentation scores.

### Not established by the evidence
- That lack of documentation is the leading cause of Mexican hospital lawsuits.
- That every consultation should be blocked until a complete differential diagnosis is written.
- That a universal score can reliably measure the quality of a clinician's reasoning.
- That more note text improves diagnostic accuracy.
- That all copy-forward should be prohibited.
- That LLM summaries are safe across specialties, ages, language variants, emergency settings or Mexican hospitals.
- That any single FHIR version or resource can provide a complete real-time hospital census.
- That automated disease extraction can establish a confirmed diagnosis without professional review.

## 4. Criteria for MEDFLOW

The evidence points to these implementation rules:
1. Improve source information availability and context assembly before demanding more typing.
2. Require only transaction-critical, risk-justified fields; use contextual prompts for the rest.
3. Allow emergency bypass with a concurrent follow-up task.
4. Distinguish missing, unknown, not assessed, not applicable, declined and negative.
5. Make specialist returns precise, auditable and time-bound; distinguish missing context, out-of-scope, clinically not indicated and capacity.
6. Treat AI prose as a draft and preserve source spans/version lineage.
7. Use patient, service and population census definitions that can be reproduced and reconciled.
8. Measure balancing harms and user burden as well as completion/quality.
9. Do not deploy individual rewards or penalties until prospective, institution-approved evaluation shows net benefit and no material inequity or gaming.
10. Reassess evidence and policy versions periodically.

## 5. Source links

1. NOM-004-SSA3-2012, DOF: https://www.dof.gob.mx/nota_detalle.php?codigo=5272787&fecha=15/10/2012
2. NOM-024-SSA3-2012 registry: https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/
3. AHRQ ED diagnostic error review: https://www.ncbi.nlm.nih.gov/books/NBK588120/
4. National Academies, Improving Diagnosis in Health Care: https://www.nationalacademies.org/read/21794
5. Graber et al., Diagnostic Error in Internal Medicine: https://jamanetwork.com/journals/jamainternalmedicine/fullarticle/486642
6. AHRQ clinical reasoning checklists evidence: https://www.ahrq.gov/diagnostic-safety/resources/issue-briefs/dxchecklists-6.html
7. Hard-stop alert systematic review: https://pubmed.ncbi.nlm.nih.gov/30239810/
8. Copy/paste safety systematic review: https://pmc.ncbi.nlm.nih.gov/articles/PMC5373750/
9. Duplicate information in EHR study: https://pmc.ncbi.nlm.nih.gov/articles/PMC9513649/
10. AHRQ PSNet copy/paste analysis: https://psnet.ahrq.gov/web-mm/copy-and-paste-notes-and-autopopulated-text-electronic-health-record
11. Evidence-based referral management pilot: https://www.cambridge.org/core/journals/primary-health-care-research-and-development/article/an-evidencebased-referral-management-system-insights-from-a-pilot-study/C874FD56FB69BBF3A6F2F55B9BBA6BC2
12. Electronic referral follow-up: https://pubmed.ncbi.nlm.nih.gov/20848235/
13. AHRQ ambulatory patient safety: https://psnet.ahrq.gov/perspective/patient-safety-ambulatory-care-setting
14. Cochrane hospital pay-for-performance: https://www.cochrane.org/evidence/CD011156_pay-performance-payment-or-penalty-methods-encourage-hospitals-increase-quality-care
15. VA evidence synthesis on incentives: https://www.hsrd.research.va.gov/publications/esp/FinancialIncentives.pdf
16. AHRQ diagnostic safety psychological safety: https://www.ahrq.gov/diagnostic-safety/resources/issue-briefs/dxsafety-psychological-safety-4.html
17. Clinical LLM summarization evaluation review: https://pubmed.ncbi.nlm.nih.gov/42174918/
18. Longitudinal clinical summarization / temporal reasoning: https://pmc.ncbi.nlm.nih.gov/articles/PMC12702291/
19. Nature Medicine longitudinal patient journeys: https://www.nature.com/articles/s41591-026-04695-x
20. JAMA Network Open 2026 discharge summaries: https://jamanetwork.com/journals/jamanetworkopen/fullarticle/2856756
21. Inpatient EHR summarization tool study: https://pubmed.ncbi.nlm.nih.gov/43064362/
22. Temporal extraction of medical concepts: https://pmc.ncbi.nlm.nih.gov/articles/PMC10785919/
23. FHIR R5 Encounter: https://hl7.org/fhir/R5/encounter.html
24. FHIR R5 Group: https://hl7.org/fhir/R5/group.html
25. FHIR R5 Measure: https://hl7.org/fhir/R5/measure.html
26. FHIR R5 MeasureReport: https://hl7.org/fhir/R5/measurereport.html
27. GEMINI hospital data quality: https://pmc.ncbi.nlm.nih.gov/articles/PMC7936532/
