# MEDFLOW Core simulation methodology

## Purpose and non-claims

The laboratory tests software contracts, synthetic authorization, workflow gates, transaction failure semantics, event delivery, bounded state transitions and queue-capacity sensitivity. It uses synthetic identities, payloads and workload parameters only. It does **not** simulate treatment outcomes, diagnostic accuracy, clinical effectiveness, legal compliance, actual institutional authorization or clinical decision correctness.

The DES parameters are exploratory assumptions selected to exercise balanced, near-saturation and overload behavior. They are not measured Mexican hospital patient-arrival rates, service times, staffing ratios or forecasts.

## Model layers

1. **Synthetic identity provider:** synthetic identities/sessions, expiry, revocation, suspension and server-held principal objects. Tenant, facility, permission and purpose checks are evaluated through injected server-side authorization ports. Not OIDC/SAML, MFA or production security.
2. **In-memory transaction model:** command authorization port, idempotency key + payload-digest behavior, unique command IDs, expected-version writes, modeled atomic record/outbox commit, crash points, at-least-once relay, CloudEvents-like envelope validation, service-principal consumer authorization, inbox dedup, per-aggregate version checks, bounded retry and DLQ. Not PostgreSQL/MVCC/WAL/fsync durability.
3. **Evidence model:** original synthetic bytes + SHA-256, source metadata, extraction candidates with source hash and extractor version, injected trusted attestation verification, one-time attestation IDs, amendment attestation and append-only lineage. In-memory hashes are not a tamper-proof evidence ledger.
4. **Workflow model:** separate six-stage admission journey with an explicit crosswalk to the existing seven-stage JS clinical pathway. It blocks ambiguity, stale authoritative bed data, missing assignment receipt, unacknowledged handoff, missing closeout evidence and skipped transitions. It is not a clinical protocol evaluator.
5. **Infrastructure/degraded-mode model:** a pure policy model for LAN, PostgreSQL, object storage, institutional IdP, local worker, partner availability and bounded queue state. It records whether an operation is available, pending or must fail closed. This is not a real network/process/storage fault injector.
6. **Bounded model checker:** a JavaScript exhaustive state explorer enumerates the finite outbox/inbox transition system (default maximum aggregate version two) and checks invariants. A TLA+ specification and TLC configuration are supplied, but TLC has not been run in this cycle. A bounded pass is not a universal mathematical proof.
7. **Discrete-event capacity model:** finite-horizon M/M/c queue using exponential inter-arrival and service assumptions, bounded waiting room, seeded pseudo-random generator and independent replications.

## Experimental configuration

- Default seed: `20261216`.
- Default replications: 30 independent seeds per capacity scenario (exploratory starting baseline, not a guarantee of precision).
- Capacity scenarios: synthetic balanced, synthetic near-saturation and synthetic overload with bounded queue.
- One-factor-at-a-time screening: three arrival-rate levels, three service-rate levels and three worker-count levels, each using the same 30-replication baseline. Latin Hypercube/global sensitivity is deferred because no calibrated joint distributions or defensible parameter ranges exist.
- Units: synthetic jobs/minute, minutes, workers and finite horizon.
- Reported measures: arrivals, completed, rejected, pending, maximum queue, p50/p95/p99 waiting time, worker utilization and throughput; replication-level mean, sample standard deviation and normal-approximation 95% confidence interval.
- Confidence intervals are exploratory. Skewed tail metrics, unstable queue behavior and policy decisions require additional replications and more appropriate interval/bootstrap methods. Do not treat the normal approximation as a proof of stable performance.
- Reproducibility record: model/configuration version, seed, replication count, source commit, Node version, package-lock identifier, data classification and UTC generation timestamp.

## Verification and validation distinction

- **Code verification:** implemented by unit tests, deterministic seeded replay and bounded state exploration.
- **Conceptual model validation:** requires domain expert and hospital operations review; not completed.
- **Operational validation/calibration:** requires authorized site-level workflow observation, representative workload distributions and target hardware; not completed.
- **Clinical validation:** outside the laboratory; no clinical effect, diagnostic performance or safety claim is supported.

## Output contract

Each run emits `results.json`, `scenarios.json`, `metrics.csv`, `failures.json` and `reproduction-manifest.json`. Failures are retained in output and cause non-zero process exit. The report records `clinicalValidity: not_assessed` and `dataClassification: synthetic_only`.

## Quality checks

- identical code/configuration/seed yields identical experiment results;
- independent replications use distinct deterministic seeds;
- no queue exceeds its configured capacity;
- record and outbox insertion share one modeled commit boundary;
- duplicate `source + id` cannot reapply a business effect;
- event schema and service authority are checked before consumption;
- aggregate version gaps are deferred;
- expired/revoked/suspended identities lose authority at the mutation boundary;
- approval/amendment requires an injected attestation verifier; replayed attestation IDs are rejected;
- unknown, absent, not assessed, not documented, conflicting and not applicable remain separate;
- all failures are exported rather than filtered.

## Reproduction

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run simulation:core
npm run simulation:core -- --seed=20261216 --replications=60 --out=simulation/core/output
```

Outputs default to `simulation/core/output/`.
