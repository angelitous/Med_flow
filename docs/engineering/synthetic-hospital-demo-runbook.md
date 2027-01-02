# Synthetic Hospital Demo Runbook

## Recommended presentation launch

The repository has three distinct demo workspaces. Use the Compose launcher to avoid accidentally presenting the in-memory developer-only mode:

1. On Windows, run `powershell -ExecutionPolicy Bypass -File .\deployment\start-demo.ps1` from the repository root.
2. The launcher creates `deployment/demo.env` with two independent local-only random credentials if absent, validates Docker Compose configuration, builds and starts the demo stack, waits for `/healthz`, and checks the public pages, synthetic operations PostgreSQL endpoints, Workforce projection, persisted task queue and campus API.
3. Open `http://127.0.0.1:4173/` and navigate to the linked workspaces.
4. Stop with `powershell -ExecutionPolicy Bypass -File .\deployment\stop-demo.ps1`. This stops containers but preserves the PostgreSQL volume and previously created synthetic encounters.

For Linux/macOS use the equivalent commands in `deployment/README.md`. Do not use `docker compose down --volumes` unless the intention is to destroy the isolated synthetic demo database.

## Read-only smoke check

The `scripts/demo-smoke.mjs` utility is a local-only probe. `MEDFLOW_DEMO_ORIGIN`, when set, must use `127.0.0.1`, `localhost` or `::1`; credentials, non-root paths, query strings and fragments are rejected. The utility prints its JSON result to stdout and does not accept a result-file path. CI captures that output in a shell variable, extracts the opaque encounter/task IDs in-process, restarts the application container and passes the IDs to the persistence verifier. Do not turn this smoke client into an arbitrary remote URL fetcher or write its HTTP-derived result to a caller-controlled file.


With the stack running, execute `npm run medflow:demo:smoke`. The check verifies the health endpoint, the three user-facing workspaces, PostgreSQL-backed synthetic operations, the three-hospital catalogue, Workforce read model, persisted task queue and synthetic campus routes. It performs no writes.

A synthetic consultation request also creates a specialist follow-up task linked by the opaque synthetic encounter UUID. The consultation row, `consultation.requested` event, task row and `task.created` event share the encounter-creation transaction; an idempotent replay returns the same task rather than creating another. Discharging a synthetic encounter also creates one quality follow-up task linked by the opaque synthetic encounter UUID. Task creation, its `task.created` event and encounter discharge share a PostgreSQL transaction; an idempotent replay returns the existing task rather than creating another.

CI also runs a disposable end-to-end path: it creates and completes a persisted task using optimistic version checks, validates its append-only history, creates a synthetic encounter, checks its event chain, transfers it to another modeled hospital, discharges it, verifies that the bed is released, restarts the application container and confirms that both the completed task and discharged encounter remain queryable from PostgreSQL.


## Local execution

Requirements: Node.js 22 LTS or later for local development. Docker Desktop with Docker Compose v2 is required for the recommended full-stack presentation environment.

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
