# Critical-care physiologic monitoring — engineering increment 1

**State:** implemented as a research/software prototype; no clinical validation  
**Module owner:** `clinical-intelligence`  
**Decision:** [ADR-058](../adr/ADR-058-critical-care-physiologic-monitoring-ingestion.md)

## Current capability

- Maps MC-MED v1 `numerics.csv` rows into `medflow.physiologic-observation.v1`.
- Preserves `Monitor` versus `Chart`, source manifest provenance, timestamp, source value/unit and canonical value/unit.
- Converts MC-MED temperature from degrees Fahrenheit to degrees Celsius.
- Preserves `source_native` for perfusion index and HRV because the source dictionary does not define a canonical unit for those fields.
- Requires opaque dataset/visit/facility/batch/manifest references and an HMAC-SHA256 patient partition key supplied by the caller.
- Uses the source visit identifier only for a transient join consistency check; the identifier is not returned by the adapter.
- Aggregates descriptive statistics over explicit `[windowStart, windowEnd)` intervals and rejects any input spanning multiple patient, visit, facility or dataset scopes. The output carries pseudonymous scope references. Exact duplicate observations are counted once; conflicting same-time values are excluded as a set; monitor and chart groups remain separate.
- Includes deterministic synthetic stress fixtures and a CLI report for parser, provenance and window-feature robustness.
- Clinical dataset snapshots require an exact registry-bound source selection, verified acquisition-manifest digest and current access authorization where required; the Ed25519 dataset signature covers that selection.

## MC-MED mapping

| MC-MED `Measure` | MEDFLOW code | Family | Source unit | Output unit |
|---|---|---|---|---|
| `HR` | `heart_rate` | vital_sign | beats/min | beats/min |
| `RR` | `respiratory_rate` | vital_sign | breaths/min | breaths/min |
| `SpO2` | `oxygen_saturation` | vital_sign | % | % |
| `SBP` | `systolic_blood_pressure` | vital_sign | mmHg | mmHg |
| `DBP` | `diastolic_blood_pressure` | vital_sign | mmHg | mmHg |
| `MAP` | `mean_arterial_pressure` | vital_sign | mmHg | mmHg |
| `Temp` | `body_temperature` | vital_sign | degF | degC |
| `Perf` | `perfusion_index` | waveform_derived | source_native | source_native |
| `1min_HRV` | `heart_rate_variability_1min` | waveform_derived | source_native | source_native |
| `5min_HRV` | `heart_rate_variability_5min` | waveform_derived | source_native | source_native |
| `LPM_O2` | `supplemental_oxygen_flow` | support_context | L/min | L/min |
| `Pain` | `pain_score` | patient_reported | 0-10 | 0-10 |

`source_native` is deliberate: MEDFLOW does not guess units absent from the published dictionary. Technical plausibility limits are broad ingestion guards and must not be interpreted as clinical decision thresholds.

## Run

```bash
npm run simulation:critical-care:stress
node --test test/clinical-intelligence/physiologic-monitoring.test.js
```

The runner creates no clinical labels and performs no training. It reports rows accepted/rejected, visit windows and feature-group counts only.

## Not implemented

- The adapter currently accepts already-parsed numeric rows; no MC-MED source files are downloaded, mounted, streamed or ingested from disk yet. MC-MED is not authorized for general commercial product development under its current credentialed/research terms; use it only within an approved scientific-research project and access agreement.
- No Globus/PhysioNet/credentialed dataset connector.
- No WFDB decoder or ECG/PPG/respiration signal-processing pipeline.
- No executed outcome-labeling pipeline. A separate research-only target/cohort protocol defines 15-minute assessment, a 90-minute horizon, three independent physiologic threshold outcomes, censoring and effective-window leakage guards; its mapping and label-generation switches remain blocked.
- No baseline deterioration model, deep sequence model, calibration study or external validation. The target registry is a methodology template, not a label generator or clinical validation.
- No live hospital connector, clinical inference endpoint, alarm, treatment recommendation, EHR write or model release.

## Next research increments

1. Dataset registry and reproducible MC-MED metadata/split manifest; verify checksums and access conditions before download.
2. Streaming `numerics.csv` ingest with resource-bounded batches; preserve the supplied patient-level and chronological splits.
3. Pre-register one endpoint and horizon with index-time eligibility and leakage rules before labels are built.
4. Transparent baseline (logistic regression / gradient boosting) followed by modality-specific signal features and ablation experiments.
5. Patient-level bootstrap, calibration, subgroup analysis, temporal evaluation and external-site validation; only then evaluate sequence architectures.