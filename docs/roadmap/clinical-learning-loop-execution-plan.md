# MEDFLOW — Clinical Learning Loop Execution Plan

- Baseline date: 2026-12-21
- Status: CL-00 contract baseline complete; CL-01 persistence implementation and PostgreSQL verification in progress
- Deployment target: institution-controlled, on-premises

## Objective and scope

Implement the physician-controlled loop from prediction through clinician feedback, signed discharge reconciliation, diagnostic adjudication, purpose-specific eligibility and controlled model evaluation.

The clinical record and AI learning dataset are separate products. The first supports care and remains under clinical-record governance. The second is a minimized, versioned analytical asset built only from eligible, authorized records.

The first release excludes autonomous diagnosis/prescribing, online production learning, automatic threshold changes, automatic research enrollment, central pooling of identifiable records, automatic signature and retroactive rewriting.

## Work packages

| ID | Package | Main outputs | Exit gate |
|---|---|---|---|
| CL-00 | Contracts/governance | ADR-026, architecture spec, five schemas, synthetic tests | Strict contracts pass; no client actor/PHI fields |
| CL-01 | Persistence | Forward-only migrations for prediction, feedback, outcome, adjudication and eligibility | Migration replay, RLS and cross-scope tests pass |
| CL-02 | Authorization/events | Permission vocabulary, idempotency, audit and outbox | Role/purpose/facility/patient scope enforced |
| CL-03 | Physician workflow | Per-hypothesis feedback API/UI | Prediction immutable; replay/concurrency tests pass |
| CL-04 | Outcome reconciliation | Signed document link, certainty, pending results, amendments | Undetermined outcome; no signed-note overwrite |
| CL-05 | Adjudication | Reviewer assignment, reference standard and disagreement | Coding-only labels cannot become reference-confirmed |
| CL-06 | Eligibility/dataset | Purpose-specific eligibility, minimization and patient-level splits | Privacy, authorization, provenance and leakage gates pass |
| CL-07 | Model operations | Candidate registry, evaluation, shadow and rollback | Independent evaluation and governance approval |
| CL-08 | Prospective evaluation | Silent evaluation, human factors and clinical safety | Institution-approved intended use and applicable regulatory gates |

## Implementation details

### CL-00 — Contract baseline

Add the ADR, architecture, five JSON Schemas and synthetic contract tests. No clinical route, database table or training worker is enabled by this slice. Passing schemas is not clinical validation.

### CL-01 — Append-only persistence

Implementation slice now present on `feat/clinical-learning-persistence-rls-20261222`:

- `db/migrations/0028_clinical_learning_persistence.sql` creates assessment snapshots, model hypotheses, physician feedback events, versioned outcome reconciliations, versioned data-use authorization chains, diagnostic adjudications and purpose-specific eligibility decisions.
- Each patient-linked record is scoped by tenant, facility, patient, encounter and purpose through composite foreign keys and active patient-access-scope checks.
- All seven tables use ENABLE/FORCE ROW LEVEL SECURITY. The application role receives SELECT/INSERT only; historical UPDATE/DELETE privileges are withheld and mutation-rejection triggers are installed.
- Treatment records use the `treatment` purpose. Secondary adjudication/quality/research access uses distinct `quality` or `research` scopes and an exact, current, approved data-use authorization linked to the source outcome. Revocation is an append-only authorization version; stale authorization IDs cannot be reused.
- Outcome reconciliation can remain undetermined. Pending results require a follow-up plan. Amendments create a new linked outcome version and preserve the previous version.
- The repository implements transaction-bound commands for assessment creation, physician feedback, outcome reconciliation, authorization/revocation, diagnostic adjudication and eligibility evaluation. Commands use server-sealed authorization contexts, idempotency, optimistic version checks, audit entries and the durable outbox.
- Event aggregates and permission registries are extended for the new subsystem. Event envelopes continue to carry opaque resource references and hashes rather than clinical narratives or direct patient identifiers.
- Adjudication and eligibility commands must match the exact source-outcome version and current authorization. Predictive model uses require a patient-level partition policy and reference-confirmed/adjudicated-supported labels.

**Not enabled in this slice:** no HTTP routes, user interface, dataset snapshot builder, model-training worker or production model promotion. The repository methods are persistence primitives only.

**Current exit gate:** CI must successfully apply all migrations from an empty test database and pass the synthetic PostgreSQL integration test for idempotency, versioning, RLS, authorization revocation, secondary-use reads and append-only permissions. Any unrelated pre-existing suite failure must be reported separately and compared against the branch base.

### CL-02 — Permission/event synchronization

Synchronize role grants, command idempotency constraints, transaction revalidation, routes, outbox event/aggregate allow-lists, audit resource types, RLS and grants. Never add permissions only to a UI or JavaScript registry.

### CL-03 — Physician workflow

Provide hypothesis-level review with reason codes/evidence. Separate accepted-as-relevant from confirmed. Allow physician-originated hypotheses without attributing them to the model. All writes use optimistic concurrency/idempotency.

### CL-04 — Closeout/follow-up

Display baseline, assessments, results, team notes, treatment response, unresolved issues and pending results. Physician reconciles structured outcome against signed discharge note. Late results create follow-up tasks and linked outcome amendments; never backdate or overwrite the discharge note.

### CL-05 — Independent adjudication

Implement condition-specific reference standards, reviewer assignment, conflict-of-interest policy, second review and disagreement resolution. Preserve indeterminate cases.

### CL-06 — Dataset builder

Build snapshots only from eligible records with minimized fields and signed provenance manifest. Group encounters by privacy-protected patient key before splitting. Use temporal and independent-site validation where feasible. Keep raw identifiers/re-identification keys outside model-development workspaces.

### CL-07 — Model lifecycle

Store immutable model artifacts, code/runtime/dependency digests, feature definitions, intended use, dataset manifest, evaluation report, calibration profile and approvals. Maintain candidate/current versions separately. Shadow and controlled rollout are mandatory. Rollback is a versioned release event.

### CL-08 — Clinical evaluation

Run prospective silent evaluation first. Assess omissions, unsupported suggestions, calibration, subgroups, alert burden, overtesting, clinician review time, workflow and patient safety. Obtain institutional and regulatory clearance for the declared intended use before clinical activation.

## Required tests

Valid/invalid schemas; cross-tenant/facility/purpose and expired scopes; wrong role/revoked privilege/supervision; stale versions; idempotent replay and digest conflict; prediction immutability; signed note immutability/amendment; undetermined discharge/pending results; reference-standard adjudication/disagreement; quality eligibility without model-development eligibility; missing authorization/privacy; patient-level splits; post-index leakage; PHI scans; model-developer least privilege; release without approval; rollback; model outage does not block care/discharge.

Before production: confirm intended use and medical-device-software applicability/classification; approve data-use basis/privacy per secondary use; complete threat model, RLS, backup/restore and on-prem preflight; define professional responsibility/supervision; validate for target population/service; complete human-factors and prospective evaluation; approve release and monitoring.

CL-00 is complete: architecture documents, ADR-026, five schemas and synthetic contract tests are committed. CL-01 implementation is in progress and is not complete until migration replay and PostgreSQL integration tests pass. The learning loop remains incomplete until CL-01 through CL-08 pass.
