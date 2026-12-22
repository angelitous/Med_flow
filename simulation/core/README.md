# MEDFLOW Core simulation laboratory

This laboratory is a deterministic/synthetic engineering testbed for selected P0/P1 failure semantics. It has no dependency on the production application and uses Node.js built-ins only. It must never be imported as a production adapter.

## Run

From repository root:

```bash
npm test
npm run simulation:core
npm run simulation:core -- --seed=20261216 --replications=60 --out=simulation/core/output
```

Node.js 20+ is required. `npm test` also runs the repository's existing application, contract and pathway tests.

## Components

| Module | Purpose | Explicit limitation |
|---|---|---|
| `identity.js` | Synthetic sessions, status, scope and revocation | Not institutional identity, OIDC, SAML, MFA, token signing or secure session infrastructure |
| `transaction-model.js` | In-memory command, idempotency, outbox/inbox, event schema/authorization and retry behavior | Not PostgreSQL, a broker, multi-process durability or actual crash consistency |
| `evidence-model.js` | Hash/provenance, candidate review, attestation port and amendment lineage | In-memory hash is not immutable/tamper-proof storage; attestation is a test callback |
| `workflow-model.js` | Admission journey state gates and explicit clinical-pathway crosswalk | Not a clinical pathway recommendation/decision engine |
| `capacity.js` | Seeded finite-horizon M/M/c DES and independent replications | All rates are illustrative synthetic workload assumptions |
| `infrastructure.js` | Pure degraded-mode policy for LAN, database, object store, IdP, worker, partner and queue state | Not real network/process/storage fault injection |
| `formal/bounded-model-check.js` | Exhaustive finite state exploration of outbox/inbox invariants | Bounded model; not proof of all states or implementation correctness |
| `formal/CommandOutbox.tla` | TLA+ model and TLC configuration for external model checking | TLC has not yet been executed in this delivery |
| `scenarios.js` | P0/P1 synthetic experiment matrix and failure report | Scenario coverage is finite and does not establish production readiness |
| `run.js` | Reproducible runner and machine-readable outputs | Generated output depends on commit/time metadata passed to the runner |

## Invariants exercised

- forged, expired, revoked, suspended or out-of-scope identity cannot authorize modeled mutations;
- untrusted principal objects cannot authorize writes;
- a committed domain change has its outbox item in the same modeled commit;
- a pre-commit crash leaves no modeled writes; lost ACK retry does not duplicate a committed effect;
- idempotency key/payload mismatch and stale aggregate versions are rejected;
- event consumers need valid envelope plus separately scoped service identity;
- duplicate deliveries are suppressed by `(source, id)`; version gaps defer; retries are bounded;
- evidence approvals and amendments require server-injected verifier and one-time attestation identifiers;
- original evidence hash mismatch is detected; revisions preserve lineage;
- admission journey cannot bypass a state, ambiguous identity or required handoff acknowledgement;
- bounded outbox model preserves its stated invariants for enumerated states;
- queue capacity is finite and service/wait/pending/rejected metrics are visible;
- infrastructure dependency loss never reports a false completion or allows protected writes without the required store/identity dependencies.

## Output artifacts

- `results.json`: metadata, scenarios, bounded model report and replication details.
- `scenarios.json`: individual expected/observed test cases.
- `metrics.csv`: per-capacity-scenario mean metrics from independent replications.
- `failures.json`: every failing scenario, including an empty array on passing runs.
- `reproduction-manifest.json`: commit, versions, seeds, model/config and timestamp.

## Reproducibility

Default seed is `20261216`; default independent replications are 30 for each of three capacity scenarios and nine one-factor-at-a-time sensitivity cases. Set `MEDFLOW_GIT_COMMIT` or `GITHUB_SHA` and `MEDFLOW_SIMULATION_TIMESTAMP` to stamp the run explicitly. A failed scenario makes the runner exit non-zero.

## Production-transition blockers

Do not connect this simulator to production services. Replace each test double behind domain ports with institution-owned adapters and then run the corresponding real acceptance suite. The immediate blockers are PostgreSQL integration/isolation/RLS/restore; real identity federation and cryptographic human attestation; durable object storage and append-only audit; broker/worker crash recovery; institutional partner contract tests; representative workload calibration; threat/hazard analysis; human-factors, clinical, legal and institutional approval.
