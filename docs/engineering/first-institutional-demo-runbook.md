# MEDFLOW — First Institutional Demo Runbook

**Release target:** First integrated institutional demonstration  
**Deployment:** Local/on-premises Node.js process  
**Data class:** Synthetic only  
**Clinical use:** Not permitted

## 1. Start the demo

Requirements: Node.js 22 or later (the package declares `engines.node >=22`), Docker Engine and Docker Compose v2.

```powershell
Copy-Item deployment/demo.env.example deployment/demo.env
# Edit deployment/demo.env with two different random passwords (64 lowercase hex characters recommended).
docker compose --env-file deployment/demo.env --file deployment/compose.demo.yaml up --build
```

Open:

- Hospital operations workspace: http://localhost:4173/
- Campus and simulation workspace: http://localhost:4173/synthetic-hospital.html
- Durable synthetic hospital operations: http://localhost:4173/synthetic-operations.html

The workspaces are served by one local MEDFLOW process. The command center and campus remain separate in-memory contexts. The new operations workspace uses a dedicated PostgreSQL 17 database/schema, initialized by the Compose migration job with a restricted runtime login. The manifest is available at `GET /api/demo/manifest`.

## 2. Recommended presentation sequence

1. **Institutional command center.** Show the role-oriented workspace, the operational activity feed, task queue and synthetic KPIs. Explain that the role switcher is a presentation control, not institutional authentication.
2. **Patient flow and supervised admission.** Open *Flujo de pacientes*. Select `DEMO-003`. Show the six prefilled fields and their synthetic source. Confirm identity, admission type, origin and destination manually. Choose the compatible `U-203` bed and register the admission.
3. **Operational consequences.** Verify that `DEMO-003` changes to admitted, `U-203` changes to occupied and the corresponding administrative task is completed. The census and task state are updated within the command-center demo context.
4. **Integrated navigation.** Use the *Hospital sintético* link or the integration panel to open the campus workspace.
5. **Campus and capacity simulation.** Inspect buildings, floors, departments and the regional network. Run a scenario using the displayed seed and replication count, then compare the five scenarios. Explain that outputs are hypothetical sensitivity experiments, not measured hospital performance.
6. **Return and reset.** Return to the command center. Use *Reiniciar demo completa* from either workspace to reset the command-center sample and the simulation history together. The initial patient and bed state is restored.

## 3. Durable synthetic hospital operations

Open `/synthetic-operations.html` and execute one journey in each hospital. The page supports synthetic patient registration, triage, service and bed allocation, synthetic observations, an evolution note, optional specialist consultation, a simulated deferred review checkpoint, transfer to a second hospital and discharge. The census is calculated from persisted assignments, and each encounter exposes its ordered event history.

To verify persistence, create an encounter and restart only the app container:

```powershell
docker compose --env-file deployment/demo.env --file deployment/compose.demo.yaml restart medflow-demo
```

Reopen the operations page and verify the encounter and census remain. The original command-center and campus contexts still reset when their Node process restarts; the PostgreSQL-backed operations context survives while its named volume is preserved.

The review record is hard-constrained to `SIMULATED_DEMO_ROLE_REVIEW` and `clinical_attestation=false`. The role selector is not IAM, and this flow is not a real professional review, diagnosis, treatment or clinical record.

## 4. Integration contract

The manifest explicitly reports:

- Both workspaces use the same local Node.js process.
- Hospital operations and campus simulation retain separate synthetic datasets.
- There is no shared patient registry or synchronization of patient, bed or task records between the workspaces.
- The coordinated reset resets both in-memory contexts.
- Neither workspace writes to the authenticated PostgreSQL clinical Core or to external HIS/EHR/LIS/RIS/PACS systems.

The command-center seed contains a small visible bed sample; its institutional bed KPI is a separate synthetic aggregate. The campus environment is a separate conceptual hospital model. Do not compare those counts as if they were one inventory.

## 5. Reset endpoint

`POST /api/demo/reset` accepts an empty JSON object and restores the original command-center and campus in-memory workspaces. It does not delete the durable synthetic-operations database. To erase that local synthetic database and its encounters, run `docker compose --env-file deployment/demo.env --file deployment/compose.demo.yaml down --volumes`. This destroys the named PostgreSQL volume and is not a production reset control.

## 6. Evidence and limitations to disclose

- All records, identities, activity, staffing, beds, workloads and outputs are synthetic.
- The original command-center and campus state is volatile and resets when the Node.js server stops. The new synthetic-operations workspace persists to a dedicated PostgreSQL volume when started with the supplied Compose stack.
- The demo does not process PHI, authenticate institutional users, sign clinical records, make diagnoses, execute patient-care recommendations or write to external systems.
- The role selector is not IAM.
- The command-center and campus contexts remain independent from the durable synthetic-operations schema. No synthetic record is written to the institutional clinical Core.
- The spatial model is conceptual 2.5D, not surveyed architecture, BIM/IFC or a live digital twin.
- Simulation outputs are not calibrated to a Mexican hospital and must not be represented as forecasts, validated KPIs or evidence of operational capacity.
- A passing software test suite is engineering evidence only; it is not institutional, legal, security or clinical approval.

## 7. Release acceptance

The first demo is ready for a supervised presentation when:

- `npm test` passes on the exact presentation commit.
- The command center and campus pages load from the same local server.
- The admission flow can be completed and its state changes are visible.
- The five-scenario comparison can be executed.
- The integration manifest truthfully reports the separate data scopes.
- The coordinated reset restores both workspaces.
- The presenter can explain the limitations above without implying production readiness.
