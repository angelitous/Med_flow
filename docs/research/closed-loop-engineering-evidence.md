# Evidence basis for MEDFLOW's closed-loop engineering programme

**Review date:** 2026-12-22  
**Scope:** socio-technical health IT, digital health evaluation, and clinical AI lifecycle. This is an initial evidence base, not a formal systematic review.

## Engineering consequences

### Hospital systems are socio-technical

Sittig and Singh describe eight interdependent dimensions of health IT: hardware/software infrastructure, clinical content, human-computer interface, people, workflow/communication, internal organization, external rules, and measurement/monitoring. MEDFLOW acceptance must assess the interaction among software, workforce, workflows, institutional policy, infrastructure, and measurement. A passing unit test cannot close a hospital workflow.

### Digital health must be assessed in context

The WHO digital-health guideline evaluates benefits, harms, acceptability, feasibility, resource use, and equity, and cautions that digital interventions do not replace a functioning health system. MEDFLOW pilot gates therefore require local workflow discovery, resource measurement, human acceptance, and institutional ownership.

### Clinical AI needs staged, human-centred evaluation

DECIDE-AI addresses early-stage clinical evaluation in live settings, including safety and human factors. FUTURE-AI proposes a risk-informed lifecycle across fairness, universality, traceability, usability, robustness, and explainability. IMDRF GMLP N88:2025 emphasizes understood intended purpose, multidisciplinary lifecycle work, sound software/security practices, clinically relevant independent testing, user information, and post-deployment monitoring.

Consequences for MEDFLOW:
- Models remain disabled, offline, shadow, or draft-only until task-specific evidence supports advancement.
- Updates require versioning, regression evaluation, drift/bias monitoring, rollback, and independent review.
- Physician feedback and outcome reconciliation are not training labels until outcome definitions, data-use purpose, leakage controls, and a validation protocol are approved.

### Select reporting guidance to match the study design

TRIPOD+AI is for transparent reporting of prediction-model development/evaluation. CONSORT-AI supports reporting of clinical trials involving AI. DECIDE-AI is for early-stage live evaluation. A reporting checklist does not establish safety or effectiveness.

## Selected references

**E1.** Sittig DF, Singh H. A new sociotechnical model for studying health information technology in complex adaptive healthcare systems. *Quality & Safety in Health Care*. 2010;19(Suppl 3):i68-i74. doi:10.1136/qshc.2010.042085. https://pubmed.ncbi.nlm.nih.gov/20959322/

**E2.** World Health Organization. *WHO guideline: recommendations on digital interventions for health system strengthening*. 2019. https://www.who.int/publications/i/item/9789241550505

**E3.** Vasey B, Nagendran M, Campbell B, et al. Reporting guideline for the early-stage clinical evaluation of decision support systems driven by artificial intelligence: DECIDE-AI. *Nature Medicine*. 2022;28:924-933. doi:10.1038/s41591-022-01772-9.

**E4.** FUTURE-AI consortium. FUTURE-AI: international consensus guideline for trustworthy and deployable artificial intelligence in healthcare. *BMJ*. 2025;388:e081554. doi:10.1136/bmj-2024-081554.

**E5.** Collins GS, Moons KGM, Dhiman P, et al. TRIPOD+AI statement: updated guidance for reporting clinical prediction models that use regression or machine learning methods. *BMJ*. 2024;385:e078378. doi:10.1136/bmj-2023-078378.

**E6.** IMDRF AIML Working Group. *Good Machine Learning Practice for Medical Device Development: Guiding Principles*. IMDRF/AIML WG/N88 FINAL:2025. 27 January 2025. https://www.imdrf.org/sites/default/files/2025-02/IMDRF_AIML%20WG_GMLP_N88%20Final.pdf

## Limitations

These sources inform engineering controls; they do not establish Mexican legal compliance, regulatory classification, institutional acceptance, or clinical validity of a specific MEDFLOW feature. A formal systematic review would require reproducible database searches, inclusion/exclusion criteria, quality appraisal, and evidence grading; that is not claimed here.
