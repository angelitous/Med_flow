# Hospital network model specification

## Purpose and scope

Executable synthetic prototype for exploring operational interactions across three selected public-hospital profiles in Querétaro: one SESEQ, one IMSS and one ISSSTE profile. It is not an exhaustive directory of public hospitals.

## Entities

- Hospital: identity, capacity provenance, synthetic department allocation, workforce estimate, bed inventory and operational state.
- Patient: synthetic identifier, encounter, care setting, admission status, hospital and optional bed assignment.
- Bed: facility-scoped identifier, department, status and optional patient reference.
- Transfer: idempotent command and event trace linking source/destination hospital and bed.
- Admission request: synthetic event with timestamp, patient reference and planned length of stay.
- Diagnostic work: laboratory and imaging orders constrained by a shared technician-hour budget.

## Core invariants

1. Every occupied bed has exactly one patient reference.
2. Every patient with a bedId points to exactly one occupied bed whose patientId points back.
3. Patient identifiers are unique across the three hospital censuses.
4. Bed counts reconcile against inventory.
5. Each completed transfer has one source exit and one destination entry and preserves total network census.
6. Admission requests are accepted or remain in the boarding queue at the horizon.
7. Laboratory plus imaging completions do not exceed shared diagnostic capacity.

## Event semantics

Admission requests and discharges receive event times within the scenario horizon. An initial pool of accessible beds is available at time zero. At equal event times, a bed release is processed before an admission request. A release is assigned to the oldest waiting request immediately. Requests still waiting at the horizon contribute to boarding; admission waits include accepted requests only.

Transfers are explicit API commands. The service validates source patient/bed linkage and destination bed availability before changing either hospital. The patient leaves the source census and enters the destination census once; the source bed moves to cleaning and the destination bed becomes occupied.

## Scenario comparison

The CRN comparison reuses the same replication seed schedule and hospital-keyed random streams for baseline and candidates. Candidate-minus-baseline differences are averaged within matched replication pairs. This reduces Monte Carlo comparison noise; it does not prove real-world validity.

## Synthetic parameter boundaries

Published infrastructure values retain provenance. Department-level bed allocation, patient cohort, unreported activity, arrival timing, length of stay, workforce distribution, scenario multipliers and six diagnostic slots per technician-hour are synthetic assumptions.

## Exclusions

No real patient or employee records, PHI, institutional credentials, clinical recommendations, ambulance travel times, live integrations, EHR write-back, approved calibration dataset, external validation or medical-device conformity claim is included.
