# MEDFLOW — Querétaro institutional prototype delivery plan

- **Purpose:** deliver a functional, reproducible prototype for an institutional evaluation with the Secretaría de Salud de Querétaro.
- **Product boundary:** on-premises hospital operating and intelligence platform; the first demonstration is a decision-support and operational-coordination prototype, not a replacement HIS/EHR.
- **Evidence baseline:** combined integration candidate PR #131. The candidate remains unmerged and this document does not authorize deployment or production use.
- **Data classification:** all hospital records and future-state scenarios in the public demonstration are synthetic unless an exact public dataset is separately version-pinned and identified as such.

## 1. Delivery objective

Demonstrate one coherent system that can:

1. represent a small synthetic hospital network and its operational state;
2. model supply, logistics, workforce, equipment and physical/digital capacity under alternative demand and budget scenarios;
3. show how a decision changes downstream constraints and resource gaps;
4. preserve source, version, assumptions, provenance and review state; and
5. run repeatably inside a local, institution-controlled environment.

The prototype should answer an institutional question, not merely show that MEDFLOW has many modules:

> Given a defined population-reference scenario, what modeled supply and resource constraints may emerge across municipal planning nodes, what assumptions drive them, and which interventions are worth evaluating?

The simulator provides scenario analysis and sensitivity, not an empirically calibrated forecast. It must never label a synthetic scenario as an observed Querétaro hospital outcome.

## 2. Recommended demonstration scope

Keep the first presentation to three connected journeys. The rest of the architecture remains visible as a roadmap, not as a list of claims.

### Journey A — State and hospital-network planning laboratory

**Current demonstrable path:** open the read-only Strategic Planning Lab UI, select a scenario set, choose a bounded horizon/replication count and seed, run the existing engine, inspect annual projections and risk flags, then export CSV/JSON with configuration hash and source commit. The UI is a thin presentation adapter over the existing command-line model; it does not fork or reimplement business logic. Its latest UI/API integration is in this candidate and remains subject to exact-HEAD CI.

**Current implementation foundation:** the strategic simulator and Querétaro planning configuration in PR #127, carried into the combined candidate. It uses 18 municipal planning nodes. Its 2025 population reference is specifically residents in occupied private dwellings, not a claim of total official population. Supply, workforce, equipment and resource-capacity profiles are synthetic assumptions scaled to those municipal references; resource rates are hypothetical per-1,000-resident planning ratios, not verified hospital inventories, bed counts, rosters or service capacity. The engine supports multi-year scenarios, independent replications, sensitivity analysis, budget and logistics models, and reproducible machine-readable outputs.

**Presentation rule:** put assumptions beside each chart. Separate official population/source observations from synthetic hospital configuration, model parameters and future scenarios. A 5-year result is a conditional simulation, not a promise or prediction that a specific municipality or hospital will experience that outcome.

### Journey B — Hospital operational flow

**Data-plane contract implemented in this candidate:** the command center and campus operational projection now read the same patients, encounters, bed assignments, tasks and append-only events from the PostgreSQL synthetic_demo schema. The conceptual 2.5D campus geometry and its what-if scenario history remain separate analytical models; they do not create or mutate operational records. Legacy in-memory patient/bed/admission/task paths are disabled, and old campus operational routes return HTTP 410.

**Current demonstrable path:** create/register a synthetic encounter in Synthetic Operations; verify the same encounter ID, patient reference, hospital/service, active bed assignment, task and event history in the command-center census and the campus operational projection; transfer it and discharge it; confirm the same transition/event stream across all workspaces; restart the app container and verify persistence. The campus's what-if simulation is intentionally read-only relative to this operational state.

**Current implementation foundation:** the synthetic multi-hospital operations catalogue, task/workflow runtime, PostgreSQL-backed demo environment and the new canonical campus projection. Dashboard and campus live operational views share synthetic_demo; the conceptual campus geometry and three-hospital capacity what-if model are separate analytical assets. The three-hospital Querétaro reference profile combines dated public capacity references (with different publication dates) and synthetic operating assumptions; it is not a current authoritative state inventory. The public references must be displayed with their source dates.

**Presentation rule:** explain that incumbent hospital systems remain authoritative for real patient and encounter records until an institution approves an adapter and source-of-truth mapping. Do not enter patient information into the demo.

### Journey C — Evidence, governance and supervised review

**Operational continuity acceptance:** an encounter created from the durable operations workspace must be visible with the same primary identifier in the dashboard and campus projection, with no duplicated patient or bed records. Any campus geometry/resource with no explicit service crosswalk must show “no mapping” instead of inventing a bed count. Campus what-if results must not alter the persisted operational source.

**Demonstrate:** inspect the PISET workspace's aggregate indicators and provenance, the source registries/intake contracts, and a governed clinical-documentation example using synthetic data only. Show suppression and uncertainty rather than inventing detail when evidence is missing or too small. Do not imply that registry presence means the source file has been acquired, imported or calibrated.

**Current implementation foundation:** PISET population-health signals and source-version provenance, aggregate-only workforce projection, clinical-documentation contracts/runtime, and HPSIE Stage 1/2 governance. The HPSIE offline es-MX ASR scorer has now been ported as a research-only benchmark; it scores predictions produced separately and does not execute or download models.

**Presentation rule:** do not present an alert as an outbreak declaration, a generated clinical text as a signed clinical record, or an ASR benchmark as clinical accuracy. The synthetic HPSIE Voice Lab now demonstrates local microphone capture, AES-256-GCM custody, SHA-256 provenance, manual transcript candidates and simulated review using fictional content only. It is not the clinical Capture pathway and does not process PHI, execute ASR inference or perform clinical write-back.

## 3. What is in the prototype versus what is not

| Capability | Prototype posture | What may be claimed |
|---|---|---|
| Hospital command center and operational workspaces | Demonstrable with synthetic records | Connected operational workflow and review surfaces |
| Multi-hospital synthetic demo | Persisted in an isolated PostgreSQL demo stack; synthetic E2E passed on the current candidate | Repeatable local demonstration with durable synthetic state |
| Strategic supply and capacity simulation | Implemented in the candidate; CI validation is required on the final presentation SHA | Scenario and sensitivity analysis under declared assumptions |
| Querétaro public-source evidence | Source registry, qualification contracts and intake/backtest tooling exist; actual package mapping and validation remain outstanding | Reproducible acquisition path, not calibrated state estimates |
| PISET population signals/workforce aggregates | Aggregate and privacy-bounded implementation | Review-only signals and scoped counts, not staffing adequacy or individual-level analysis |
| Clinical documentation and HPSIE Stage 1/2 | Governed synthetic development path | Candidate facts and supervised review, not autonomous clinical action |
| HPSIE es-MX ASR benchmark | Offline research scorer and contracts ported; no real corpus/model run is claimed | Evaluation harness, not ASR performance or clinical validity |
| Synthetic HPSIE Voice Lab | Implemented in isolated `synthetic_demo` store | Local push-to-talk WAV capture, AES-256-GCM custody, hash verification, manual candidate and simulated review; no PHI or ASR inference |
| Supply requisition and maintenance workflows | Operational code and workflow foundations are present in the integration tree | Synthetic workflow path only after its demo route is verified |
| Live hospital HIS/EHR, LIS/RIS/PACS, ERP, HR or procurement integration | Not commissioned against a real institution | Adapter architecture and integration plan only |
| Real inventory, staffing, equipment and demand calibration | Requires institution-authorized datasets and owner review | Not yet available |
| Clinical diagnosis, prescribing, signing, patient audio or PHI capture | Disabled / outside prototype acceptance | Must not be represented as available |
| Institutional production deployment | Not accepted | Requires separate technical, security, privacy, clinical and institutional gates |

## 4. Delivery sequence

### P0 — Freeze a reliable presentation build

- A focused, read-only Strategic Planning Lab screen has been added to this candidate over the existing Querétaro simulation engine. It exposes scenario selection, bounded horizon/replications, seed, annual outputs, risk flags and CSV/JSON export. Keep calculations in the existing server-side simulation modules; do not duplicate business rules in browser JavaScript. Exact-HEAD CI must pass before treating it as a presentation release.
- Keep the current scenario model deterministic and bounded. Reject arbitrary config paths, unknown scenario IDs, excessive horizons/replications and unsupported input fields. Do not add an endpoint that launches arbitrary subprocesses or writes to arbitrary filesystem paths.

- Keep PR #131 as the single combined candidate; do not merge stale feature branches into it.
- Run the complete repository suite, integration readiness, migrations, strategic simulation, interoperability simulation and synthetic demonstration E2E on the exact final HEAD.
- Confirm the local Docker Compose start/stop path works from a clean Windows workstation and that the PostgreSQL volume survives an application restart.
- Prepare deterministic seed data and a small set of named scenario configurations. Record scenario ID, random seed, configuration version, commit SHA and output manifest.
- Verify every visible chart and table labels synthetic values, units, period, geography, source/version and assumptions.
- Add a read-only fallback path: saved results and screenshots should be available if a live scenario run or network connection fails during the meeting.

**Exit criterion:** an operator other than the developer can start the local demo, run the journeys, reset or restore the known synthetic state, and reproduce the same scenario outputs from the recorded seed and commit. The Strategic Planning Lab UI is now present in the candidate; the remaining P0 checks are exact-HEAD CI, clean workstation launch and an operator-led rehearsal.

### P1 — Make the planning result decision-useful

- Select a small scenario set: baseline; population/demand pressure; supplier/lead-time disruption; budget squeeze; and combined stress.
- For each scenario show: outcome, affected geography/resource, first risk period, assumption delta, uncertainty/sensitivity driver, and a possible intervention to evaluate.
- Export the scenario definition, comparison table and machine-readable evidence manifest. Do not display unexplained model scores.
- Separate procurement, payroll, maintenance and capital budgets. Do not allow a user to interpret one budget constraint as an automatic cut to another budget.
- Keep intervention effects labelled as modeled assumptions until institution-specific empirical evaluation is complete.

**Exit criterion:** the audience can identify at least one constrained resource, understand which assumptions caused the signal, compare alternatives and see what data would be required to test the result.

### P2 — Prepare an authorized Querétaro data-calibration track

Request a bounded aggregate evidence package, not unrestricted patient records. The institution/data owner should approve the exact sources, period, geography, intended purpose, licence/legal basis and transfer method.

Minimum useful input families:

- monthly service demand and activity by facility/municipality/service, with definitions and coverage;
- admissions, transfers, discharges, length-of-stay and bed/capacity snapshots with period and source timestamps;
- inventory movements, on-hand stock, order quantities, partial receipts, supplier lead times and stockout records by SKU/category;
- approved supplier reliability and logistics constraints;
- budget allocations/expenditure by non-interchangeable budget type;
- aggregate workforce assignments or FTE by facility, service and role, plus the agreed interpretation of the count;
- equipment fleet/availability, downtime, maintenance and replacement evidence;
- official facility-to-municipality crosswalks and institution-universe definitions.

Every file must be version-pinned and hashed. Preserve source publication/cut dates, dictionary, units, numerator/denominator semantics, missingness and coverage. Do not sum non-additive monthly snapshots; do not turn missing records into zero; suppress small cells under the approved privacy rule.

Start with 24–36 months only where the source actually provides complete, comparable observations. This is a proposed analysis window, not an assumption that those records exist. Hold out a final time period for evaluation; do not calibrate and score on the same observations.

**Exit criterion:** data owners sign off the source mapping and universe; independent reviewers accept quality/coverage checks; temporal back-testing is reproducible; calibration and uncertainty reporting are documented. Until then, outputs remain SYNTHETIC_ONLY / NOT_CALIBRATED or PUBLIC_DATA_SEEDED_SYNTHETIC_SENSITIVITY_STUDY, as applicable.

### P3 — Convert prototype evaluation into a bounded institutional pilot proposal

- Select one participating facility and one operational use case, preferably supply/capacity planning or discharge-to-bed-turnover coordination.
- Map the incumbent system of record and define MEDFLOW's initial read-only boundary.
- Agree baseline metrics, owners, target hardware, network zones, downtime fallback, security test, support model, data return/exit and acceptance thresholds.
- Prepare a separate pilot threat model, installation/restore evidence, identity and permissions commissioning, RLS/storage/background-job isolation checks, audit review and operational runbooks.
- Activate only the data and workflows explicitly accepted by the institution.

**Exit criterion:** written institutional authorization, named accountable owners, accepted data and security controls, tested restore/rollback and agreed pilot success measures.

## 5. Presentation plan for the Secretaría de Salud de Querétaro

### Suggested 20-minute structure

1. **Institutional problem and objective — 3 minutes.** Describe the fragmentation between demand, capacity, supply, logistics, workforce and equipment as the problem MEDFLOW is designed to coordinate. Do not claim quantified local deficits without official evidence.
2. **Strategic planning lab — 7 minutes.** Use the read-only planning screen (or, until it exists, a saved output pack from the exact candidate SHA). Compare baseline versus combined pressure. Show one resource gap, the period in which it emerges, the budget/logistics constraint and the sensitivity driver.
3. **Hospital operational loop — 5 minutes.** Open the durable Synthetic Operations workspace, follow one synthetic encounter through transfer/discharge and show task ownership and event history.
4. **Evidence and governance — 3 minutes.** Show source lineage, the distinction between public-source evidence and synthetic assumptions, privacy suppression, limitations and deliberately disabled capabilities.
5. **Pilot request — 2 minutes.** Ask for a technical discovery session, an institutional counterpart, source/data owners and permission to define a bounded aggregate-data evaluation. Do not ask the institution to accept a forecast as validated.

### Materials to take

- local-only demonstration laptop and a preflighted isolated Compose environment;
- one-page architecture showing on-prem deployment, institution-owned data, modular monolith, PostgreSQL/RLS, adapters and governed workflows;
- one-page scenario comparison with assumptions and synthetic-source labels;
- one-page evidence and limitations register;
- pilot discovery checklist and the exact aggregate data specification;
- CI/test and reproducibility evidence for the exact candidate SHA;
- a short screen-recorded or screenshot fallback from the same commit and synthetic dataset.

### Recommended institutional ask

Request authorization to conduct a scoped technical and operational discovery—not immediate production access. The first meeting should establish sponsor, operations owner, IT/security owner, data-governance owner, facility scope, incumbent systems of record, available aggregate sources, baseline metrics and the appropriate procurement/evaluation route.

## 6. Audit disposition

| Audit finding | Disposition for the functional prototype |
|---|---|
| Large historic PR graph with duplicate/stale branches | Keep one combined candidate. Cherry-pick only isolated, proven, additive modules after dependency and migration review. |
| #66 and #67 define competing partner-capacity designs / migration numbering | Do not combine both. The current migration train uses one selected path; retain the alternative as superseded until separately re-evaluated. |
| #106 carries an old supply-workflow RLS fix with a migration-number collision | Do not apply the stale migration. Preserve the current 0039/0047 workflow-start correction sequence and its tests. |
| #45/#47 maintenance and non-clinical supply workflows; #49/#51/#53 workforce lifecycle; #58 care-team authorization | Their implementation foundations are already in the current integration tree. Verify the exact user-facing route before claiming each as a demo journey. |
| #98/#105 clinical case-rate bridge and persistent governance registry | Defer from the initial live presentation. It needs stable source/denominator provenance, institution-owned approval records, independent epidemiological review and migration sequencing. |
| #104 physiologic monitoring | Defer. Dataset licence/use restrictions and cohort semantics require separate review; synthetic fixtures are not training or clinical evidence. |
| #124 Capture voice-session/audio-custody Stage 3 proposal | Keep as a proposed ADR only. Its candidate migration is now 0056_capture_voice_session_and_audio_source_custody.sql, after migration 0055. No migration, capture runtime, microphone or PHI path is authorized by this plan. |
| #125 es-MX ASR benchmark | Include as a research-only engineering tool. It does not run inference, download models/audio or establish clinical performance. |
| #41 synthetic clinical case atlas and broad clinical-learning extensions | Retain as a separate validation/research stream. Do not let it delay the institutional operations and planning demo. |
| Historical architecture, AI-agent and robotics PRs | Keep as roadmap or separate engineering tracks unless they directly unblock a tested user journey. Do not expand the first demo surface. |

## 7. Non-negotiable demonstration controls

- Mark synthetic scenarios and any derived figures visibly.
- Never blend official population/source values with invented facility, staffing, inventory, supplier or budget values without explicit labels.
- Show the source period and freshness; never imply live integration where only a registered source or fixture exists.
- Keep alerting review-only; keep clinical decisions and approvals with authorized professionals.
- Do not expose patient/staff identifiers, credentials, audio or PHI in demo data, screenshots, reports or logs.
- Do not activate external write-back, procurement commitment, clinical signing, autonomous diagnosis or physical execution.
- Keep the prototype local and institution-controlled. Do not expose the DEMO stack to a hospital network.

## 8. Definition of done

The institutional prototype is ready for presentation when all of the following are true:

1. A clean local launch succeeds from documented steps.
2. The durable Synthetic Operations journey and the strategic scenario comparison are reproducible from the same candidate commit; any separation between demo data contexts is disclosed.
3. The synthetic PostgreSQL demo survives an application restart and the demo can be restored to a known starting state.
4. Scenario outputs carry seed/configuration/commit provenance and can be exported for review.
5. Critical tests, migration and integration readiness checks pass on the exact final HEAD.
6. Every interface shown has an accurate status: implemented, synthetic-only, registered-not-connected, research-only, proposed or blocked.
7. The presenter can explain what data is real/public, what is synthetic, what is uncalibrated and what institutional authorization is required next.

Passing these criteria establishes a functional prototype for institutional evaluation. It does not establish production readiness, clinical validity, legal compliance, empirical forecast accuracy or authorization to process identifiable hospital data.
