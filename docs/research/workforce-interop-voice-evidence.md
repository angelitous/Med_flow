# MEDFLOW — Evidence register for workforce coordination, interoperability and voice capture

**Review date:** 2026-12-18
**Purpose:** architectural evidence and standards traceability for the interdisciplinary-workforce, integration and voice-capture workstreams.
**Status:** engineering evidence register, not a formal systematic review, legal opinion, certification or vendor endorsement.

## 1. Executive conclusions

1. The hospital collaboration problem is best modeled as a combination of workforce identity, professional role, time-bounded assignment, patient/encounter relationship, care-team membership, on-call service directory and governed task/communication workflows. A single job-title field or global role-based access control is insufficient.
2. FHIR provides a common resource language, but FHIR alone does not define a complete hospital interoperability deployment. MEDFLOW needs partner-specific implementation guides, IHE workflow profiles, terminologies, transport/security controls and source-of-truth agreements.
3. Laboratory and imaging require different interface workflows. IHE PaLM LTW supports laboratory order/specimen/result continuity; IHE Radiology Scheduled Workflow.b bridges HL7-based registration/order/scheduling systems with DICOM modality and PACS workflows.
4. A secure hospital message, specialist consultation, operational task and clinical handoff are different business objects. Their receipt, acknowledgement, acceptance and closure states must not be conflated.
5. Voice should be first-class at the point of care, but not always-on by default. Clinical ASR has real and variable errors; candidate-level human review, source spans, immutable versions and domain authorization are mandatory for clinical facts.
6. The existing on-prem modular-monolith baseline remains appropriate until measured integration volume, operational isolation or independent release requirements justify a separately deployed engine/worker. Commercial interoperability platforms should be evaluated as alternatives, not copied by name.

## 2. Evidence-to-decision register

| Ref | Evidence / publication | Evidence type | What it supports | MEDFLOW decision | Limitation |
|---|---|---|---|---|---|
| E-01 | HL7 FHIR Release 5.0.0, official specification | Normative specification | Structured resources and REST interactions for clinical and administrative data | Use FHIR resource semantics at adapter boundaries; pin profile/release per partner | A specification does not prove that a partner implements a profile correctly |
| E-02 | IHE ITI Mobile Care Services Discovery (mCSD) v4.0.0 | Published IHE profile | Discovery and update of interconnected service, provider, organization and location resources; explicitly based on FHIR R4 | Use mCSD concepts for hospital service/specialist directory where the counterpart supports it | mCSD is not an on-call rota, credentialing authority or physical-presence sensor |
| E-03 | IHE PaLM Technical Framework, Volume 1, Rev. 11.0 (2024) | Published IHE technical framework | Laboratory Testing Workflow continuity of order and patient data, specimen collection/acceptance, result/reporting | Build a dedicated laboratory adapter and specimen/result lifecycle | The partner's actual LIS version, local codes and supported transactions must be verified |
| E-04 | IHE Laboratory Testing Workflow profile | Published IHE profile summary | Ordering, scheduling, processing and result reporting across clinical and laboratory systems | Use LTW as the integration baseline, not a custom generic lab status API | Additional profiles may be required for analyzers, automation or POCT |
| E-05 | IHE Radiology Scheduled Workflow.b | Published IHE profile | Consistency from registration and ordering through scheduling, acquisition, storage and viewing; HL7 v2.5.1 and DICOM workflow linkage | Use an explicit RIS/modality/PACS workflow adapter and patient/order reconciliation | Exact actor grouping and options vary among installed systems |
| E-06 | DICOM PS3.18 2026c, Web Services | Normative imaging standard | DICOM REST services and query/retrieve/store interactions | Use QIDO-RS, WADO-RS and STOW-RS where supported by the PACS/VNA | DICOMweb does not supply application-level authorization or prove safe access design |
| E-07 | IEC 80001-1:2021 | International standard | Organization-level risk management before, during and after integrating medical devices / connected health software into health IT infrastructure | Treat device integration as a safety/effectiveness/security workstream with clinical, biomedical and IT stakeholders | Requires institution-specific risk assessment and implementation; purchasing the standard is not certification |
| E-08 | NIST SP 800-207 (2020), Zero Trust Architecture | Government architecture guidance | No implicit trust based solely on LAN location or asset ownership; authenticate and authorize subjects and devices | Do not equate hospital Wi-Fi/VLAN membership with user or device authority | General cybersecurity architecture; adapt to Mexican law and hospital risk model |
| E-09 | InterSystems IRIS for Health public product material | Commercial product architecture reference | Commercial healthcare platforms support broad sets of HL7 v2, FHIR, IHE, CDA, DICOM and transformation functions | Use for build-vs-buy feature comparison and operational requirements | Vendor claims are not independent comparative benchmarks; no product selection is made |
| E-10 | Orthanc DICOMweb plugin documentation | Open-source implementation reference | Reference implementation of DICOMweb services such as QIDO-RS, WADO-RS and STOW-RS | Useful interoperability test/development reference for imaging | Feature coverage is partial; AGPL license obligations require legal review before bundling/redistribution |
| E-11 | Ng et al., “Evaluating the Performance of Artificial Intelligence-Based Speech Recognition for Clinical Documentation: A Systematic Review,” BMC Medical Informatics and Decision Making (2025), DOI 10.1186/s12911-025-03061-0 | Systematic review | Clinical ASR performance varies across controlled dictation and conversational settings; medical vocabulary, accents and speakers matter | Benchmark the actual Spanish-Mexico hospital workflow, not a generic word-error claim | Included studies and systems are heterogeneous; WER is not patient-safety evidence |
| E-12 | Nature npj Digital Medicine (2025), DOI 10.1038/s41746-025-01622-1 | Evaluation framework / empirical study | Errors in ASR, diarization and note generation can propagate into generated clinical documentation | Preserve source spans, speaker uncertainty and version lineage; evaluate the full pipeline | Study sample and task design do not establish performance for MEDFLOW or Mexico |
| E-13 | “Evaluating the Quality and Safety of Ambient Digital Scribe Platforms Using Simulated Ambulatory Encounters,” Mayo Clinic Proceedings: Digital Health (Dec. 2025), DOI 10.1016/j.mcpdig.2025.100292 | Multi-platform simulated encounter evaluation | Across five platforms and fourteen simulated encounters, note error varied substantially; the study reported mean note error of 26.3%, with some transcript errors propagating into notes | Require objective, platform-specific, clinical task-level benchmarking and clinician review | Small simulated sample; do not generalize the numerical result to all vendors or clinical settings |
| E-14 | Atiku et al., “Assessing the Reliability, Accuracy, and Relevance of Artificial Intelligence Speech Recognition for Clinical Documentation: A Scoping Review,” Journal of Evaluation in Clinical Practice (Jun. 2026), DOI 10.1111/jep.70460 | Scoping review of 32 included studies | WER ranged from moderate in dictated notes to very high in conversational/emergency contexts; deletions, substitutions and medication misrecognition occurred; authors caution that unsupervised use is unsafe | Push-to-talk, structured domain candidates, review and clinical-error metrics are mandatory | Evidence search covered 2008–2025; methods and use cases were heterogeneous |
| E-15 | “Quality of Clinical Notes Created by Ambient Listening Generative AI: Pragmatic Prospective Pilot Study,” JMIR Medical Informatics (17 Apr 2026), DOI 10.2196/86474 | Pragmatic prospective pilot | In 356 physician-reviewed notes from a 7,545-note pilot, omissions were identified in 18%, hallucinations in 11.5%, accidental inclusions in 9.3%; 5.3% contained at least one error rated serious/imminent if uncorrected | Keep ambient/scribe output as unapproved drafts and use reviewer controls and severe-error metrics | Only 4.7% of generated notes were evaluated; single institutional pilot; not a universal failure rate |
| E-16 | Mexico General Health Law reform published in DOF 15 Jan 2026, Chapter VI Bis, Arts. 71 Bis–71 Octies | Federal law | Defines digital health and includes secure information exchange between professionals/establishments for continuity, interconsultations with specialists, infrastructure, training, security and evaluation | Treat interoperability, specialist consultation, training and security as first-class product requirements | Implementation guidelines, institution-specific applicability and current legal interpretation require counsel and official monitoring |
| E-17 | NOM-024-SSA3-2012 official standards registry | Mexican official standards registry | The registry displays NOM-024 as vigente for electronic health record systems and health information exchange | Maintain Mexican standards traceability and partner exchange conformance | Registry status must be rechecked at deployment and any applicable modification |
| E-18 | NOM-004-SSA3-2012 official standards registry | Mexican official standards registry | The registry displays NOM-004 as vigente for the clinical record | Clinical-document lifecycle, author, integrity, access, archive and confidentiality must be governed | This is a dated registry check, not a complete legal applicability analysis |
| E-19 | DOF decree 20 Mar 2025 issuing current public-sector and private-sector personal-data laws | Federal legislation | Public and private data-protection regimes are distinct and must not be collapsed into one generic customer agreement | Use institution-specific controller/processor roles, legal basis, purposes, transfers, retention, rights and incident workflows | Legal analysis must be done by qualified counsel for each institution, state/federal context and contract |

## 3. Evidence and implementation mapping

### Workforce, service directory and secure communication
- E-02 supports the directory resource model: Organization, HealthcareService, Location, Practitioner and PractitionerRole. The operational roster, supervisor, shift and on-call route are institution-specific extensions with their own authority and freshness.
- E-08 supports server-side identity/context checks for each patient resource, not trust based on the hospital LAN.
- The legal and clinical semantics of a message are different from a consultation, Task, ServiceRequest and clinical handoff. The architecture therefore persists separate object models and requires explicit recipient acceptance for transfer of responsibility.

### Diagnostics and integration
- E-01 provides resource semantics, including ServiceRequest, Specimen, Observation, DiagnosticReport, ImagingStudy, Provenance and AuditEvent.
- E-03/E-04 support laboratory-specific identity/order/specimen/result tracking.
- E-05/E-06 support the distinction between RIS workflow, modality acquisition, PACS object custody and the web retrieval layer.
- E-07 requires a separate medical-device risk process; a connected device is not merely another API.
- E-09/E-10 provide implementation references for build-vs-buy and sandbox testing, not mandatory dependencies.

### Voice capture and clinical quality
- E-11/E-12 show that a dictation benchmark does not establish conversational or ambient performance.
- E-13/E-14/E-15 reinforce that note-level defects can persist even when the transcription or overall quality score looks acceptable.
- MEDFLOW therefore requires separate measurement for WER, omissions, unsupported additions, negation, temporality, laterality, medication/dose/unit errors, critical-value errors, identity-linking errors and reviewer corrections.
- Do not compare different studies or vendors by one WER number unless language, speaker count, recording environment, task, reference transcript and error scoring are comparable.

### Mexico deployment
- E-16 is a relevant current legislative driver for digital health, secure exchange, continuity, specialist interconsultations and staff training. These principles support the product direction; they do not make MEDFLOW compliant by design.
- E-17/E-18 must be rechecked through official registries before pilot and every major release.
- E-19 requires separate public-sector/private-sector data governance. Audio, transcripts, messages, clinical documents and staff records each need a defined purpose, access scope, retention and lawful processing route.

## 4. Standards/version strategy

Do not select one global version number for every integration. The actual installed counterpart controls the contract. Each integration profile must record:
- standard and release;
- implementation guide and canonical URL;
- message/resource set and required fields;
- terminology systems and versions;
- transport, authentication and certificate profile;
- partner endpoint capability statement;
- directionality, source authority and correction policy;
- conformance-test package and version;
- supported transactions, known gaps and approved exceptions.

For example, IHE mCSD v4.0.0 is explicitly based on FHIR R4. That is a reason to use R4 for that interface even if another MEDFLOW API offers a later FHIR release. A canonical internal model should not force partners to upgrade.

## 5. Product/architecture examples: what to learn, what not to copy

| Example | What it demonstrates | MEDFLOW lesson | What not to assume |
|---|---|---|---|
| InterSystems IRIS for Health | Mature commercial integration platform and data transformation across healthcare standards | Broad hospital interoperability needs a dedicated gateway, mapping, monitoring, security and support model | That MEDFLOW must purchase it or use one vendor's internal architecture |
| Orthanc | Open-source DICOM server and DICOMweb plugin | Can be used as a reference implementation/test endpoint to validate imaging exchange | That its plugin fully implements every feature or that licensing is irrelevant |
| OpenMRS / modular clinical systems | Extensible core plus separately packaged clinical/service modules | Explicit module boundaries and APIs help adapt to institution workflows | That a demo module architecture proves a full public-hospital production workflow |
| IHE Connectathon ecosystem | Multi-vendor conformance testing against published profiles | MEDFLOW should test adapters against profiles and partner implementations, not only unit-test its own code | That profile support automatically guarantees a safe end-to-end deployment |

## 6. Open research questions before production

1. Which hospital system is the master patient index and which system owns ADT events?
2. Which LIS, RIS and PACS products/versions are installed, and which IHE/HL7/DICOM profiles do they actually support?
3. Is the institution willing to designate MEDFLOW as authoritative for tasks, internal secure messaging, transport, roster or bed assignment, or should MEDFLOW initially project those domains from other systems?
4. Which approved IdP, credential registry and shift/on-call source will be used?
5. Which Spanish-Mexico acoustic models and microphones perform acceptably across emergency, ward, outpatient, nurse station and noisy transport conditions?
6. Does the institution allow audio retention, and what is the legal basis, notice, retention class, custody and deletion rule by workflow?
7. What is the target RPO/RTO for structured records, audio/media objects, key material, messaging and integration queues?
8. What are the measurable safety thresholds for critical omissions, medication/dose errors, wrong-patient linkage and unacknowledged critical results?

These questions require partner discovery and institutional evidence; this architecture intentionally does not invent answers.

## 7. Source links

1. HL7 FHIR R5: https://hl7.org/fhir/
2. IHE mCSD v4.0.0: https://profiles.ihe.net/ITI/mCSD/volume-1.html
3. IHE PaLM TF Rev. 11.0: https://www.ihe.net/uploadedFiles/Documents/PaLM/IHE_PaLM_TF_Vol1.pdf
4. IHE Laboratory Testing Workflow: https://wiki.ihe.net/index.php/Laboratory_Testing_Workflow
5. IHE Scheduled Workflow.b: https://wiki.ihe.net/index.php/Scheduled_Workflow.b
6. DICOM PS3.18 2026c: https://dicom.nema.org/Medical/dicom/2026c/output/html/part18.html
7. IEC 80001-1:2021: https://webstore.iec.ch/en/publication/34263
8. NIST SP 800-207: https://csrc.nist.gov/pubs/sp/800/207/final
9. InterSystems IRIS for Health: https://www.intersystems.com/products/intersystems-iris-for-health/
10. Orthanc DICOMweb: https://www.orthanc-server.com/static.php?menu=resources&page=dicomweb
11. Ng et al. 2025 systematic review: https://doi.org/10.1186/s12911-025-03061-0
12. Nature npj Digital Medicine 2025: https://doi.org/10.1038/s41746-025-01622-1
13. Mayo Clinic Proceedings: Digital Health 2025: https://doi.org/10.1016/j.mcpdig.2025.100292
14. Atiku et al. 2026 scoping review: https://doi.org/10.1111/jep.70460
15. JMIR Medical Informatics 2026 pilot: https://doi.org/10.2196/86474
16. DOF, General Health Law reform, 15 Jan 2026: https://dof.gob.mx/2026/PRESREP/PRESREP_150126_02.pdf
17. NOM-024 official registry: https://platiica.economia.gob.mx/normalizacion/nom-024-ssa3-2012/
18. NOM-004 official registry: https://platiica.economia.gob.mx/normalizacion/NOM-004-SSA3-2012/
19. DOF public and private data-protection laws, 20 Mar 2025: https://dof.gob.mx/nota_detalle.php?codigo=5752569&fecha=20/03/2025
