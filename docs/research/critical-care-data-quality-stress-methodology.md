# Critical-care data-quality stress laboratory v0.1

## Objective

This laboratory evaluates MEDFLOW's data-pipeline behavior under controlled synthetic defects. It is not a clinical validation study, a source-data prevalence study, a predictive-model benchmark, or a patient-safety claim.

## Assessment framework

The campaign maps its checks to harmonized EHR data-quality terminology:

- **Conformance**: identifier uniqueness, key/foreign-key scope, and compliance with source-appropriate structural expectations.
- **Completeness**: source-interface availability and observable missingness. An unavailable eICU interface is an explanation for absent interface rows, not evidence that a measurement or clinical event did not occur.
- **Plausibility**: temporal ordering, event-to-stay bounds, and unit-transfer continuity.
- **Currency / timing diagnostics**: intervals between event/relevant time and record-entry/validation time are measured separately for each source.

The campaign does not infer clinical **correctness** from synthetic values. Nor does it claim cross-source **concordance**: no independent gold standard or second authoritative clinical source is present in these fixtures. This is a deliberate boundary rather than an omitted validation success.

## Source-specific time semantics

### MIMIC-IV 3.1

MIMIC event timestamps are preserved as de-identified timestamps. The laboratory computes storetime minus charttime for the selected tables as a documentation/validation lag diagnostic. It does not call this network ingestion latency. A charted event can be recorded or validated later, so event-time order and record-time order are not interchangeable.

### eICU-CRD 2.0

eICU clinical events are represented as minute offsets from the corresponding patientUnitStayID ICU admission. Multiple unit stays may be grouped within a patientHealthSystemStayID, but every unit stay has its own offset origin. Entry-time pairs (for example noteOffset/noteEnteredOffset, nurse documentation offsets and labResultOffset/labResultRevisedOffset) remain relative offsets. The lab does not convert them into invented absolute timestamps and never compares offset clocks across unit stays without first reconciling each unit origin.

### Interface completeness

The eICU documentation states that different care units may have different interfaces, and data may not appear in the research warehouse when the relevant interface was unavailable, even if a measurement occurred. The 0%, 50% and 100% sweeps therefore test configuration behavior and reporting; their rates are engineering knobs and not empirical eICU interface prevalence.

## Injected cases

The deterministic campaign uses a fixed seed and clone-before-mutate isolation to inject eight defects:

| Case | Source | Expected invariant |
|---|---|---|
| Duplicate transfer identifier | MIMIC-IV | Duplicate transfer ID rejected |
| Record/validation time earlier than chart time | MIMIC-IV | Chart/store temporal boundary rejected |
| Event after ICU discharge | MIMIC-IV | Event-to-stay temporal boundary rejected |
| Duplicate unit-stay identifier | eICU | Duplicate patientUnitStayID rejected |
| Orphan laboratory stay reference | eICU | Child-to-patient foreign-key scope rejected |
| Entry before relevant note time | eICU | Note entry ordering rejected |
| Observation after unit discharge | eICU | Unit-relative offset boundary rejected |
| Overlapping unit transfer | eICU | Hospital-course unit-transfer overlap rejected |

A detected defect is counted as a successful software detection only. The injected cases are not estimates of the rate or distribution of real hospital data errors.

## Interface-availability sweep

Three synthetic configurations are exercised (0%, 50%, 100% configured probability per hospital/interface). At 0%, the lab expects zero rows in the tables controlled by those interfaces. At 100%, every synthetic hospital must advertise those interfaces. The 50% case reports observed availability without forcing an exact count; a Bernoulli setting is not a guarantee of exact prevalence in a finite sample.

## Load and recovery sweep

Default CLI scales are 32, 100 and 250 generated people per source, with per-sample row counts, wall-clock generation/validation time and rows/second recorded. CI tests use smaller scales to keep the gate bounded. There is no hard latency threshold: timings depend on shared CI hardware and are evidence for trend comparison, not production capacity claims.

Every injected defect is applied to a deep copy. The campaign then verifies that the clean input fixture was not mutated, regenerates both sources from the same seeds, and reruns the clean validators. This verifies deterministic retry/isolation at the generator-validator layer. The separate PostgreSQL rollback-only staging test remains responsible for transactional import rollback.

## Running

    npm run medflow:data-quality-stress

Optional environment variables:

- MEDFLOW_QUALITY_SEED
- MEDFLOW_QUALITY_PATIENTS
- MEDFLOW_QUALITY_HOSPITALS
- MEDFLOW_QUALITY_UNITS
- MEDFLOW_QUALITY_INTERVAL_MINUTES
- MEDFLOW_QUALITY_PATIENT_SCALES (comma-separated)
- MEDFLOW_QUALITY_OUTPUT (new output file only; an existing file is not overwritten)

The JSON report is labelled SYNTHETIC_ONLY. It contains scenario detections, source-specific timing summaries, interface coverage, scale metrics and recovery assertions. No clinical Core tables or restricted PhysioNet rows are read or written.

## Scientific references

1. Weiskopf NG, Weng C. Methods and dimensions of electronic health record data quality assessment: enabling reuse for clinical research. *J Am Med Inform Assoc*. 2013;20(1):144-151. DOI: 10.1136/amiajnl-2011-000681. Five dimensions include completeness, correctness, concordance, plausibility and currency. This lab measures only those dimensions that synthetic software fixtures can support.
2. Kahn MG, Callahan TJ, Barnard J, et al. A Harmonized Data Quality Assessment Terminology and Framework for the Secondary Use of Electronic Health Record Data. *eGEMs*. 2016;4(1):1244. DOI: 10.13063/2327-9214.1244. The framework organizes assessment around conformance, completeness and plausibility, and distinguishes verification from validation.
3. Johnson AEW, Bulgarelli L, Shen L, et al. MIMIC-IV, a freely accessible electronic health record dataset. *Scientific Data*. 2023;10:1. DOI: 10.1038/s41597-022-01899-x. Use the MIMIC documentation for charttime versus storetime semantics and source-specific event timestamps.
4. Pollard TJ, Johnson AEW, Raffa JD, Celi LA, Mark RG, Badawi O. The eICU Collaborative Research Database, a freely available multicenter database for critical care research. *Scientific Data*. 2018;5:180178. DOI: 10.1038/sdata.2018.178. The eICU paper and official table documentation describe unit-relative offsets, relevant/entry time pairs, interface availability, and the distinction between medication orders and administrations.

## Acceptance boundary

A successful campaign means the seeded generator, validators and test harness respond as designed to these declared software fixtures. It does not establish real-world defect sensitivity, clinical correctness, diagnostic accuracy, epidemiologic representativeness, completeness of the original MIMIC/eICU distributions or production throughput. Those require authorized source packages, a release-matched comparison protocol, and independent clinical/informatics review.
