# MEDFLOW — First Institutional Demo Runbook

**Release target:** First integrated institutional demonstration  
**Deployment:** Local/on-premises Docker Compose stack  
**Data class:** Synthetic operational demo; public-data-seeded synthetic planning model  
**Clinical use:** Not permitted

## 1. Start the demo

Requirements: Node.js 22 or later (the package declares `engines.node >=22`), Docker Engine and Docker Compose v2.

```powershell
Copy-Item deployment/demo.env.example deployment/demo.env
# Replace the two PostgreSQL password placeholders with local random values.
$bytes = [byte[]]::new(32)
[System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
$audioKey = [Convert]::ToHexString($bytes).ToLowerInvariant()
(Get-Content deployment/demo.env) -replace '^MEDFLOW_DEMO_AUDIO_KEY_HEX=.*
```

Open:

- Hospital operations workspace: http://localhost:4173/
- Querétaro strategic planning laboratory: http://localhost:4173/strategic-planning.html
- Campus and simulation workspace: http://localhost:4173/synthetic-hospital.html
- Durable synthetic hospital operations: http://localhost:4173/synthetic-operations.html
- HPSIE Voice Lab (synthetic local audio): http://localhost:4173/synthetic-voice.html

The build embeds MEDFLOW_GIT_COMMIT into the container so every strategic planning result records the exact source revision. Set it from `git rev-parse HEAD` before building; if omitted, the output explicitly reports `not-provided`.

The command center, campus operational projection and synthetic operations workspace are served by one local MEDFLOW process and share the same dedicated PostgreSQL 17 synthetic_demo source for patients, encounters, bed assignments, tasks and append-only events. The campus retains static conceptual geometry and separate what-if scenario outputs; those scenarios cannot mutate operational records. Compose initializes the schema with a restricted runtime login. The manifest is available at GET /api/demo/manifest; the cross-workspace read projection is GET /api/synthetic-operations/campus-projection.

## 2. Recommended presentation sequence

1. **Institutional command center.** Show the role-oriented workspace, the operational activity feed, task queue and synthetic KPIs. Explain that the role switcher is a presentation control, not institutional authentication.
2. **Patient flow and durable admission.** Open *Flujo de pacientes* to inspect the canonical PostgreSQL census. Then open *Operación sintética durable* and create a new fictional encounter in a selected hospital/service. Show triage, synthetic observations, bed assignment, event history and the linked task. Do not use the removed DEMO-003 in-memory seed.
3. **Operational consequences.** Verify that the created encounter, bed assignment, tasks and events are visible with the same identifier in the command center and campus projection; discharge releases the bed in the shared PostgreSQL source.
4. **Strategic planning laboratory.** Open /strategic-planning.html. Compare the baseline, supplier-disruption and combined-stress scenarios with the fixed seed. Inspect annual supply, capacity, workforce, equipment and digital indicators. Export the CSV and JSON reproduction manifest. Explain that the model uses 18 municipal planning nodes, a 2025 reference for residents in occupied private dwellings, and synthetic resource profiles; these are not actual hospital capacity inventories or calibrated forecasts.
5. **Campus and capacity simulation.** Open *Hospital sintético*. Inspect conceptual buildings/floors/departments, then check its live operational cards, floor inventory, event feed and task list. Confirm that the same PostgreSQL encounters and bed assignments visible in *Flujo de pacientes* appear here. Run a campus scenario; its output is a what-if result and does not change the canonical census.
6. **Return and reset.** The campus reset restores only its analytic scenario history and conceptual simulation defaults. It preserves PostgreSQL encounters, bed assignments, tasks, voice-demo custody records and events. To reset the entire disposable synthetic dataset, stop the stack and recreate the named volume only as a deliberate test fixture operation.


## Querétaro strategic planning laboratory

The page /strategic-planning.html calls the bounded local /api/strategic-planning adapter, which invokes the existing simulation/strategic engine. It does not contain a second implementation of the model.

The campus page calls /api/synthetic-operations/campus-projection for all live patients, beds, tasks and events. The command center uses the same underlying /api/synthetic-operations read models. The synthetic_demo schema is the single operational source of truth for the entire demo; old in-memory /api/patients, /api/beds, /api/tasks, /api/admissions and campus state/command endpoints are no longer an alternative write path. Legacy admission/intake routes return HTTP 410; legacy campus live-state routes also return HTTP 410 with the canonical projection endpoint.

- The manifest declares the model version, source-data classification, 18 municipal planning nodes, scenario catalogue and capacity-profile assumptions.
- Each run pins the seed, scenario IDs, horizon, replication count, configuration SHA-256 and source commit.
- The UI rejects a workload above the interactive limit; the server independently validates all allowed fields, scenario IDs, horizon and replication bounds.
- Results are read-only analysis. The endpoint does not persist a planning decision, modify inventory, authorize procurement, schedule maintenance, alter staffing or write to the clinical Core.
- The 2025 municipal reference is residents in occupied private dwellings. Municipal capacity is derived from synthetic per-1,000-resident ratios; it is not a current census of hospitals or hospital resources.
- Public-source demographic references and synthetic hospital/resource assumptions must remain separately labelled. The model classification is public-data-seeded synthetic and its calibration status remains not calibrated.

## HPSIE Voice Lab — synthetic local capture and custody

The /synthetic-voice.html laboratory is an isolated synthetic-demo capability. It does not modify clinical Capture ADR-060, does not use the clinical Capture object store, and does not activate the future clinical migration 0056.

- Generate a fresh 32-byte key for every demo installation as shown above. Do not commit or reuse it. The application fails closed when MEDFLOW_DEMO_AUDIO_KEY_HEX is missing or malformed.
- The application stores encrypted objects in the named synthetic-demo-media volume mounted at /var/lib/medflow-demo-media; file data uses AES-256-GCM and the manifest records a SHA-256 digest, key ID, size, codec and duration.
- The browser requires an explicit push-to-talk action and both acknowledgements: the demo notice and fictional-only narration. The browser requests microphone permission only after this action.
- Accepted audio is WAV PCM 16-bit, 16 kHz, mono, 0.1–45 seconds and at most 1.5 MB. Unsupported formats are rejected before custody.
- The encrypted original can be played back only through the local authenticated-decryption route. No public object URL is created.
- There is no ASR inference in this workflow. A text candidate is entered manually and stored as manual_candidate; it has a SHA-256 and revision number. The review endpoint creates only SIMULATED_DEMO_REVIEW with clinical_attestation=false.
- This first demo uses synthetic encounters only. Never narrate names, addresses, identifiers, real phone numbers, medical record numbers or clinical information.
- The media volume persists independently from the database volume. For a full destructive fixture reset, destroy both synthetic-demo-postgres and synthetic-demo-media; never confuse that with the campus scenario reset.

## 3. Durable synthetic hospital operations

Open `/synthetic-operations.html` and execute one journey in each hospital. The page supports synthetic patient registration, triage, service and bed allocation, synthetic observations, an evolution note, optional specialist consultation, a simulated deferred review checkpoint, transfer to a second hospital and discharge. The census is calculated from persisted assignments, and each encounter exposes its ordered event history.

To verify persistence, create an encounter and restart only the app container:

```powershell
docker compose --env-file deployment/demo.env --file deployment/compose.demo.yaml restart medflow-demo
```

Reopen the operations page and verify the encounter and census remain. The original command-center and campus contexts still reset when their Node process restarts; the PostgreSQL-backed operations context survives while its named volume is preserved.

The review record is hard-constrained to SIMULATED_DEMO_ROLE_REVIEW and clinical_attestation=false. The role selector is not IAM, and this flow is not a real professional review, diagnosis, treatment or clinical record. The command center and campus read the same encounter/task/event identifiers from PostgreSQL; they do not keep separate operational copies.

## 4. Integration contract

The manifest explicitly reports:

- Both workspaces use the same local MEDFLOW process and the same synthetic_demo PostgreSQL source for operational entities.
- Patient references, encounters, service/hospital assignments, bed assignments, tasks and append-only events are shared. The same encounter identifier must appear in command center, campus projection and Synthetic Operations.
- The campus has a static conceptual geometry model. Its buildings/floors are not a surveyed BIM inventory; live bed counts are mapped from canonical PostgreSQL services only where a declared service crosswalk exists.
- Campus what-if simulations have their own scenario/run outputs and never create or mutate patients, encounters, bed assignments, staffing records or tasks.
- The campus reset clears only analytic scenario history and restores the conceptual simulation. It does not delete PostgreSQL operations.
- The only supported admission/transfer/discharge mutations are the persisted /api/synthetic-operations/journeys commands. Legacy in-memory admission and campus commands return HTTP 410.
- Neither workspace writes to the authenticated PostgreSQL clinical Core or to external HIS/EHR/LIS/RIS/PACS systems.

The synthetic operations catalog contains the canonical three-hospital/501-bed demo reference network. Campus floor capacity labels remain conceptual; do not add the geometry capacities to the 501-bed PostgreSQL inventory.

## 5. Reset endpoint

`POST /api/demo/reset` accepts an empty JSON object and resets only the campus conceptual simulation and its what-if scenario history. It preserves all encounters, patients, bed assignments, tasks, workforce events and synthetic voice-custody data in PostgreSQL. A full data reset requires deliberately destroying the disposable named PostgreSQL volume with `docker compose --env-file deployment/demo.env --file deployment/compose.demo.yaml down --volumes`; this is a destructive fixture reset, not an operational reset control.

## 6. Evidence and limitations to disclose

- All records, identities, activity, staffing, beds, workloads and outputs are synthetic.
- The canonical operational state for dashboard, campus and Synthetic Operations persists in the dedicated PostgreSQL volume; the campus geometry and what-if scenario history remain ephemeral.
- The demo does not process PHI, authenticate institutional users, sign clinical records, make diagnoses, execute patient-care recommendations or write to external systems.
- The role selector is not IAM.
- The dashboard, campus projection and Synthetic Operations share synthetic_demo; no synthetic record is written to the institutional clinical Core.
- The spatial model is conceptual 2.5D, not surveyed architecture, BIM/IFC or a live digital twin.
- Simulation outputs are not calibrated to a Mexican hospital and must not be represented as forecasts, validated KPIs or evidence of operational capacity.
- A passing software test suite is engineering evidence only; it is not institutional, legal, security or clinical approval.

## 7. Release acceptance

The first demo is ready for a supervised presentation when:

- `npm test` passes on the exact presentation commit.
- The command center and campus pages load from the same local server.
- A durable encounter created in Synthetic Operations appears with the same identifier in /api/patients and /api/synthetic-operations/campus-projection.
- Its bed assignment, task and append-only events are identical across the dashboard and campus projections.
- Campus operational mutations through legacy endpoints return HTTP 410; admission/transfer/discharge use only persisted commands.
- The five-scenario strategic planning comparison and campus what-if scenarios execute without mutating operational records.
- The campus reset clears analytic runs but preserves the persisted encounter and events.
- The presenter can explain the limitations above without implying production readiness.
, "MEDFLOW_DEMO_AUDIO_KEY_HEX=$audioKey" | Set-Content -Encoding ascii deployment/demo.env
Remove-Variable audioKey, bytes
$env:MEDFLOW_GIT_COMMIT = (git rev-parse HEAD).Trim()
docker compose --env-file deployment/demo.env --file deployment/compose.demo.yaml up --build
```

Open:

- Hospital operations workspace: http://localhost:4173/
- Querétaro strategic planning laboratory: http://localhost:4173/strategic-planning.html
- Campus and simulation workspace: http://localhost:4173/synthetic-hospital.html
- Durable synthetic hospital operations: http://localhost:4173/synthetic-operations.html

The build embeds MEDFLOW_GIT_COMMIT into the container so every strategic planning result records the exact source revision. Set it from `git rev-parse HEAD` before building; if omitted, the output explicitly reports `not-provided`.

The command center, campus operational projection and synthetic operations workspace are served by one local MEDFLOW process and share the same dedicated PostgreSQL 17 synthetic_demo source for patients, encounters, bed assignments, tasks and append-only events. The campus retains static conceptual geometry and separate what-if scenario outputs; those scenarios cannot mutate operational records. Compose initializes the schema with a restricted runtime login. The manifest is available at GET /api/demo/manifest; the cross-workspace read projection is GET /api/synthetic-operations/campus-projection.

## 2. Recommended presentation sequence

1. **Institutional command center.** Show the role-oriented workspace, the operational activity feed, task queue and synthetic KPIs. Explain that the role switcher is a presentation control, not institutional authentication.
2. **Patient flow and durable admission.** Open *Flujo de pacientes* to inspect the canonical PostgreSQL census. Then open *Operación sintética durable* and create a new fictional encounter in a selected hospital/service. Show triage, synthetic observations, bed assignment, event history and the linked task. Do not use the removed DEMO-003 in-memory seed.
3. **Operational consequences.** Verify that `DEMO-003` changes to admitted, `U-203` changes to occupied and the corresponding administrative task is completed. The census and task state are updated within the command-center demo context.
4. **Strategic planning laboratory.** Open /strategic-planning.html. Compare the baseline, supplier-disruption and combined-stress scenarios with the fixed seed. Inspect annual supply, capacity, workforce, equipment and digital indicators. Export the CSV and JSON reproduction manifest. Explain that the model uses 18 municipal planning nodes, a 2025 reference for residents in occupied private dwellings, and synthetic resource profiles; these are not actual hospital capacity inventories or calibrated forecasts.
5. **Campus and capacity simulation.** Open *Hospital sintético*. Inspect conceptual buildings/floors/departments, then check its live operational cards, floor inventory, event feed and task list. Confirm that the same PostgreSQL encounters and bed assignments visible in *Flujo de pacientes* appear here. Run a campus scenario; its output is a what-if result and does not change the canonical census.
6. **Return and reset.** The campus reset restores only its analytic scenario history and conceptual simulation defaults. It preserves PostgreSQL encounters, bed assignments, tasks, voice-demo custody records and events. To reset the entire disposable synthetic dataset, stop the stack and recreate the named volume only as a deliberate test fixture operation.


## Querétaro strategic planning laboratory

The page /strategic-planning.html calls the bounded local /api/strategic-planning adapter, which invokes the existing simulation/strategic engine. It does not contain a second implementation of the model.

The campus page calls /api/synthetic-operations/campus-projection for all live patients, beds, tasks and events. The command center uses the same underlying /api/synthetic-operations read models. The synthetic_demo schema is the single operational source of truth for the entire demo; old in-memory /api/patients, /api/beds, /api/tasks, /api/admissions and campus state/command endpoints are no longer an alternative write path. Legacy admission/intake routes return HTTP 410; legacy campus live-state routes also return HTTP 410 with the canonical projection endpoint.

- The manifest declares the model version, source-data classification, 18 municipal planning nodes, scenario catalogue and capacity-profile assumptions.
- Each run pins the seed, scenario IDs, horizon, replication count, configuration SHA-256 and source commit.
- The UI rejects a workload above the interactive limit; the server independently validates all allowed fields, scenario IDs, horizon and replication bounds.
- Results are read-only analysis. The endpoint does not persist a planning decision, modify inventory, authorize procurement, schedule maintenance, alter staffing or write to the clinical Core.
- The 2025 municipal reference is residents in occupied private dwellings. Municipal capacity is derived from synthetic per-1,000-resident ratios; it is not a current census of hospitals or hospital resources.
- Public-source demographic references and synthetic hospital/resource assumptions must remain separately labelled. The model classification is public-data-seeded synthetic and its calibration status remains not calibrated.

## 3. Durable synthetic hospital operations

Open `/synthetic-operations.html` and execute one journey in each hospital. The page supports synthetic patient registration, triage, service and bed allocation, synthetic observations, an evolution note, optional specialist consultation, a simulated deferred review checkpoint, transfer to a second hospital and discharge. The census is calculated from persisted assignments, and each encounter exposes its ordered event history.

To verify persistence, create an encounter and restart only the app container:

```powershell
docker compose --env-file deployment/demo.env --file deployment/compose.demo.yaml restart medflow-demo
```

Reopen the operations page and verify the encounter and census remain. The original command-center and campus contexts still reset when their Node process restarts; the PostgreSQL-backed operations context survives while its named volume is preserved.

The review record is hard-constrained to SIMULATED_DEMO_ROLE_REVIEW and clinical_attestation=false. The role selector is not IAM, and this flow is not a real professional review, diagnosis, treatment or clinical record. The command center and campus read the same encounter/task/event identifiers from PostgreSQL; they do not keep separate operational copies.

## 4. Integration contract

The manifest explicitly reports:

- Both workspaces use the same local MEDFLOW process and the same synthetic_demo PostgreSQL source for operational entities.
- Patient references, encounters, service/hospital assignments, bed assignments, tasks and append-only events are shared. The same encounter identifier must appear in command center, campus projection and Synthetic Operations.
- The campus has a static conceptual geometry model. Its buildings/floors are not a surveyed BIM inventory; live bed counts are mapped from canonical PostgreSQL services only where a declared service crosswalk exists.
- Campus what-if simulations have their own scenario/run outputs and never create or mutate patients, encounters, bed assignments, staffing records or tasks.
- The campus reset clears only analytic scenario history and restores the conceptual simulation. It does not delete PostgreSQL operations.
- The only supported admission/transfer/discharge mutations are the persisted /api/synthetic-operations/journeys commands. Legacy in-memory admission and campus commands return HTTP 410.
- Neither workspace writes to the authenticated PostgreSQL clinical Core or to external HIS/EHR/LIS/RIS/PACS systems.

The synthetic operations catalog contains the canonical three-hospital/501-bed demo reference network. Campus floor capacity labels remain conceptual; do not add the geometry capacities to the 501-bed PostgreSQL inventory.

## 5. Reset endpoint

`POST /api/demo/reset` accepts an empty JSON object and resets only the campus conceptual simulation and its what-if scenario history. It preserves all encounters, patients, bed assignments, tasks, workforce events and synthetic voice-custody data in PostgreSQL. A full data reset requires deliberately destroying the disposable named PostgreSQL volume with `docker compose --env-file deployment/demo.env --file deployment/compose.demo.yaml down --volumes`; this is a destructive fixture reset, not an operational reset control.

## 6. Evidence and limitations to disclose

- All records, identities, activity, staffing, beds, workloads and outputs are synthetic.
- The canonical operational state for dashboard, campus and Synthetic Operations persists in the dedicated PostgreSQL volume; the campus geometry and what-if scenario history remain ephemeral.
- The demo does not process PHI, authenticate institutional users, sign clinical records, make diagnoses, execute patient-care recommendations or write to external systems.
- The role selector is not IAM.
- The dashboard, campus projection and Synthetic Operations share synthetic_demo; no synthetic record is written to the institutional clinical Core.
- The spatial model is conceptual 2.5D, not surveyed architecture, BIM/IFC or a live digital twin.
- Simulation outputs are not calibrated to a Mexican hospital and must not be represented as forecasts, validated KPIs or evidence of operational capacity.
- A passing software test suite is engineering evidence only; it is not institutional, legal, security or clinical approval.

## 7. Release acceptance

The first demo is ready for a supervised presentation when:

- `npm test` passes on the exact presentation commit.
- The command center and campus pages load from the same local server.
- A durable encounter created in Synthetic Operations appears with the same identifier in /api/patients and /api/synthetic-operations/campus-projection.
- Its bed assignment, task and append-only events are identical across the dashboard and campus projections.
- Campus operational mutations through legacy endpoints return HTTP 410; admission/transfer/discharge use only persisted commands.
- The five-scenario strategic planning comparison and campus what-if scenarios execute without mutating operational records.
- The campus reset clears analytic runs but preserves the persisted encounter and events.
- The presenter can explain the limitations above without implying production readiness.
