# Synthetic Hospital Demo Runbook

## Local execution

Requirements: Node.js 20 or later.

1. Install the repository lockfile dependencies with npm ci --ignore-scripts --no-audit --no-fund.
2. Run npm test.
3. Start the service with npm start.
4. Open http://localhost:4173/synthetic-hospital.html.
5. Use the campus explorer to select a building and floor.
6. Select a scenario and run it with a fixed seed. Use the comparison action to compare the five configured scenarios.

The demonstration is served by the same local Node.js process as the existing MEDFLOW prototype. It does not need internet access after repository dependencies have been installed.

## Demonstration sequence

1. Start with the full campus and regional network.
2. Select the general hospital, then inspect its floors, departments and bed capacity.
3. Compare the base scenario with emergency demand surge.
4. Run staff shortage and bed saturation to show that the model changes waiting and boarding metrics.
5. Run diagnostic delay to show the diagnostic turnaround sensitivity.
6. Open the run history and verify the run identifier, seed and replication count.

## Reproducibility

Keep the same seed, scenario identifier, model revision and replication count to reproduce numeric outputs. Run identifiers and timestamps change on each execution.

## Interpretation rules

All displayed quantities are synthetic. A simulated mean is not a real hospital KPI, baseline, target or forecast. Do not use output to guide patient-level decisions or public resource allocation. The first version is a 2.5D spatial model and a discrete-event simulation, not an IFC/BIM model or a connected live digital twin.

## Reset and persistence

The reset command clears the volatile simulation history. The synthetic seed dataset is re-generated on service start. All state is held in process memory and is not durable.


## Inspect the connected operational state

After running a scenario, the live-state panel reports arrivals, accepted admissions, boarding patients, active tasks, occupied staff slots and diagnostic completions. The event feed and task queue are projections from the same runtime version as the API.

Useful local read routes:
- `GET /api/synthetic-hospital/state`
- `GET /api/synthetic-hospital/events`
- `GET /api/synthetic-hospital/tasks`
- `GET /api/synthetic-hospital/staff`
- `GET /api/synthetic-hospital/beds`

A scenario run resets the projection to the seeded baseline and replays the first replication's event stream. The KPI summary still aggregates all replications. A comparison run is analytical only and does not mutate the current operational projection.

For command demonstrations, read `stateVersion` from the state endpoint and submit it as `expectedVersion`. Use a unique `commandId` when posting `bed.assign`, `patient.discharge`, `task.update` or `staff.setAvailability` to `POST /api/synthetic-hospital/commands`. A retry with the same command ID returns the prior result; a stale state version returns HTTP 409. These are synthetic engineering controls, not production permissions.


## Synthetic intervention stress laboratory

The laboratory exposes a pairwise scenario catalogue and a bounded run endpoint:

- `GET /api/synthetic-hospital/intervention-lab/scenarios`
- `POST /api/synthetic-hospital/intervention-lab/run` with `seed`, `casesPerScenario` (1–500) and `replications` (1–20).

For a full local stress campaign, run:

```bash
npm run simulation:interventions:stress
```

The CLI writes a deterministic JSON summary to `simulation/interventions/output/stress-report.json`. The default campaign generates 400 synthetic workflow cases per scenario and runs 10 operational replications per scenario. The report includes pairwise factor coverage, anomaly-detection rates, data-quality issue counts, wait/boarding/diagnostic metrics and a machine-readable quality gate.

Do not use the synthetic parameters as institutional baselines. The report is not a measure of clinical accuracy, treatment effectiveness or hospital capacity. A failed input case is intentionally rejected; the laboratory must never fill in missing clinical information as if it were observed.
