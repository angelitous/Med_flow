# ADR-060 — Physiologic outcome targets and temporal cohort contract

- **Status:** accepted for research protocol design only; not approved for cohort execution or label generation
- **Date:** 2026-12-23
- **Owner:** clinical-intelligence
- **Related:** ADR-031, ADR-056, ADR-058
- **Evidence:** VitalML (2023), TRIPOD+AI (2024), PROBAST+AI (2025)

## Context

The physiologic-monitoring ingestion increment produces versioned numeric observations and descriptive windows, but has no approved target definition, index-time contract or label adjudication policy. Training before these items are fixed risks post-index leakage, ambiguous negative outcomes and target drift.

## Decision

1. Define three separate research outcomes using the task structure in VitalML: new HR >110 beats/min, new SpO2 <90%, and new MAP <65 mmHg during a 90-minute horizon after a 15-minute assessment of initially stable adult ED patients.
2. Set the index time to assessment end. Feature interval is [assessment start, index); outcome interval is (index, horizon end]. The three targets are independent, non-composite research endpoints.
3. Keep VitalML's modified MEWS threshold ≥4 blocked and explicitly non-equivalent to full MEWS because the study omitted neurologic status due documentation inconsistency.
4. Require explicit observation timestamps, record timestamps and effective measurement-window start/end. Timestamp-only separation is insufficient for MC-MED numeric measures that may be averaged over a preceding minute.
5. Require complete outcome follow-up and approved outcome coverage before a future negative label may be considered. Discharge, transfer, signal gap and death are censoring/competing-event states, not negatives.
6. Split by patient HMAC group; never split by row, measurement or waveform segment. Do not treat independently patient-shifted MC-MED calendar dates as a shared prospective time axis.
7. Keep dataset acquisition, mapping, cohort execution, label generation, training, clinical use and release disabled until independent clinical, statistical, data-governance and temporal-mapping approvals exist.

## Consequences

- The target registry is a protocol contract, not a label generator.
- MC-MED remains not acquired and access restricted to approved scientific research under its current terms.
- Effective-window semantics are mandatory. The current adapter does not emit them, so cohort execution remains blocked.
- Model metrics, discrimination, calibration and clinical utility remain unknown and must not be inferred from protocol validation or software CI.

## Reopen when

- MC-MED is lawfully acquired under its exact version and access terms;
- ED roomed-at and triage mappings are independently verified;
- the effective measurement intervals/one-minute aggregation semantics are established and tested;
- endpoint coverage, censoring, competing events and split plans receive independent sign-off.

## References

1. Sundrani S, et al. Predicting patient decompensation from continuous physiologic monitoring in the emergency department. *npj Digital Medicine*. 2023. DOI: 10.1038/s41746-023-00803-0.
2. Collins GS, et al. TRIPOD+AI statement. *BMJ*. 2024;385:e078378. DOI: 10.1136/bmj-2023-078378.
3. Moons KGM, et al. PROBAST+AI. *BMJ*. 2025;388:e082505. DOI: 10.1136/bmj-2024-082505.
