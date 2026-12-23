# Hospital network experiment protocol

| Scenario | Demand | Staff | Admission multiplier | Bed availability | Diagnostic multiplier |
|---|---:|---:|---:|---:|---:|
| baseline | 1.00 | 1.00 | 1.00 | 1.00 | 1.00 |
| demand-surge | 1.45 | 1.00 | 1.25 | 1.00 | 1.15 |
| staff-shortage | 1.00 | 0.68 | 1.00 | 1.00 | 1.35 |
| bed-saturation | 1.10 | 1.00 | 1.15 | 0.25 | 1.10 |
| diagnostics-delay | 1.00 | 1.00 | 1.00 | 1.00 | 2.50 |

All multipliers are synthetic controls, not empirically estimated parameters.

## Design

Default: 24-hour horizon, 20 replications, fixed seed in `config.json`. Replication seeds:

`seed_r = (seed + imul(r, 2654435761)) mod 2^32`

For each hospital and replication, reuse the same streams for baseline and candidate scenarios. Calculate paired candidate-minus-baseline differences.

## Primary outputs

Emergency arrivals/service/backlog; admission requests/accepted/boarding/peak queue/wait; discharges/closing beds; laboratory and imaging orders/completions/backlog/technician capacity; outpatient and surgery backlog; staff utilization; transfer trace and bed reconciliation.

## Reproduction

Run `npm run simulation:hospital-network`. Outputs are written to `simulation/hospital-network/output/`: `results.json`, `reproduction-manifest.json` with source SHA-256 values, and `report.md`. Override with `--seed=`, `--replications=`, `--horizonHours=` or `--out=`.

## Interpretation

This is a synthetic sensitivity experiment, not a forecast. CRN reduces Monte Carlo comparison noise; it does not correct model misspecification or establish external validity.
