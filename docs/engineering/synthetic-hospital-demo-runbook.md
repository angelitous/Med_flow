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
