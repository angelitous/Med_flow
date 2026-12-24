# MEDFLOW Prototype 0.1 — Dependency and Integration Graph

**Snapshot:** candidate PR #99, HEAD \`e19a073fb1c1895ef644f996b1bea692df1cdf8d\`  
**Policy:** controlled integration; no direct merge to \`main\`.

## 1. Runtime and domain dependencies

\`\`\`mermaid
flowchart TB
  subgraph Institutional["Institutional runtime — protected Core"]
    Browser[Institutional browser]
    OIDC[OIDC token verification]
    Auth[Authorization context\nTenant / Facility / Purpose / Permission]
    API[Core v1 HTTP API]
    PG[(PostgreSQL)]
    RLS[Forced RLS + domain constraints]
    Audit[Audit events + idempotency]
    Outbox[Transactional outbox / integration events]

    Browser --> OIDC --> API
    API --> Auth
    Auth --> RLS --> PG
    API --> Audit --> PG
    API --> Outbox --> PG

    PG --> Patient[Patient administration]
    PG --> Workflow[Workflow / tasks / handoffs]
    PG --> Workforce[Workforce registry]
    PG --> PISET[PISET aggregate imports / alerts]
    PG --> Operations[Supply / maintenance]
    PG --> Profiles[Institution profile / commissioning]
    PG --> Capture[Governed capture and provenance]
  end

  subgraph Synthetic["Synthetic demo runtime — no clinical Core writes"]
    DemoUI[Command-center UI]
    DemoAPI[/api/* demo routes]
    DemoState[(Volatile command-center seed)]
    NetworkUI[Three-hospital / 2.5D UI]
    NetworkAPI[/api/synthetic-hospital/network/*]
    NetworkState[(Separate volatile network state)]
    Simulation[Deterministic simulation and transfers]

    DemoUI --> DemoAPI --> DemoState
    NetworkUI --> NetworkAPI --> NetworkState
    NetworkAPI --> Simulation --> NetworkState
    DemoAPI -. coordinated reset only .-> NetworkAPI
  end

  CoreUI[Core PISET / institutional pages] --> API
  DemoUI -. no shared patient or bed source .-> NetworkUI
\`\`\`

## 2. Actual boundary contract

| Concern | Institutional Core | Synthetic demo/network |
|---|---|---|
| Identity | OIDC verified access token | Demo role selector is presentation-only |
| Persistence | PostgreSQL when configured | Volatile in-memory state |
| Authorization | Server-resolved permission and tenant/facility/purpose context | Demo-role header is not IAM |
| Clinical data | Institutional Core domain tables | Synthetic-only patient/bed objects |
| Audit | Transactional audit event repositories | Demo activity/history only |
| Idempotency | Persisted scoped keys in implemented command paths | In-memory transfer command keys for network simulation |
| Synthetic-to-Core write | Not allowed by runtime boundary | No Core write-back |
| Restart recovery | PostgreSQL persistence for implemented Core modules | Demo state resets on process restart |

The prototype must not make a synthetic dataset share production patient tables, and it must not bypass institutional authorization to make a UI appear integrated.

## 3. Repository module graph

\`\`\`mermaid
flowchart LR
  Events[Integration events]
  Identity[OIDC / identity / authorization]
  Patient[Patient administration]
  Clinical[Clinical intelligence / evidence]
  Workflow[Workflow engine]
  Workforce[Workforce]
  PISET[PISET]
  Partner[Partner adapters]
  Registry[Health-system registry]
  Hospital[Synthetic hospital network]
  Lab[Synthetic intervention lab]
  Capture[Capture / evidence custody]
  Operations[Operations / supply / maintenance]

  Identity --> Patient
  Identity --> Workflow
  Identity --> Workforce
  Patient --> Clinical
  Patient --> Workflow
  Workflow --> Events
  Patient --> Events
  Workforce --> PISET
  Events --> Partner
  Events --> PISET
  Registry --> Hospital
  Hospital --> Lab
  PISET --> Events
  Capture --> Clinical
  Operations --> Workflow
\`\`\`

This graph is a domain-level dependency summary, not permission to merge every branch in this order. The authoritative machine-readable module catalog and merge plan are under \`contracts/integration/v1/\`.

## 4. Branch / PR ancestry and staging

\`\`\`mermaid
flowchart TD
  Main[main @ 890a4ae]
  PR23[PR #23 synthetic-hospital foundation]
  PR24[PR #24 on-prem lifecycle/security]
  PR27[PR #27 clinical intelligence/census]
  PR39[PR #39 PISET aggregates]
  PR72[PR #72 migration prefix guard]
  PR99[PR #99 integrated platform train\n@ e19a073]
  PR71[PR #71 local engineering loop]
  PR76[PR #76 adaptive clinical learning]
  PR95[PR #95 diagnostic evidence gate]
  PR77[PR #77 population signals]
  PR79[PR #79 alert provenance]
  PR78[PR #78 workforce census]
  PR100[PR #100 Querétaro population frame]

  Main --> PR23
  PR23 --> PR24 --> PR27 --> PR39
  Main --> PR72
  Main --> PR99
  Main --> PR71
  PR99 --> PR76 --> PR95
  PR99 --> PR77 --> PR79
  PR99 --> PR78
  Main --> PR100
\`\`\`

## 5. Controlled merge order

1. Treat PR #99 as the current integration baseline and keep it open.
2. Verify exact PR base/head SHAs for every staged branch; never infer dependencies from PR title.
3. Rebase #76, #77 and #78 independently onto the current #99 head, one at a time.
4. Rebase #79 only after #77 has been accepted; it carries source-version and denominator provenance into alert fingerprints.
5. Rebase #95 only after #76 has been accepted; it depends on the clinical-learning source adapter and signed dataset manifest.
6. Do not integrate #98 until source authorization, denominator provenance, small-cell suppression and aggregate privacy controls are revalidated.
7. Reconcile #100's population-frame data and methods against the current registry; do not duplicate the same dataset or overwrite source provenance.
8. PR #71 is an engineering-tooling branch. It must be reviewed independently and must not become a runtime dependency of MEDFLOW.
9. After each staged addition, run migration-registry validation, complete tests, PostgreSQL integration, module-readiness, security workflows and relevant simulations.

The integration readiness validator currently detects staged PR dependencies and explicitly reports that merge execution is blocked until branches are rebased, conflicts resolved and all gates pass.
