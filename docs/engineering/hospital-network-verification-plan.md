# Hospital network verification plan

| Domain | Assertion | Verification evidence | Status |
|---|---|---|---|
| Bed/patient integrity | Occupied bed ↔ patient bed assignment bijection | Invariant, generator and network tests | Implemented; CI pending |
| Patient uniqueness | One census record across facilities | Network conservation and transfer tests | Implemented; CI pending |
| Transfers | Valid admitted source patient; available destination bed; command idempotency | Transfer acceptance/rejection tests | Implemented; CI pending |
| Boarding | Timed requests/releases; horizon queue is boarding | Finite-bed queue and network tests | Implemented; CI pending |
| Diagnostics | Lab + imaging completion ≤ technician slots | Diagnostic capacity test | Implemented; CI pending |
| CRN | Baseline/candidates reuse paired seeds | Comparison endpoint and deterministic test | Implemented; CI pending |
| Reproducibility | Same seed/config yields stable metrics | Generator, simulation and network tests | Implemented; CI pending |
| External validity | Compare against institution-observed data | Approved dataset and holdout evaluation | Not performed |
| Calibration | Estimate parameters using authorized data | Calibration protocol | Not performed |

## Deterministic checks

- Equal-time events: discharge precedes an admission request.
- Zero beds, zero discharges, empty queue and queue beyond horizon.
- Transfer to a destination department and rejection when no matching bed exists.
- Reconcile every facility after simulation and transfer.
- Repeat experiments after reset with identical seed/configuration.

## Additional statistical checks

Add Monte Carlo standard errors, paired CRN confidence intervals, sensitivity analysis, face-validity review, cross-model comparison and holdout evaluation. Passing software tests establishes only code-level verification for tested assertions, not conceptual, operational, external or predictive validity.
