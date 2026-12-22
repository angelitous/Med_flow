# MEDFLOW Core — simulation-first engineering cycle supplement

**Date:** 2026-12-16  
**Base revision:** `35c76718a662bb511f33ba2bc624f696c4c7c6b7`  
**Status:** First executable simulation cycle; repository CI verification is required after the feature-branch commit.

This supplement is additive to the [Master Engineering Execution Plan](master-engineering-execution-plan.md). It records implementation and evidence without replacing existing W0–W9 priorities.

## 1. Implemented

- `simulation/core/identity.js`: synthetic IdP sessions, tenant/facility/permission/purpose checks, expiry, revocation, suspension and server-held principal object checks.
- `simulation/core/transaction-model.js`: in-memory command, idempotency key scoped by tenant/trusted actor/command type, payload hash, unique command ID, optimistic version, trusted actor derivation, separate numeric authorization clock, modeled atomic record+outbox, crash points, CloudEvents-like envelope checks, server-injected event consumer authority, at-least-once delivery, inbox dedup, per-aggregate event versions, bounded retries/DLQ and queue cap.
- `simulation/core/evidence-model.js`: synthetic source bytes, SHA-256/provenance, extractor version, trusted attestation verifier port, one-time attestation identifiers, amendment attestation, revision lineage and tamper detection.
- `simulation/core/workflow-model.js`: six-stage operational admission journey and explicit crosswalk to the seven-stage clinical pathway; no forced one-to-one mapping.
- `simulation/core/infrastructure.js`: pure degraded-mode policy for WAN/LAN, PostgreSQL, object store, IdP, worker, partner and bounded queue conditions.
- `simulation/core/capacity.js`: seeded finite-horizon M/M/c DES; three scenarios and nine one-factor-at-a-time sensitivity experiments with independent replications and uncertainty summaries.
- `simulation/core/formal/bounded-model-check.js`: executable finite state explorer; TLA+ module and TLC configuration supplied separately.
- `test/simulation/core.test.js`: module tests and end-to-end scenario regression.
- `simulation/core/run.js`: reproducible machine-readable JSON/CSV output and manifest.

## 2. Experiment evidence from local isolated harness

- 16 Node test cases passed in the isolated harness; 1 Ajv contract test is intentionally skipped there because the isolated harness has no installed npm dependencies. The test and CI step are committed for execution after `npm ci`.
- 44/44 individual scenario assertions passed in the combined runner.
- JavaScript finite state explorer: 11 reachable states, 59 transitions and maximum aggregate version 2; no invariant counterexample within that bound.
- Capacity: three named M/M/c scenarios × 30 replications plus nine one-factor-at-a-time experiments × 30 replications. All inputs are synthetic, non-clinical workload parameters.
- TLA+ specification was authored but TLC was not run.
- Real PostgreSQL, durable object storage, institutional identity, cryptographic human signatures, event broker, partner systems, target hardware, actual network/process failures, backup restore, clinical governance and human-factors assessment remain untested.

## 3. Interim architecture recommendation

Domain-oriented modular monolith with Ports and Adapters; domain-owned write models; one institution-managed PostgreSQL cluster initially; institution-controlled object storage; bounded local workers; transactional outbox/inbox; selective CQRS read projections. Do not introduce global event sourcing, one microservice per domain, Kubernetes or a broker until an ADR records measured need and operations ownership. See [ADR-011](../adr/ADR-011-core-modular-monolith-and-ports-adapters.md).

## 4. Reproduction

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run simulation:core
npm run simulation:core -- --seed=20261216 --replications=60 --out=simulation/core/output
```

Run metadata includes seed, model/config versions, code commit, Node version, dependency-lock reference, synthetic-data classification and timestamp.

## 5. Next acceptance gates

1. Confirm branch CI success after commit.
2. The branch CI must execute the Ajv Draft 2020-12 test against the exact v2 event schema; the isolated harness independently validated the emitted fixture with Python jsonschema 4.26.0. Add the explicit v1/v2 adapter compatibility tests before any partner activation.
3. Execute TLC, review traces, extend state space and cross-check formal model assumptions against code.
4. Implement actual PostgreSQL schema/migrations, tenant/facility RLS and concurrency, crash, restore tests.
5. Implement institutional identity adapter and cryptographically verified human attestations.
6. Implement encrypted/versioned object storage and append-only audit; perform checksum and restore drills.
7. Add real worker/broker/integration adapters after defining reliability requirements; test crash, reorder and partition behavior.
8. Reconcile operational YAML and JS clinical pathways through one governed versioned registry of stages, hooks, owners, evidence and transitions.
9. Calibrate capacity assumptions using institution-authorized non-identifying workload data and representative target hardware.
10. Complete threat/hazard analysis, legal/privacy review, human-factors validation and institution acceptance before real patient information is allowed.

## 6. Non-claims

This cycle does not claim MEDFLOW is secure for PHI, clinically safe, legally compliant, certified, interoperable with a named institution, highly available or capable of a specific hospital throughput. Simulation is not an operational or clinical validation substitute.
