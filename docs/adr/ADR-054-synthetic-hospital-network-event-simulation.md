# ADR-054 — Synthetic hospital network event simulation

- **Status:** Accepted for synthetic prototype implementation; external validity not established
- **Date:** 2026-12-23
- **Related module:** `src/synthetic-hospital/`
- **Related experiment:** `simulation/hospital-network/`

## Context

The network simulator needs consistent bed/patient state across three hospital profiles, admission queues, finite diagnostic resources, traceable transfers and reproducible scenario comparisons. The previous generator could mark beds occupied without an associated patient, the single-hospital model calculated boarding by subtracting bed count from admissions, and the initial network module had no transfer command.

All records and unreported parameters are synthetic. Published infrastructure values are distinguished from assumptions. No patient-supplied records, PHI, live feeds or clinical write-back are supported.

## Decision

1. Enforce a bed/patient bijection: every occupied bed has exactly one unique patient reference, and each bed-assigned patient points back to that occupied bed.
2. Model boarding as a time-ordered queue of admission requests and bed-release events. A release serves the oldest waiting request. Boarding at the horizon is the unresolved queue, not an algebraic difference.
3. Implement explicit, idempotent network transfer commands. Require an admitted inpatient with a valid origin bed and an available destination bed. Move the patient once, record source/destination events, set the origin bed to cleaning and verify global conservation.
4. Compare baseline and candidate scenarios using the same replication seed schedule and hospital-keyed pseudorandom streams; report paired differences (Common Random Numbers).
5. Constrain laboratory and imaging work by one diagnostic-technician budget. The prototype assumes six combined slots per technician-hour; this is a synthetic assumption, not an institutional productivity statistic.
6. Version experiment configuration, seed schedule, runner, source hashes and report. Preserve `SYNTHETIC_ONLY / NOT_CALIBRATED`.

## Alternatives considered

- Algebraic boarding: rejected because it cannot produce temporal queues, wait times or release ordering.
- Unconstrained diagnostic throughput: rejected because work completed could exceed available technician capacity.
- Automatic destination selection: deferred until clinical eligibility, transport, specialty capacity, referral policy and institutional governance are defined.
- Combining hospital summaries without a transfer command: rejected because patient identity and bed conservation must hold across sites.

## Consequences and limitations

The prototype can execute a synthetic transfer and compare scenarios with paired random streams. CRN reduces Monte Carlo comparison noise but does not validate the model against reality. The admission queue is an aggregate event model, not a full patient-level model of every pathway, transport delay or specialty rule. Transfers do not choose real destinations automatically. The model is in-memory; it is not a clinical digital twin, forecast or production resource-allocation system.

## Verification

Tests cover bed/patient integrity, duplicate identity, transfer conservation/capacity/idempotency, admission queue behavior, diagnostic capacity, reproducibility and CRN paired comparisons. External calibration, face validity, cross-model validation and prospective validation remain future gates.
