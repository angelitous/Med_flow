# Synthetic hospital network experiment

Run from repository root:

```sh
npm run simulation:hospital-network
```

Defaults: seed 20261223, 20 replications, 24-hour horizon. The runner executes each scenario independently, runs paired Common Random Numbers comparisons and a controlled synthetic transfer exercise.

Outputs in `output/`:
- `results.json` — scenario results, CRN comparison, transfer and verification payload.
- `reproduction-manifest.json` — seed, configuration, source SHA-256 hashes, code revision and environment.
- `report.md` — metrics and interpretation limits.

The runner fails closed if three-hospital, queue-conservation, diagnostic-capacity, CRN or transfer assertions fail.

**Evidence status:** SYNTHETIC_ONLY / NOT_CALIBRATED. Not a forecast, measured institutional KPI, clinical decision-support tool or authority to allocate real resources.


## Population frame

The run also verifies the EIC 2025 Querétaro state population frame, its 36 age-sex cohort conservation, the 144-record stratified synthetic sample and its expansion weights. The output remains an aggregate demographic representation, not a patient register or calibrated hospital demand model. See [population-frame methodology](../../docs/engineering/hospital-population-frame.md).
