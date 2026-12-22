# MEDFLOW Core architecture — structured scoping review protocol and interim findings

**Review status:** interim, targeted scoping review; not a completed PRISMA systematic review  
**Search window:** 2015–2026, with foundational work where required  
**Project context:** institution-controlled on-premises integrated hospital operating system; public healthcare institutions in Mexico.

## 1. Research question

Which software architecture, persistence, transaction, workflow, interoperability, identity and simulation patterns have the strongest evidence and most defensible trade-offs for an integrated hospital information system that must operate within an institution-controlled network, tolerate disconnection, protect patient information and remain operable by constrained local teams?

Subquestions:

1. What evidence supports modular monoliths, service-oriented systems, microservices, event-driven designs and local-first deployment in health information systems?
2. Which transaction and recovery patterns preserve correctness under duplicate delivery, concurrent writes, crash/restart and network partitions?
3. How should clinical provenance, human approval, patient identity ambiguity and workflow responsibility be represented?
4. How valid are synthetic healthcare records and operational simulations for different intended claims?

## 2. Protocol and eligibility

Use a PRISMA-ScR-inspired workflow for the next full review: database-specific queries, search date, deduplication, title/abstract screening, full-text screening, exclusion reasons, citation chasing and charting. Include peer-reviewed original studies, systematic/scoping reviews, reference architectures, standards/specifications and official technical documentation where relevant. Exclude unsourced vendor claims and studies without sufficient method detail from strong evidence claims. Include older foundational publications only where later sources depend on them.

**Current limitation:** this first pass used accessible bibliographic/search records and DOI/source verification. It did not execute licensed searches in Scopus, Web of Science, IEEE Xplore, ACM Digital Library or institutional MEDLINE subscriptions, and it did not obtain every full text. Therefore no claim of exhaustive retrieval, PRISMA-compliant screening count or publication-bias assessment is made.

## 3. Search concepts

Combine controlled vocabulary and title/abstract terms in the following families:

- `hospital information system`, `health information system`, `EHR`, `HIS`, `clinical information system`;
- `modular monolith`, `microservices`, `service-oriented architecture`, `modular architecture`, `ports and adapters`, `hexagonal architecture`;
- `on-premises`, `edge`, `offline`, `disconnected`, `local-first`, `intermittent connectivity`;
- `transactional outbox`, `inbox`, `idempotency`, `optimistic concurrency`, `event sourcing`, `CQRS`, `saga`, `eventual consistency`;
- `discrete-event simulation`, `healthcare workflow simulation`, `capacity planning`, `queueing`;
- `synthetic EHR`, `synthetic patient`, `data validity`, `clinical quality measure`;
- `workflow`, `patient safety`, `handoff`, `provenance`, `human factors`, `authorization`, `multi-tenancy`.

Search sources targeted for the complete protocol: PubMed/MEDLINE, IEEE Xplore, ACM DL, Scopus, Web of Science, SpringerLink, ScienceDirect and Google Scholar for backward/forward citation discovery. Record exact platform syntax and export date per database in the next iteration.

## 4. Evidence included in this interim pass

| Reference | Method / contribution | MEDFLOW relevance | Transferability limit |
|---|---|---|---|
| Casanova et al. (2025), *Architectural patterns for health information systems: a systematic review*, DOI `10.3389/fdgth.2025.1694839` | Systematic review of reported HIS architecture patterns. | Establishes architectural diversity and recurring modular/service patterns. | Pattern frequency in a literature corpus does not prove suitability for a specific on-prem public hospital. |
| Bathelt et al. (2025), *Application of Modular Architectures in the Medical Domain: A Scoping Review*, DOI `10.1007/s10916-025-02158-3` | Scoping review of modular architectures in the medical domain. | Supports explicit modular boundaries; highlights practical integration and communication costs. | Does not establish that independent deployment is required for every bounded context. |
| Al-Qora'n & Al-Said Ahmad (2025), *Modular Monolith Architecture in Cloud Environments: A Systematic Literature Review*, DOI `10.3390/fi17110496` | Systematic review of an emerging modular-monolith pattern. | Provides a counterpoint to default microservice selection. | Cloud-oriented, emerging and fragmented evidence; transfer to local hospital networks is an architectural hypothesis. |
| Walonoski et al. (2018), *Synthea*, DOI `10.1093/jamia/ocx079` | Describes generation of synthetic patients and EHRs with inspectable models. | Supports synthetic fixture generation and repeatable development data. | Synthetic generation does not guarantee clinical realism, external validity or valid quality metrics. |
| Chen et al. (2019), *The validity of synthetic clinical data*, DOI `10.1186/s12911-019-0793-0` | Validation study comparing selected clinical quality measures in Synthea-generated data with external measures. | Demonstrates that synthetic-data validity varies by variable/measure; supports explicit limits. | One generator/cohort and selected measures; not a universal benchmark for synthetic data. |
| Vázquez-Serrano et al. (2021), *Discrete-Event Simulation Modeling in Healthcare: A Comprehensive Review*, DOI `10.3390/ijerph182212262` | Review of 231 healthcare DES studies. | Supports DES as a method for dynamic workflow/capacity questions. | Does not supply calibrated MEDFLOW/Mexico hospital arrival or service-time parameters. |
| Zhang et al. (2018), *Application of discrete event simulation in health care: a systematic review*, DOI `10.1186/s12913-018-3456-4` | Systematic review of DES applications. | Supports representing resources, queues and care process dynamics. | Heterogeneous studies and site-specific inputs. |
| Monks et al. (2019), STRESS guideline, DOI `10.1080/17477778.2018.1442155` | Reporting guideline for empirical simulation studies. | Supports transparent model description, assumptions, verification and validation. | Reporting compliance does not itself validate a model. |
| PRISMA-ScR (2018), DOI `10.7326/M18-0850` | Scoping-review reporting guidance. | Defines a reproducible screening/reporting approach for the full literature review. | The current targeted pass is not a completed PRISMA-ScR review. |

## 5. Important bibliographic correction

The uploaded prompt associated *The validity of synthetic clinical data* with DOI `10.1093/jamiaopen/ooy012`. The matching validation paper is Chen et al. (2019), DOI `10.1186/s12911-019-0793-0`. The `10.1093/jamiaopen/ooy012` identifier resolves to a different JAMIA Open article on the `tableone` package, not the Synthea validation study. Retain the corrected DOI in the evidence register and do not cite the mismatched identifier as synthetic-data validation evidence.

## 6. Interim synthesis

- The literature supports modularity and interoperability as important health-IT design concerns, but does not establish one globally optimal deployment topology.
- Microservices can improve independent deployment and fault isolation, but also introduce service networking, distributed transaction, observability, deployment and staffing overhead. Those costs matter in on-premise hospitals with constrained local operations.
- A modular monolith with domain-owned write models and ports/adapters is the most conservative starting hypothesis for MEDFLOW. Bounded local workers can be independently deployed without immediately splitting the domain into network services.
- Use the transactional outbox where an event must follow a committed database change. Delivery is at-least-once; consumers must deduplicate and apply effects idempotently. “Exactly once” across independent stores is not assumed.
- CQRS is selective for projections, dashboards and query shapes. Event sourcing is not a default: append-only evidence and audit history can satisfy lineage requirements without making every state transition an event-sourced aggregate.
- DES is suitable for investigating queues, staffing/resource constraints and bottleneck sensitivity, but only after assumptions are calibrated and face-validated. Synthetic parameter sweeps reveal model behavior, not actual hospital capacity.
- Synthetic clinical data are suitable for exercising software and data contracts. They are not a substitute for representative clinical datasets, prevalence, outcomes or clinical validation.

## 7. Next full-review requirements

1. Run reproducible licensed database searches and retain exported records/query logs.
2. Screen independently with duplicate adjudication and record full-text exclusion reasons.
3. Chart architecture topology, deployment setting, institution type, interfaces, data model, transaction guarantees, fault model, evaluation method, metrics, sample/workload, limitations and implementation availability.
4. Separate health-IT architecture evidence from general distributed-systems pattern documentation.
5. Assess risk of bias/transferability and distinguish measured results from author claims.
6. Update this review when primary studies on disconnected public hospitals, modular-monolith operations and clinical workflow safety are found.
