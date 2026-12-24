# Querétaro three-hospital network simulation

**Module:** Synthetic Hospital Network API  
**Model:** 0.1.0  
**Classification:** SYNTHETIC_ONLY  
**Runtime:** existing local MEDFLOW demo process; volatile memory  
**Purpose:** demonstrate institution-scale hospital operations and a network-level consolidated view without connecting to live hospital systems.

## 1. Selected institutional profiles

This is a representative three-institution prototype, not a complete directory of public hospitals in Querétaro.

| Synthetic profile ID | Public institution | Published capacity reference used |
|---|---|---|
| qro-seseq-hospital-general | Hospital General de Querétaro (SESEQ) | 120 censable beds; 16 ICU beds reported separately; 32 consultorios; 11 operating rooms |
| qro-imss-hgr-1 | Hospital General Regional No. 1 (IMSS) | 291 censable beds; 38 specialty consultorios; 8 operating rooms; 2,089 workers |
| qro-issste-hg | Hospital General Querétaro (ISSSTE) | Querétaro regionalization summary: 90 censable beds, 47 consultorios and 3 operating rooms |

The model therefore contains **501 censable bed slots, 117 consultorios and 22 operating rooms** across the three selected profiles.

### Source register and interpretation

1. **SESEQ Hospital General.** INSABI/Government of Mexico reported 120 censable beds, 16 intensive-care beds, 32 consultorios and 11 operating rooms in the hospital opening profile (2 September 2020). The SESEQ hospital directory confirms the current service catalogue, including hospitalization, emergency, laboratory and imaging, but does not publish a current bed-by-department inventory. The model does not add the 16 ICU beds on top of the 120-bed denominator until their accounting relationship is confirmed.
   - https://www.gob.mx/insabi/prensa/055-nuevo-hospital-general-de-queretaro-garantiza-derecho-a-la-salud-para-los-mas-humildes-afirma-presidente
   - https://www.gob.mx/insabi/articulos/las-familias-queretanas-podran-recibir-atencion-gratuita-y-de-calidad-en-el-nuevo-hospital-general-de-queretaro-251639
   - https://www.seseq.gob.mx/hospitales

2. **IMSS HGR No. 1.** The July 2025 IMSS hospital profile reports 291 censable beds, 38 specialty consultorios, 8 operating rooms, 2,089 workers, 900 specialty consultations/day, 170 emergency consultations/day, 33 surgeries/day, 610 radiology studies/day, 7,500 laboratory studies/day and 63 discharges/day.
   - https://www.imss.gob.mx/sites/all/statics/pdf-flip/revistas/Revista-70.pdf#page=40

3. **ISSSTE Hospital General Querétaro.** The ISSSTE Rules for Operational Regionalization (prepared 6 June 2025) include a Querétaro-specific summary with 90 censable beds, 47 consultorios and 3 operating rooms. The source's population-user figure and the exact accounting scope of these capacity numbers must be confirmed with ISSSTE before calibration.
   - https://dof.gob.mx/2025/ISSSTE/Reglas-Regionalizacion-Operativa-del-ISSSTE.pdf#page=31

## 2. Evidence classification

Every input is classified as one of:

- PUBLISHED_REFERENCE: a value transcribed from the cited public source.
- SYNTHETIC_ASSUMPTION: a modeled value or rate used to make the simulation executable.
- SYNTHETIC_ONLY: all generated patient, encounter, staff, bed-state and event records.

The service deliberately distinguishes published infrastructure from unreported facts. Staffing for SESEQ and ISSSTE is estimated by applying 7.18 modeled staff per censable bed, anchored to the published HGR No. 1 staff-to-bed ratio. This is **not** a reported workforce count for either institution. Role distribution and on-duty share are also synthetic.

Daily activity for HGR No. 1 uses the published July 2025 values. For SESEQ and ISSSTE, daily activity is modeled from consultation rooms, beds and operating rooms; those volumes are not represented as official activity statistics.

Department-level bed allocations and occupancy baselines are synthetic. The service does not assert real floor plans, building counts, room locations, BIM/IFC geometry, actual shift rosters, or live operational conditions.

## 3. API routes

All routes are served by the existing /api/synthetic-hospital/* demo mount.

| Method | Route | Purpose |
|---|---|---|
| GET | /api/synthetic-hospital/network/manifest | Version, profile provenance, scenario catalogue and safety boundaries |
| GET | /api/synthetic-hospital/network/overview | Consolidated network capacity, staffing and daily activity |
| GET | /api/synthetic-hospital/network/hospitals | Three independent hospital summaries |
| GET | /api/synthetic-hospital/network/hospitals/{hospitalId} | One hospital's profile and current operational summary |
| GET | /api/synthetic-hospital/network/hospitals/{hospitalId}/state | Department, bed, staffing and event projection |
| GET | /api/synthetic-hospital/network/hospitals/{hospitalId}/beds | Complete synthetic bed inventory for that hospital |
| GET | /api/synthetic-hospital/network/hospitals/{hospitalId}/patients | Synthetic inpatient, emergency and outpatient encounter records |
| GET | /api/synthetic-hospital/network/hospitals/{hospitalId}/staff | Full workforce counts by role plus a maximum 100-record sample |
| GET | /api/synthetic-hospital/network/hospitals/{hospitalId}/departments | Department-level modeled bed allocation |
| GET | /api/synthetic-hospital/network/hospitals/{hospitalId}/events | Bounded synthetic event trace |
| GET | /api/synthetic-hospital/network/runs | Prior network simulation runs |
| POST | /api/synthetic-hospital/network/run | Run one scenario across all three hospitals |
| POST | /api/synthetic-hospital/network/compare | Compare scenarios using paired Common Random Numbers |
| GET | /api/synthetic-hospital/network/transfers | List completed synthetic transfer records |
| POST | /api/synthetic-hospital/network/transfers | Execute an idempotent synthetic transfer between facilities |
| POST | /api/synthetic-hospital/network/reset | Reset the network to its deterministic seeded baseline |

The hospital detail endpoints are facility-scoped by the path identifier. Aggregation is explicit and occurs only at network-level routes.

## 4. Running a simulation

Example overview request:

    curl -s http://localhost:4173/api/synthetic-hospital/network/overview

Run a one-day demand surge:

    curl -s -X POST http://localhost:4173/api/synthetic-hospital/network/run \
      -H "content-type: application/json" \
      -d '{"scenarioId":"demand-surge","seed":20261223,"replications":10,"horizonHours":24}'

Accepted input fields:

- scenarioId: baseline, demand-surge, staff-shortage, bed-saturation, or diagnostics-delay.
- seed: unsigned 32-bit integer; deterministic for the same model version and inputs.
- replications: integer from 1 to 50.
- horizonHours: integer from 1 to 168; default 24.

Unknown fields, invalid scenario IDs and out-of-range parameters are rejected.

## 5. Output domains

Per-hospital and network outputs include bed occupancy, available capacity, outpatient demand/completions/backlog, emergency arrivals/service/backlog, admission requests/acceptance/boarding, discharges, laboratory and imaging demand/completion/backlog, surgical throughput, synthetic staffing coverage, wait-time sensitivity and diagnostic turnaround sensitivity.

Each run returns one operational summary per hospital and a consolidated network summary. Replication means are reported separately from the first replication's inspectable event trace.

## 6. Boundaries and next calibration gates

- The network is synthetic-only and runs in memory; process restart clears state and history.
- No real patient identifiers, patient records, employee rosters or PHI are accepted.
- No write-back to the authenticated PostgreSQL Core or external HIS/EHR, ADT, LIS, RIS/PACS, pharmacy or government systems.
- No patient-level diagnosis, triage recommendation, prescription, treatment instruction or actual resource allocation is enabled.
- The three profiles are representative, not an exhaustive list of all public hospitals in Querétaro.
- Public capacity values must be rechecked with each institution before external presentation as current facts.
- Before any calibration, obtain institution-approved aggregate data with field definitions, date ranges, missingness, denominator, ownership and permission; validate bed accounting, specialty distribution, workforce FTE/shift coverage, daily throughput, length of stay, seasonality and inter-facility referral flows.
- Do not tune the model merely to match a headline number. Freeze a calibration dataset, predefine fit and holdout windows, test sensitivity, and publish the residual error and uncertainty.

This increment is an executable, institution-scale demonstration foundation. It is not an operational digital twin, a validated forecast, a clinical safety case or a production integration.


## 7. Verified state transitions and limits (Cycle 3)

The service enforces a bed/patient assignment invariant: every occupied bed references one patient, and every patient with a bed reference points back to that occupied bed. Network reconciliation also rejects duplicate patient identifiers across facilities.

Admission boarding is derived from a time-ordered queue of synthetic admission requests and bed-release events. Releases are processed before requests at the same minute; the oldest waiting request receives released capacity. Boarding at the horizon is the unresolved queue, not an algebraic subtraction.

Transfers are explicit synthetic API commands. They require an admitted patient with a consistent origin bed and an available destination bed. The patient is removed from the source census and inserted once into the destination census; the source bed enters cleaning, the destination bed becomes occupied, both facilities append event records, and global conservation is checked.

Laboratory and imaging work share a modeled diagnostic-technician capacity of six combined slots per technician-hour. This is a synthetic assumption, not a published productivity rate. The `/compare` route uses identical replication seed schedules and hospital-keyed random streams for baseline and candidate scenarios and calculates paired differences.

The admission queue remains an aggregate event model, not a full individual-level model of every clinical pathway, transport delay or specialty rule. Transfer commands demonstrate a controlled state transition but do not automatically choose a patient destination. The model remains `SYNTHETIC_ONLY / NOT_CALIBRATED`.


## 8. State resident population frame (Cycle 4)

The network overview now embeds an aggregate Querétaro population frame from INEGI EIC 2025. It represents 2,599,947 residents in private dwellings plus approximately 6,900 residents in collective dwellings, for an approximate total of 2,606,847. The collective-dwelling component is rounded by the source and is not an exact count.

The private-dwelling population is allocated into 36 age-sex cells using the reported 48.2% male / 51.8% female margins and the EIC's rounded five-year age-band percentages. Largest-remainder integer allocation preserves the exact private-dwelling denominator. Collective-dwelling residents remain unstratified because the source's age-sex shares are not applied to them.

The central synthetic hospital demo cohort is tripled from 48 to 144 records. This operational demonstration sample is distinct from the statewide resident denominator. A separate 144-record demographic sample is available with expansion weights that sum to the private-dwelling population. These records contain no names, addresses, dates of birth, diagnoses, patient IDs or encounters.

Adding the population frame does not change the three hospital profiles, their 501 modeled censable beds, staff, admissions or observed throughput. No utilization or disease burden is inferred from the resident total. Municipality-level allocation remains disabled until the corresponding official EIC 2025 table is ingested. See [Querétaro state synthetic population frame](hospital-population-frame.md) and evidence E-020.

## 9. Synthetic saturation and sustained API load validation

The catalog includes `compound-saturation`, an intentionally severe stress-only vector: 2.0× demand, 0.55 staff availability, 1.6× admission requests, 2.0× diagnostic delay factor and 0.10× accessible-bed availability. It is not a forecast, probability statement, clinical deterioration model or calibrated representation of any named hospital.

Run the paired discrete-event comparison and 30-lane loopback HTTP workload:

    npm run simulation:operational-load

The default profile executes 30 fixed-concurrency lanes (10 per hospital) for 90 seconds at a one-second target cadence. Each completed workflow reads state, beds, patients, staff, events and the network overview. Every 30 successful cycles per lane, the lane submits one compound-saturation simulation. The target is 2,700 complete workflow cycles, 16,200 GET requests and 90 POST requests (16,290 operational HTTP requests). The same runner performs a 24-hour, 30-replication common-random-numbers comparison of the baseline against all five stress scenarios (540 hospital-scenario replication outputs).

The JSON report records actual—not target—flow counts, per-lane distribution, request/status counts, response bytes, p50/p95/p99 latency, event-loop delay, CPU time, memory, scenario deltas and post-load bed/patient conservation. A performance pass uses provisional engineering tripwires (at least 70% of target cycles, p95 no greater than 3 seconds, p99 no greater than 10 seconds and no unexpected request failures). These are CI regression thresholds only; they are not production SLOs or clinical acceptance limits.

Output: `simulation/operational-load/output/report.json`. All generated records remain `SYNTHETIC_ONLY`, in-memory, non-clinical and not calibrated. Passing this workload validates only the tested code path and machine profile. It does not validate capacity, access, resilience or safety at an actual hospital.
