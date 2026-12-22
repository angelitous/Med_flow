# Private-market bed-turnover simulation

Deterministic, synthetic-only testbed for the first private-hospital wedge: HIS/ADT discharge → housekeeping evidence → HIS/ADT bed-available read-back.

Run:
- node simulation/private-market/run.js --cases=10000 --seed=20261221
- node --test test/simulation/private-market-bed-turnover.test.js

The model enforces one authoritative source for discharge and bed status, suppresses identical duplicate event deliveries, quarantines event-ID/payload conflicts, rejects stale revisions, defers version gaps in a bounded queue and applies backpressure. It requires an authorized housekeeping attestation and subsequent authoritative read-back before resolving a case.

Limitations: in-memory deterministic model only. It is not a production adapter, PostgreSQL transaction/RLS test, network simulator, HL7/FHIR conformance suite, hospital workload benchmark or clinical validation. Synthetic cases must never contain PHI or control real care/bed allocation.