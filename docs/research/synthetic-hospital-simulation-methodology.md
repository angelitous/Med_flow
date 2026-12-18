# Synthetic Hospital Simulation Methodology

## Model class

Version 1 implements a finite-horizon, seeded, discrete-event queue abstraction. It is intended to test product behavior, API contracts, reproducibility and sensitivity to hypothetical load/capacity inputs.

## Model boundaries

- Time horizon: 480 simulated minutes.
- Arrival process: exponential inter-arrival times with a scenario-specific mean.
- Clinical workforce abstraction: finite parallel service slots; each slot represents pooled capacity, not a named clinician or specialty credential.
- Service duration: exponential distribution with a scenario-specific mean.
- Diagnostics: an independent turnaround-time draw for a subset of arrivals.
- Admission demand: Bernoulli draw per arrival.
- Bed capacity: a scenario-specific count of beds available for the simulated shift.
- Replications: independent deterministic pseudo-random streams derived from a caller-supplied base seed.

## Scenario parameters

| Scenario | Arrivals/hour | Service slots | Mean service minutes | Available beds | Mean diagnostic minutes |
|---|---:|---:|---:|---:|---:|
| Baseline | 5.2 | 9 | 42 | 124 | 48 |
| ED surge | 9.2 | 9 | 42 | 124 | 48 |
| Staff shortage | 5.2 | 5 | 42 | 124 | 48 |
| Bed saturation | 6.0 | 9 | 42 | 10 | 48 |
| Diagnostic delay | 6.0 | 9 | 42 | 124 | 180 |

These values are authored for software demonstration and scenario separation. They are not sourced from hospital operations and must not be presented as Mexican health-system statistics.

## Outputs

- Mean arrivals and completed consultations across replications.
- Mean and 90th percentile waiting time.
- Mean number of waits exceeding 60 minutes.
- Mean admission requests and bed boarding count.
- Mean delayed diagnostic count.
- Mean pooled service-slot utilization.
- A time-ordered event timeline from the first replication.

## Verification strategy

- Same-seed deterministic replay.
- Capacity reconciliation between buildings and floors.
- Scenario-direction tests for demand, staff, beds and diagnostics.
- Request validation and rejection of unknown properties.
- Explicit SYNTHETIC_ONLY and NOT_CALIBRATED labels in result payloads.

## Validation gaps

This abstraction does not represent triage protocols, specialty-specific staffing, shift handoffs, transfer networks, admission/discharge distributions, patient acuity, clinical outcomes, diagnostic modality constraints, real scheduling, correlations or local operational rules. It must be expanded and calibrated only with an approved protocol and institution-provided aggregate data. It is not suitable for clinical use or production capacity planning.


## Operational event projection

The first replication emits a full, time-ordered stream with stable event IDs: arrival, assessment start/completion, diagnostic request/completion and admission request. The state engine replays these events into synthetic patient, staff, task and bed resources. If an admission is accepted, a seeded length-of-stay value schedules a discharge; discharge moves the bed into cleaning and a later event makes it available again.

The simulation's summary metrics are aggregated over all replications. The operational state projection is only the first replication. It is intended for interface integration and deterministic scenario inspection, not for estimating the distribution of real hospital states.

The runtime enforces internal transition guards, event de-duplication and optimistic state-version checks for demo commands. It does not implement database transactions, cross-process idempotency, real workforce credentials, clinical role authorization, external event delivery or persistence. These remain separate engineering work before any institutional deployment.
