# ADR-012 — Simulation-first validation and evidence boundaries

- **Status:** Accepted for engineering research cycle
- **Date:** 2026-12-16
- **Context:** P0/P1 architecture risk needs executable exploration before infrastructure and institutional data are introduced.

## Decision

Build a separate `simulation/core/` laboratory using Node.js built-ins and synthetic data. Keep all simulators behind test-only adapters and do not inject simulation dependencies into production Core modules. Make each run reproducible using seeds, model/configuration versions and source commit. Export JSON/CSV results and failures. Use independent replications for uncertain queue models. Label all generated records and DES inputs synthetic.

Separate outcomes into: unit/test verified; bounded-model checked; benchmarked; PostgreSQL/integration tested; institutionally validated; clinically validated. Never promote one level to another without its own evidence.

## Rationale

Discrete-event simulation is an established method for exploring dynamic service systems, but results depend on conceptual correctness, input data, calibration and validation. Research on synthetic clinical records demonstrates that validity varies by measure, and synthetic data should not be assumed to replicate clinical outcomes. The lab therefore tests system behavior and operational sensitivity only; it is not a clinical-outcome model.

## Scope of current laboratory

- Synthetic identity, scope, expiry, revocation and suspension.
- In-memory command/version/idempotency/outbox/inbox/event validation and authorization.
- Evidence source hashing, derivation candidates, one-time simulated attestation, amendment lineage and tamper detection.
- Admission journey state guards and crosswalk to the seven-stage clinical engine.
- Finite bounded exploration of outbox/inbox invariants; JavaScript exhaustive explorer executed; TLA+ specification prepared but TLC not executed.
- Seeded M/M/c finite-horizon queue model with bounded queue and 30 independent replications by default.

## Consequences and non-claims

The lab can expose counterexamples in its declared finite models and catch regressions. It cannot establish PostgreSQL semantics, real identity security, durable storage, real network/broker recovery, actual hospital capacity, clinical safety, legal compliance or production readiness. In-memory transaction atomicity is a modeled abstraction, not proof of database atomicity.

## Acceptance criteria

- all tests pass from the repository lockfile environment;
- simulation runner exits non-zero on any failing scenario;
- outputs include results, scenarios, metrics, failures and reproduction manifest;
- same seed/configuration reproduces the same stochastic results;
- no real patient record or institution credential is used;
- unresolved assumptions and unvalidated layers are listed in every engineering handoff.

## References

- Walonoski et al. (2018), DOI `10.1093/jamia/ocx079`.
- Chen et al. (2019), DOI `10.1186/s12911-019-0793-0`.
- Zhang et al. (2018), DOI `10.1186/s12913-018-3456-4`.
- Vázquez-Serrano et al. (2021), DOI `10.3390/ijerph182212262`.
- STRESS, DOI `10.1080/17477778.2018.1442155`.
