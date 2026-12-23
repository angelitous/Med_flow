# MEDFLOW Synthetic Hospital Environment

## Purpose

The Synthetic Hospital Environment is an isolated demonstration bounded context. It gives investors and public-sector evaluators a navigable representation of a high-complexity hospital, a connected regional network and reproducible operational simulations. It is not a clinical system of record and does not claim to represent the measured operation of a real hospital.

The conceptual reference pattern is a large academic multi-specialty campus and regional network. Chang Gung Memorial Hospital is a research benchmark for scale and service differentiation only. MEDFLOW does not reproduce its plans, data, identity, assets, workflows or institutional relationships.

## Delivery boundary

Version 1 uses a dependency-free isometric 2.5D SVG campus view in the existing Node.js web application. The spatial model is semantic and navigable: campus, building, floor, department and bed. It is not yet a surveyed architectural model, IFC/BIM deliverable or fully three-dimensional digital twin.

The first implementation intentionally avoids a new renderer or a cloud visualization dependency. A Three.js/React Three Fiber scene and IFC import can be evaluated after the domain model, asset budget and browser-performance requirements are stable. The current SVG representation remains useful as a deterministic low-bandwidth overview.

## Domain model

- One synthetic tertiary hospital, SYN-HOSP-01, in a conceptual Querétaro setting.
- One central campus with seven buildings and 28 floors.
- Twenty-one departments with explicit building and floor references.
- A declared 1,240-bed capacity reconciled from floor-level capacities.
- Five synthetic network facilities with distinct roles.
- A generated sample of 144 synthetic encounters (tripled from 48) and a 1,240-slot bed inventory.

No real patient names, identifiers, records, facility plans or staffing rosters are included. Every record is marked SYNTHETIC_ONLY.

## Bounded-context integration

The context is separate from the clinical Core and its PostgreSQL persistence. It is mounted in the existing HTTP server under /api/synthetic-hospital/* and serves the public explorer at /synthetic-hospital.html.

Read endpoints:
- GET /api/synthetic-hospital/overview
- GET /api/synthetic-hospital/campus
- GET /api/synthetic-hospital/scenarios
- GET /api/synthetic-hospital/runs

Command endpoints:
- POST /api/synthetic-hospital/run
- POST /api/synthetic-hospital/compare
- POST /api/synthetic-hospital/reset

The response envelope carries a resource kind, schema version and SYNTHETIC_ONLY environment marker. Commands reject unknown properties, invalid scenario identifiers, invalid seeds and replication counts outside 1–100.

The current service is in-memory and resets on process restart. It does not write to the production Core, PostgreSQL, external EHR, LIS, RIS/PACS or pharmacy systems. The command center is a read-only demonstration of generated operational state.

## Simulation model

The engine is a seeded discrete-event queue model over a simulated eight-hour shift. It represents arrivals, assignment to a finite pool of clinicians, service duration, diagnostic turnaround, admission demand and bed-capacity constraints.

Five scenarios are defined: baseline, emergency demand surge, staff shortage, bed saturation and diagnostic delay. Each can be run with a fixed seed and 1–100 independent replications. A comparison command uses the same base seed across scenario definitions and summarizes mean arrivals, waiting, boarding, diagnostic delay and clinician utilization.

Parameters are hypothetical demonstration inputs. They are not estimates or measurements from Querétaro or any other hospital. The model is not calibrated to a specific facility. Output is operational sensitivity evidence only; it must not be used to predict clinical outcomes, allocate actual staff, direct patient care or claim causal improvements.

## Reproducibility and evidence

Each run records:
- scenario identifier and versioned parameters;
- random seed and replication count;
- simulation horizon;
- per-replication summary;
- event timeline from the first replication;
- synthetic-only and not-calibrated evidence labels.

The same seed, model version and parameters reproduce the same numeric summaries. Run timestamps and run identifiers are execution metadata and are not deterministic.

## Safety and governance

- Synthetic data only. Do not upload or enter patient data.
- No diagnosis, triage recommendation, prescription, treatment recommendation or clinical signing.
- Scenario output is not an operational forecast.
- No automatic writes to clinical Core or external systems.
- Role selection in the existing demo is not production authorization.
- The prototype is not a certified medical device, safety case, security assessment or statement of legal compliance.

## Evolution path

1. Complete route, schema, unit and browser smoke tests.
2. Connect selected read models to Core through versioned contracts without sharing ownership of writes.
3. Add explicit IFC-space mapping only after receiving institution-approved BIM assets.
4. Upgrade the spatial renderer to real 3D only when interaction and performance needs justify the added dependency.
5. Calibrate simulation parameters only from institution-approved, de-identified aggregate operational measurements with a documented validation protocol.
6. Keep any future live digital-twin connection separately authorized, auditable and disabled by default.


## Spatial-state aggregation

The campus resource exposes synthetic bed counts by floor, derived from generated bed slots. A department may span multiple floors within its building; its catalog `floorId` is the primary location. Floor memberships are validated against the owning building.


## Operational state projection

The runtime consumes the complete event stream from the first deterministic replication and applies transitions to a single in-memory projection:

1. `arrival` creates an encounter projection and initial assessment task.
2. `assessment_started` assigns an available synthetic ED physician; `assessment_completed` closes the task and releases the resource.
3. `diagnostic_requested` opens a diagnostic task and records technician assignment where capacity is available; `diagnostic_completed` closes it and releases the resource.
4. `admission_requested` checks the scenario's new-admission capacity limit and available beds in the requested inpatient department. A valid bed is occupied; otherwise the episode enters `boarding` and a blocked placement task is created.
5. A successful admission creates an inpatient handoff task and schedules a deterministic synthetic discharge from the event's planned length-of-stay value.
6. Discharge changes the bed to `cleaning`; a follow-up event makes it `available` and closes the cleaning task.

Every processed event increments a state version and creates a trace record. Duplicate event identifiers are ignored. Synthetic commands use an expected state version and command identifier to reject stale writes and make retries idempotent. The read model exposes patients, beds, staff, tasks, events, department counts and operational counters.

The scenario's aggregate KPIs are calculated across all requested replications. The visual operational projection is derived from the first replication only so that a single coherent trace can be inspected. These are deliberately separate evidence products and must not be conflated.

The runtime uses an in-memory projection and synthetic actors. The `actorRole` field is attribution metadata, not an authorization boundary. There is no database persistence, production-grade role authorization, external event broker, clinical Core write path or real staff/bed feed. A process restart clears the runtime and history.


## EIC 2025 resident population frame

A separate aggregate frame represents the statewide Querétaro resident population at approximately 2,606,847, comprising 2,599,947 residents in private dwellings plus an approximate 6,900 residents in collective dwellings. The EIC 2025 sex and age structure creates 36 weighted cells within the private-dwelling denominator. It does not generate millions of identifiable records or infer clinical histories.

The hospital demo census has been tripled from 48 to 144 synthetic operational records. This is separate from the statewide demographic frame. It does not change the modeled 1,240-bed campus or the 501-bed three-hospital capacity model. Municipality-level distribution is not yet implemented pending ingestion of official municipal EIC 2025 estimates. See [population-frame methodology](../engineering/hospital-population-frame.md).
