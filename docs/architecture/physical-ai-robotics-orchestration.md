# MEDFLOW — Physical AI and Robotics Orchestration

**Status:** target architecture plus simulation-only mission lifecycle slice. No live robot connector, fleet deployment or safety certification is claimed.  
**Initial domain:** non-clinical internal logistics in a controlled hospital zone.  
**Principle:** MEDFLOW orchestrates institutional work; manufacturer/fleet safety systems retain motion execution and safety-rated control.

## 1. Purpose

Connect a verified institutional task to a bounded physical mission, observe that mission, verify delivery/collection, reconcile inventory or asset state and preserve operational evidence.

MEDFLOW is not initially a robot manufacturer, motion planner or replacement for the robot safety controller. It must not send free-form natural-language motion instructions from an LLM to a robot.

## 2. First deployment scope

Initial eligible payload classes:

- clean linen;
- clean, non-sterile supplies;
- empty non-clinical equipment;
- approved maintenance parts;
- non-sensitive administrative materials where the institution permits.

Exclude from the first deployment:

- patients and patient transport;
- medications, blood products, specimens and diagnostic samples;
- sterile goods unless packaging, custody and routes are separately validated;
- hazardous, infectious, cytotoxic or regulated waste;
- controlled substances;
- open fluids, sharps and payloads requiring clinical chain of custody;
- payloads that cannot be positively identified, secured and verified.

These are initial risk controls, not a claim that excluded tasks can never be automated.

## 3. Workflow-to-mission boundary

A mission can be created only from an approved workflow task. The task remains the institutional record of why work is required; the mission is an execution artifact subordinate to it.

Sequence:

1. A local domain emits an authorized work request.
2. Workflow validates payload class, origin, destination, purpose, facility, owner and approvals.
3. Inventory/asset domain confirms the item is eligible and available.
4. Policy engine evaluates zones, timing, access, load, environment and robot capability.
5. A typed Robot Mission Dispatch contract is created with opaque references only.
6. Robot Gateway validates schema, authorization, freshness, allowed zones and robot profile.
7. Fleet adapter submits a bounded mission to the approved fleet manager.
8. Robot/fleet reports accepted, rejected, executing, paused, failed or completed.
9. MEDFLOW verifies pickup and delivery using approved sensor/scan or human confirmation.
10. Owning domain reconciles stock/asset movement and workflow task.
11. Mission and task close only after required evidence and read-back succeed.

A dispatch acknowledgement is not proof of pickup, delivery or inventory update.

## 4. Separation of responsibilities

| Component | Responsibility | Must not do |
|---|---|---|
| Workflow/task runtime | Own institutional work, owner, deadline, approvals and evidence | Execute robot motion or bypass domain rules |
| Inventory/asset domain | Own stock movements, item identity and reconciliation | Trust an unverified robot payload assertion |
| Safety/policy engine | Evaluate institution-approved zones, payloads, robot eligibility and stop conditions | Delegate policy to an LLM |
| Robot Gateway | Validate mission, idempotency, credentials, freshness and adapter response | Hold patient records or create free-form motion plans |
| Fleet manager/robot controller | Dispatch, localization, routing and robot safety control | Decide institutional procurement, clinical or access permissions |
| Evidence service | Store approved sensor/scanner/receiver attestations and provenance | Infer delivery solely from telemetry heartbeat |
| Human operator | Handle exceptions and safety intervention where required | Be bypassed where policy requires intervention |

## 5. Mission contract

The first contract is contracts/v1/robot-mission-dispatch.schema.json.

Invariants:

- mission ID and workflow task reference are opaque;
- no patient identifier, diagnosis, clinical note or free-text command;
- mission type and payload class use explicit allowlists;
- tenant and facility are mandatory;
- robot capability profile, origin and destination are registered identifiers;
- zones are explicit allowlists/denylists from the institutional map;
- authorization is a policy-engine decision with policy ID/version/hash and expiry;
- commands are idempotent and correlated to originating workflow;
- connectivity loss follows a manufacturer/site-validated safe stop or pause behavior;
- human pickup/delivery confirmation and evidence are required in the first controlled slice.

A future exception note may be stored as a separate access-controlled operational record; it must never be interpreted as motion control.

## 6. Adapter strategy

Keep internal mission semantics vendor-neutral.

- Open-RMF: fleet adapters, task dispatch and coordination of heterogeneous fleets; useful for multi-vendor scheduling and facility-level coordination.
- VDA 5050: communication between mobile robots and central fleet control; evaluate the currently published version (VDA 5050 v3.0.1, December 2026) and exact robot/fleet support before adoption.
- Vendor APIs: supported behind a dedicated adapter when integration is proprietary.
- Facility systems: doors, elevators, fire systems, BMS and maps only with written facility and life-safety approval.

VDA 5050 and Open-RMF are integration/coordination interfaces, not a substitute for site risk assessment, validated localization, protective devices, access control, traffic management, human-factors testing or operational procedures.

## 7. Safety engineering

Each mission profile requires site-specific hazard analysis and an approved operating envelope. Assess people in shared corridors, blind corners, doors, elevators, ramps, fire doors, emergency routes, isolation areas, infection control, spills, temporary obstructions, load stability, stopping distance, communications/localization/power failure, unauthorized payload access, manual takeover, emergency stop, cleaning, charging and maintenance.

Initial missions run in mapped, physically controlled, non-clinical routes with trained operators and manual fallback. Invalid mission, expired authorization, restricted-zone entry, loss of required communications or safety-system fault must trigger the manufacturer-validated safe state.

ISO 3691-4:2023 is a relevant published reference for driverless industrial trucks and systems, including AGV/AMR applications within its scope. Verify edition, amendments and successor at procurement and commissioning; do not claim compliance without assessment and site validation.

## 8. Robotics data and learning pipeline

The operational database and robotics training dataset are different products.

With institutional permission, capture mission goal/task class, robot model/firmware/configuration/safety profile, map/environment version, sensor calibration and time sync, pose/velocity/odometry/localization quality, obstacle/route observations, dispatch/acceptance, teleoperation/intervention, payload state, pickup/delivery evidence, failures/near misses/stops/recovery, independent outcome labels and simulator/scenario provenance.

Raw camera/LiDAR/audio may capture people and sensitive spaces. Do not retain/export by default. Define field-of-view masking, edge processing, minimization, access, retention and deletion before collection. Operational service agreements do not automatically grant model-training rights.

Do not use clinical patient data as a substitute for physical robot demonstrations. Learn movement policies from valid sensorimotor trajectories, simulation and approved demonstrations. Workflow records provide task intent, constraints and outcome labels.

## 9. Roadmap

- R0 — Contract and simulation: payload allowlist, state machine, authorization expiry, evidence and safe transitions; no robot.
- R1 — Shadow mode: MEDFLOW proposes mission; human performs task; compare feasibility and actual handling.
- R2 — Single robot in controlled non-clinical route: approved fleet interface, site safety review, supervision and scan-based handoff.
- R3 — Multi-robot/fleet: congestion, charging, bidding, prioritization, elevator coordination and vendor adapters.
- R4 — Robotics learning: governed sensorimotor demonstrations, simulation, offline training/evaluation and staged releases.
- R5 — New payload classes: separate hazard analysis, custody design, validation and institutional authorization.

## 10. Acceptance measures

Mission acceptance/rejection; verified pickup/delivery; task-to-mission latency; mission time; human intervention; route deviation; stop/recovery rate; utilization/charging; cost per verified delivery; inventory reconciliation mismatch; near misses/safety incidents; telemetry completeness.

Compare against a measured human baseline with uncertainty. A higher trip count alone does not prove lower total cost or safer service.

## 11. References

- VDA 5050 official releases: https://www.vda.de/en/topics/automotive-industry/vda-5050
- VDA 5050 schema resources: https://github.com/VDA5050
- Open-RMF documentation: https://open-rmf.readthedocs.io/
- Open-RMF source/fleet adapters: https://github.com/open-rmf
- ISO 3691-4:2023 catalogue: https://www.iso.org/standard/70660.html
- Zhang et al., Scientific Reports (2026), hospital logistics robot study, DOI: https://doi.org/10.1038/s41598-026-49800-9. This is a single-centre study, not a direct estimate of MEDFLOW performance or Mexican hospital economics.
