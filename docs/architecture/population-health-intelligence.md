# MEDFLOW Population Health Intelligence — Architecture and Evidence

**Status:** implemented screening increment; institutional source commissioning and epidemiological validation remain gated.  
**Owner:** PISET / Operational Intelligence bounded context.  
**Deployment:** institution-controlled on-premises; no default central PHI replication.

## 1. Purpose

Population Health Intelligence (PHI) is the institution- and network-authorized analytical capability that identifies unmet need, access barriers, capacity mismatch and aggregate epidemiological changes that routine operational reporting may fail to expose. It complements, but does not replace, surveillance authorities, clinical judgment or public-health investigation.

The existing PISET domain is the owner of imported aggregate observations, source batches, measure snapshots and candidate alerts. This increment extends its candidate-signal engine; it does not create a second population database or write to patient-level clinical records.

## 2. Reference architecture and evidence

The architecture follows the Learning Health System (LHS) cycle: data capture → provenance/quality → analysis → interpretation → action → evaluation → feedback. LHS literature identifies legacy EHRs, registries, decision support, organizational learning and data-quality/provenance as core building blocks. The platform therefore uses existing domain-owned repositories and explicit adapters rather than replacing them with a central data lake.

- **LHS framework:** Foley et al., *A framework for understanding, designing, developing and evaluating learning health systems* (2023), DOI 10.1002/lrh2.10315.
- **LHS architecture:** *Architectural frameworks: defining the structures for implementing learning health systems* (2017), DOI 10.1186/s13012-017-0607-7.
- **Interoperability:** HL7 FHIR R4/R5 partner-specific profiles; Bulk Data asynchronous export for governed cohort-scale extraction. Bulk Data is transport/exchange, not legal authority or a substitute for downstream validation.
- **Analytical harmonization:** OMOP CDM v5.4 / OHDSI for observational research and reproducible cohort analysis; OMOP is not the transactional hospital record.
- **AI governance:** WHO *Ethics and governance of AI for health* (2021) and LMM guidance (2024); FUTURE-AI consensus (2025); TRIPOD+AI and DECIDE-AI for reporting and early clinical evaluation where predictive models are proposed.

## 3. Data planes and ownership

1. **Source systems:** HIS/ADT, LIS, RIS/PACS, pharmacy, workforce, resource ledgers, public-health registries and official statistics remain authoritative for the facts they originate.
2. **Institutional execution plane:** MEDFLOW domain adapters ingest approved, minimum-necessary data with source identifiers, source version, timestamps, terminology mapping and freshness metadata. Identifiable data stay inside the institution trust boundary.
3. **PISET analytical plane:** stores approved aggregate observations, import manifests, measure definitions, data-quality flags, candidate alerts and human review history. Each observation is tenant/facility/purpose scoped.
4. **Federated plane:** exchanges only explicitly authorized aggregates or opaque references. No default central patient-level replication.
5. **Research/clinical learning plane:** receives separate purpose-specific, approved and adjudicated records through the existing clinical-learning adapter. It is not fed automatically by population alerts.

## 4. Analytical contract

An observation must declare source, dataset, measure, unit, period, geography level/code, dimension, and where relevant a case definition and denominator source. Comparisons are restricted to the same source, geography level/code, measure, case definition, dimension and comparable period duration. Mixed sources, mixed geographies, incompatible periods, duplicate rows or ambiguous denominators are not silently pooled. Temporal baselines additionally remain isolated by dataset code, source-version identifier, denominator-source provenance and unit. Persisted candidate-alert fingerprints include the same provenance dimensions (plus geography, period, case definition and stratification) so distinct source releases or denominators cannot suppress one another through an idempotency collision. A source-version change starts a separate baseline until an explicit, reviewed harmonization policy permits continuity.

The initial signal increment implements a **review-only robust temporal count screen** for aggregate incident-case series:

- At least eight prior comparable periods.
- Same source, geographic unit, measure, dimension and case-definition reference.
- Period durations within three days.
- Median and median absolute deviation (MAD) as robust baseline summaries.
- Modified robust score using 1.4826 × MAD; candidate threshold 3.5.
- A conservative floor for zero-MAD baselines.
- Minimum cell size of five, consistent with the existing PISET aggregate-import disclosure floor.
- No output if a period is duplicated or ambiguous.

The versioned median/MAD engine is the sole owner of temporal anomaly screening; the former mean/standard-deviation heuristic was removed to prevent duplicate alerts with inconsistent thresholds. This is a deterministic descriptive screen, not a validated outbreak detector. It does not adjust for seasonality, population growth, reporting completeness, testing volume, delayed notifications or spatial autocorrelation. It is deliberately not presented as the Farrington algorithm or as a reproduction of a validated surveillance system. Farrington et al. (1996) and Noufaily et al. (2013) describe regression-based surveillance methods that explicitly address baseline structure and, in the later work, trends, seasonality, baseline reweighting and error structure. A future outbreak-surveillance capability must evaluate an appropriate count model against local historical data and prospective adjudicated events rather than relabel this screening heuristic. It must not be used to declare an outbreak, diagnose an individual, allocate resources automatically or initiate public communication. A qualified epidemiology/public-health reviewer must validate source coverage, case definition, denominator, reporting delay and local context.

## 5. Clinical learning boundary

The clinical learning loop remains separate:

prediction → physician feedback → observed outcome → independent adjudication → purpose/privacy eligibility → frozen dataset → offline training → independent evaluation → governance decision.

Population signals are not patient labels. Aggregate trends must never be expanded into patient-level diagnoses or used as pseudo-ground-truth. A physician's accept/reject action is immutable feedback evidence, not an automatic label. The existing adaptive clinical learning runtime keeps all candidates non-deployable until institution-approved validation and release gates are satisfied.



## 5A. Reference-confirmed clinical case-rate bridge

The PISET clinical case-rate bridge is a pure aggregate projection, not a patient-level connector. Its `buildAuthorizedClinicalCaseRateImportCommand` adapter produces a homogeneous, validated `disease_cases` import command, and `createPisetClinicalCaseRateImport` persists it through the canonical PISET repository path. No alternate persistence path or new endpoint is introduced. Its input contract is strictly allowlisted and contains only an institution-approved case definition/version, municipality/geographic code, period, aggregate incident numerator, population denominator, source/version/watermark, reference-standard quality, and active purpose/privacy attestations. Unknown fields (including patient identifiers, encounter references, free-text notes or individual records) are rejected.

The projection requires:

- a versioned institution-approved case definition with approver and approval timestamp;
- a validated source and current source watermark;
- a reference-confirmed numerator using an accepted reference standard;
- a non-expired purpose-specific quality or research authorization;
- a non-expired privacy assessment;
- a positive, explicitly sourced population denominator;
- a minimum numerator of five by default, with smaller cells suppressed before any rate is emitted.

The rate is `incident_case_count / population_denominator × 100,000`. It retains numerator, denominator, source and definition versions for audit. The rate engine verifies that the declared rate matches numerator and denominator, and keeps temporal series separate by source, version, denominator provenance (including its version), geography, measure, case definition, case-definition version and evidence-policy version. The same `intelligence.piset_observations` ledger persists numerator, denominator, denominator-source version, case-definition version, approved evidence-policy version, authorization/privacy references, explicit reference-confirmation verdict, policy approver/approval timestamp and source watermark; no patient-level record is added. The current median/MAD method remains a descriptive screening rule; denominator adjustment does not correct seasonal effects, reporting delays or incomplete case ascertainment. Every signal remains a candidate for epidemiological review and cannot declare an outbreak or create an individual diagnosis.

### 5B. Persistent institutional governance registry

Migration 0049 adds versioned, tenant/facility-scoped approval records for source/dataset versions, case definitions, secondary-use authorizations, privacy assessments and evidence policies. The runtime `medflow_app` role has tenant/facility/purpose-scoped read access under RLS and no INSERT/UPDATE/DELETE grants. A transaction-scoped advisory lock serializes case-rate imports with registry insert/update/delete triggers, so revoked or changed approvals cannot race the projection transaction. Registry rows are provisioned through the institution-controlled commissioning/governance plane and retain approval references, approver identifiers and validity intervals. Suspended, revoked, missing or expired records fail closed.

Before a clinical case-rate projection is persisted, the adapter resolves all five governance records under the same PostgreSQL transaction used for the PISET import. It checks the numerator and denominator source versions, source license/methodology and extraction interval, case-definition version/condition/reference standard, purpose-specific authorization/source pair/geographic scope, aggregate-only privacy assessment and cell threshold, and evidence-policy freshness/threshold limits. Authoritative approval metadata and expiry timestamps are read from the registry; caller-supplied status, approver, expiry and policy-limit claims are not trusted. The import and the registry-read audit event commit or roll back together. The resolver's tenant/facility-scoped advisory lock is also acquired by write triggers on all five registries, preventing a concurrent revocation or validity update from racing the persistence transaction.

This registry is an enforcement primitive, not proof that the institution's legal approval is substantively correct. Before any real-data use, the institution must define a controlled commissioning process for loading and revoking approvals, link approval references to retrievable signed institutional records, and validate the source contracts. The current integration tests seed only synthetic approvals. No production Querétaro authorization, source, privacy assessment or case definition is implied.

## 6. Governance and privacy

- Purpose, tenant, facility and actor authorization are resolved by the institutional server.
- Source data retain provenance and licensing; import does not imply permission for secondary use.
- Direct identifiers and free text are rejected from aggregate payloads.
- Small cells are suppressed at ingestion; outputs preserve the disclosure floor.
- Aggregate exports require a separate disclosure review, including differencing/linkage risk and geographic granularity.
- Alerts are candidates until a human review records accept, false-positive or defer with reason and optimistic version.
- Every import and review is audited; idempotency and immutable batch digests prevent duplicate or ambiguous ingestion.
- Public/network release requires additional policy review; minimum cell size alone is not a complete anonymization guarantee.

## 7. Integration sequence

1. PISET aggregate sources: official INEGI/DGIS/SINAVE/CONAPO and institution-owned aggregate exports, each with source version, license, methodology and coverage.
2. Operational measures: encounter flow, bed capacity, workforce FTE, diagnostics turnaround, pharmacy stock and referral/access measures through owner-approved read adapters.
3. FHIR/HL7 adapters: use partner-specific CapabilityStatements, profiles, terminology and conformance tests; use Bulk Data for asynchronous cohort-scale extraction where supported.
4. Cross-facility federation: exchange approved aggregate snapshots and service/capacity metadata only.
5. Population evaluation: prospective alert review, sensitivity/PPV against independently adjudicated events, timeliness, false-alert burden and equity-stratified performance.

No live Mexican public-hospital feed is claimed. The current demo and sample data are synthetic. Each government/institution source requires a formal source contract, license/legal basis, methodology review, refresh schedule and owner.

## 8. Release gates

- Data-source authority and licensing confirmed.
- Measure/denominator semantics and terminology mapped.
- Data quality and freshness thresholds declared.
- Tenant/facility/purpose isolation and RLS tests passed.
- Small-cell and disclosure-risk review passed.
- Alert thresholds and intended use preregistered.
- Epidemiology/public-health reviewer approves workflow and limitations.
- Operational fallback, audit, backup/restore and monitoring commissioned.
- Clinical AI functions receive separate intended-use, hazard, validation and regulatory review.

## 9. References

1. Foley T, Vale L. *A framework for understanding, designing, developing and evaluating learning health systems.* Learn Health Syst. 2023. DOI: 10.1002/lrh2.10315.
2. *Architectural frameworks: defining the structures for implementing learning health systems.* Implement Sci. 2017. DOI: 10.1186/s13012-017-0607-7.
3. HL7 FHIR Bulk Data Access Implementation Guide, v4.0.0; FHIR R4-based asynchronous bulk exchange.
4. OHDSI. OMOP Common Data Model v5.4.
5. WHO. *Ethics and governance of artificial intelligence for health.* 2021. ISBN 978-92-4-002920-0.
6. WHO. *Ethics and governance of artificial intelligence for health: large multi-modal models.* 2024. ISBN 978-92-4-008475-9.
7. FUTURE-AI: international consensus guideline for trustworthy and deployable healthcare AI. BMJ. 2025. DOI: 10.1136/bmj-2024-081554.
8. TRIPOD+AI, BMJ. 2024. DOI: 10.1136/bmj-2023-078378.
9. DECIDE-AI, BMJ. 2022. DOI: 10.1136/bmj-2022-070904.\n10. Farrington CP, Andrews NJ, Beale AD, Catchpole MA. A statistical algorithm for the early detection of outbreaks of infectious disease. JRSS A. 1996;159(3):547–563. DOI: 10.2307/2983331.\n11. Noufaily A, et al. An improved algorithm for outbreak detection in multiple surveillance systems. Stat Med. 2013. DOI: 10.1002/sim.5595.
