# ADR-025 — Workflow-governed physical execution through a vendor-neutral Robot Gateway

- **Status:** Proposed
- **Date:** 2026-12-21
- **Scope:** first robotics integration boundary; non-clinical logistics only

## Context

MEDFLOW is extending digital workflow resolution toward physical task orchestration. A hospital task may require delivery, collection or replenishment, but the task remains an institutional work record and must be separate from robot mission execution.

Direct LLM-to-robot control, agent access to fleet credentials and robot writes into inventory/workflow databases would bypass domain ownership, institutional authority and safety checks.

## Decision

1. Existing Workflow/Task remains the source of institutional work and authorization context.
2. A separate Robot Gateway owns mission-contract validation, dispatch idempotency, adapter credentials, mission correlation and robot/fleet event normalization.
3. The gateway accepts only typed, versioned mission requests; no natural-language motion instructions.
4. Dispatch requires current explicit allow from an institution-approved policy version, source task reference, valid facility/zone map, robot capability profile and bounded payload.
5. First eligible classes: clean linen, clean non-sterile supplies, empty non-clinical equipment, approved maintenance parts and non-sensitive administrative materials.
6. Initial exclusions: patient transport, medications, specimens, blood products, hazardous/infectious waste, controlled substances and unvalidated sterile goods.
7. Robot/fleet controller retains motion planning and safety-rated control. MEDFLOW cannot override emergency stop, protective fields, restricted areas or manufacturer safety state.
8. Pickup/delivery evidence and inventory/asset read-back are required before parent workflow closure.
9. Robot telemetry and sensor data are governed separately from patient data. Operational service agreements do not imply training rights.
10. Open-RMF, VDA 5050 and vendor-specific protocols remain replaceable adapters. Select a deployment protocol only after vendor capability discovery and site testing.

## Consequences

### Positive

- Preserves domain ownership and human authority.
- Supports multiple robot vendors without binding workflow semantics to one protocol.
- Creates a controlled path from simulation to supervised physical operations.
- Connects operational tasks to measured physical outcomes.
- Allows robot orchestration to be priced separately from hardware.

### Costs

- Adds mission lifecycle, adapter, safety and site commissioning work.
- Requires facility map, zone registry, robot capability registry and security integration.
- Requires explicit human handling for payload custody until automated proof is independently validated.
- Requires separate sensor-data governance and hardware/vendor agreements.

## Rejected alternatives

**Direct LLM-to-robot API:** rejected because model output is not authorization and natural language is not a safe motion contract.

**Robot writes inventory directly:** rejected because inventory/asset domains own their ledgers. Telemetry is evidence for a domain command, not the stock movement itself.

**Build proprietary AMR hardware immediately:** rejected for initial market entry because it adds capital requirements before repeatable software demand and hardware gaps are demonstrated.

**Make one fleet protocol the internal domain model:** rejected because vendor/site support varies. Keep internal mission semantics stable and use adapters.

## Validation plan

1. JSON Schema tests, including rejection of additional properties and excluded payloads.
2. Deterministic state-machine tests for authorization, expiry, evidence and terminal states.
3. Negative tests for tenant/facility mismatch, restricted zones, unknown robot capability and missing confirmation.
4. Simulation of dispatch timeout, duplicate callback, out-of-order event, network loss, robot fault and partial delivery.
5. Robot/vendor capability matrix and site hazard analysis.
6. Shadow-mode comparison against human task execution.
7. Supervised commissioning in a controlled non-clinical route.
8. Independent safety review before real movement.

## References

- VDA 5050: https://www.vda.de/en/topics/automotive-industry/vda-5050
- Open-RMF: https://open-rmf.readthedocs.io/
- ISO 3691-4:2023: https://www.iso.org/standard/70660.html
- MEDFLOW physical AI/robotics orchestration architecture
- MEDFLOW governed AI runtime architecture
