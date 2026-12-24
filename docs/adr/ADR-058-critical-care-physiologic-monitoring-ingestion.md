# ADR-058 — Critical-care physiologic monitoring ingestion and feature contract

- **Status:** Accepted for research/software engineering prototype only
- **Date:** 2026-12-23
- **Owner:** clinical-intelligence
- **Scope:** adult emergency-department physiologic monitoring data; MC-MED v1 numeric observations

## Context

MEDFLOW already contains an offline clinical-learning runtime, a governed source-adapter contract, a patient-level HMAC partition mechanism, binary classification metrics and a synthetic learning demonstration. That runtime is not a telemetry ingestion pipeline and is not connected to live clinical records. Rebuilding its learning, eligibility, registry or model-promotion components would duplicate existing work.

MC-MED v1 provides de-identified adult ED visits, numeric monitoring rows and ECG/PPG/respiration waveform records. Its numeric table contains HR, RR, SpO2, SBP, DBP, MAP, temperature in Fahrenheit, perfusion index, pain score, supplemental oxygen flow, and one-/five-minute HRV. Rows distinguish `Monitor` from `Chart`. Values sampled more frequently than once per minute may be represented as a mean over the preceding 60 seconds. The dataset documentation also publishes patient-constrained random and chronological train/validation/test splits. MC-MED date-times are shifted independently per patient; the transformed calendar dates are not real event dates. Relative ordering within a patient/visit may remain useful, but cross-patient chronological ordering cannot be assumed to represent real-world calendar chronology. The provided chronological split is therefore a dataset-defined partition, not by itself proof of a prospective calendar-time holdout; inspect the split-generation method and shifted-time semantics before treating it as temporal validation.

## Decision

1. Add a versioned canonical observation contract in `src/clinical-intelligence/`, owned by the existing `clinical-intelligence` domain.
2. Start with the MC-MED v1 `numerics.csv` anti-corruption adapter. Preserve source provenance, source kind, source units, event time and patient-level partition reference.
3. Use opaque MEDFLOW references and an externally derived HMAC-SHA256 patient partition key. The raw MC-MED visit ID is accepted only for a transient in-memory row-join check and is not copied to the resulting observation.
4. Convert Fahrenheit to Celsius. Preserve source-native units when the dataset dictionary does not establish a canonical unit; do not guess units for perfusion index or HRV.
5. Keep `Monitor`, `Chart`, patient-reported pain and support context as separate source/family groups. Do not collapse monitor measurements and charted observations into one stream.
6. Reject malformed timestamps, unsupported measures/sources, join mismatches, non-finite values and values outside deliberately broad technical plausibility bounds. These bounds are data-quality checks, not clinical thresholds.
7. Aggregate only descriptive features in explicit left-closed/right-open windows. Remove exact duplicate samples, exclude all conflicting values at the same measure/source/timestamp, preserve source separation and exclude observations at or after the window end.
8. Defer raw waveform feature extraction, clinical labels, model training, prediction APIs, alerting, EHR writes and live PostgreSQL integration. No migration is needed for this stateless research adapter.
9. Keep generated scenarios strictly for software robustness tests. They do not encode disease outcomes, treatment response, or clinical ground truth.
10. Restrict any MC-MED use to the applicable data-access agreement. The PhysioNet credentialed data license requires use solely for lawful scientific research and prohibits sharing access; Nightingale User Terms separately restrict the data to non-commercial research and prohibit commercial exploitation or transfer outside the permitted secure environment. MEDFLOW must not use MC-MED to develop, market, demonstrate or deliver a commercial startup/hospital product unless the relevant data owner provides explicit written authorization and the governing agreement permits that use.

## Alternatives considered

| Option | Decision | Rationale |
|---|---|---|
| Train a Transformer directly from vendor/dataset rows | Deferred | A model tied to dataset-specific columns would couple research code to MC-MED and obscure source semantics. The data contract, units and time semantics must be explicit first. |
| Ingest ECG/PPG/respiration waveforms in the first increment | Deferred | MC-MED waveforms are WFDB records with segmented files and disconnections. Waveform parsing, signal-quality checks, resampling and modality-specific verification require a separate increment and dependency decision. |
| Merge `Monitor` and `Chart` values | Rejected | They have different acquisition provenance and timing. Combining them can conceal measurement-process differences and create misleading feature distributions. |
| Apply fixed vital-sign thresholds as a deterioration label | Rejected | A plausibility filter is not an outcome definition. Labels require a pre-specified target, prediction horizon, index time, censoring rules and independent reference standard. |
| Synthetic patient trajectories as training truth | Rejected | Simulated data can exercise software behavior but cannot establish real physiology, event prevalence or clinical performance. |
| Add a new database schema and migration | Deferred | The first increment is a stateless transformation and feature-contract layer. Persistence is unnecessary until the institutional data-use and RLS path has been approved. |

## Validation and acceptance

- Unit tests must prove source separation, explicit unit conversion, identifier minimization, time-zone validation, join integrity, technical-bound rejection, right-open windows, duplicate/conflict behavior and deterministic stress behavior.
- The stress runner must report only ingestion/feature-engineering outcomes and must explicitly set `clinicalUseEligible=false` and `releaseAllowed=false`.
- Actual MC-MED research must first verify the published split files, patient non-overlap, the split-generation method and patient-specific date shifts. Use patient-level splits for leakage control. Treat the supplied chronological split as a separately reported dataset-defined partition until it is established that the date-shift procedure preserves cross-patient ordering; do not call it prospective or calendar-time validation without that evidence. The generic random split must not be silently substituted for the documented split design.
- Any clinical prediction study must predeclare the endpoint and horizon, freeze feature availability at index time, account for censoring/competing events, evaluate calibration and alert burden, and undergo external validation. Reporting and risk-of-bias assessment must follow TRIPOD+AI and PROBAST+AI, as applicable.

## Consequences and limitations

- The implementation currently adapts numeric rows only; no MC-MED files have been downloaded or ingested into MEDFLOW in this increment.
- The output is a canonical engineering representation, not a clinical state estimate or diagnosis.
- The dataset is from one US academic emergency department and is de-identified; external validity for Mexican hospitals, local device configurations, care pathways and patient populations is unestablished. Its PhysioNet credentialed license is for scientific research only; Nightingale terms are non-commercial. A future commercial MEDFLOW pathway needs a separately licensed dataset or explicit written authorization—technical success does not waive data rights.
- MC-MED date shifting and source-specific aggregation semantics must be respected. Relative ordering may be usable, but shifted calendar dates must not be interpreted as actual local dates.
- No prospective study, clinical performance evaluation, usability evaluation, regulatory assessment or institutional safety case has been completed.

## Reopen this decision when

- MC-MED waveform files are available locally under approved access terms and a WFDB parser/signal-processing stack is selected;
- a target clinical event and prediction horizon have an independent adjudication protocol;
- a hospital data controller approves the secondary-use purpose, access path and retention controls;
- a benchmark demonstrates that richer sequence models add value over transparent baselines on patient-separated and temporally held-out cohorts.

## References

1. Kansal A, Chen E, Jin BT, Rajpurkar P, Kim DA. *Multimodal Clinical Monitoring in the Emergency Department (MC-MED)*. Nightingale Open Science; 2025. DOI: 10.48815/N57P4G.
2. Sundrani S, Chen J, Jin BT, Shakeri Hossein Abad Z, Rajpurkar P, Kim D. Predicting patient decompensation from continuous physiologic monitoring in the emergency department (VitalML). *npj Digital Medicine*. 2023;6:60. DOI: 10.1038/s41746-023-00803-0.
3. Hyland SL, et al. Early prediction of circulatory failure in the intensive care unit using machine learning. *Nature Medicine*. 2020;26:364–373. DOI: 10.1038/s41591-020-0789-4.
4. Kansal A, Chen E, Jin BT, Rajpurkar P, Kim DA. MC-MED, multimodal clinical monitoring in the emergency department. *Scientific Data*. 2025;12:1094. DOI: 10.1038/s41597-025-05419-5.
5. Collins GS, et al. TRIPOD+AI statement. *BMJ*. 2024;385:e078378. DOI: 10.1136/bmj-2023-078378.
6. Moons KGM, et al. PROBAST+AI. *BMJ*. 2025;388:e082505. DOI: 10.1136/bmj-2024-082505.
7. PhysioNet. MC-MED v1.0.1 Credentialed Health Data Use Agreement. Access and use for scientific research only. https://physionet.org/content/mc-med/view-dua/1.0.1/
8. Nightingale Open Science. User Terms, updated March 2025. https://docs.ngsci.org/terms-of-service