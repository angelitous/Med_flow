# MEDFLOW — Hospital Network Operator Control Plane

**Status:** target architecture; not a claim that multi-hospital federation is already implemented.  
**Deployment:** institution-controlled on-premises nodes with optional, tightly scoped network coordination.  
**Product role:** operate multiple hospitals without creating an unauthorized central clinical record.

## 1. Operating thesis

MEDFLOW should operate a repeatable digital infrastructure service for hospital networks. Each hospital retains its authoritative records and local operation. The network layer coordinates approved configuration, release management, service health, common process definitions and permitted aggregate intelligence.

The network control plane is not a central HIS/EHR and must not become a shadow patient database.

## 2. Two-plane topology

### Hospital execution plane

Each institution-controlled deployment contains:

- local identity and authorization integration;
- local MEDFLOW Core and domain-owned write models;
- local workflow/task runtime;
- local AI Gateway and approved model runtime;
- adapters to HIS/ADT, EHR, LIS, RIS/PACS, pharmacy, ERP, HR, CMMS and BMS as approved;
- local evidence and audit custody;
- bounded workers and durable queues;
- local backup, restore and offline procedures;
- optional Robot Gateway connected to an approved local fleet manager.

The hospital execution plane must continue approved local workflows when external network coordination is unavailable. It must expose degraded state and must not fabricate upstream acknowledgements.

### MEDFLOW network control plane

The network plane may provide:

- institution/facility registry;
- approved release and configuration catalogue;
- signed policy and pathway distribution;
- deployment inventory and compatibility;
- node health, capacity, queue-age and integration-health telemetry;
- approved cross-site workflow coordination using opaque case references;
- software supply-chain and vulnerability notices;
- license/contract entitlement and service metering;
- aggregated, disclosure-controlled performance measures;
- model/evaluation registry and controlled artifact distribution.

It must not receive patient-identifiable data, clinical note content, images, media or unrestricted event streams by default.

## 3. Data-flow rules

| Data class | Default location | Network-plane handling |
|---|---|---|
| Direct identifiers and clinical record content | Hospital source system / approved local Core | Prohibited by default |
| Clinical media, DICOM, voice and documents | Institution-controlled object custody | No raw media transfer by default |
| Patient/encounter references | Local tenant/facility scope | Opaque reference only for approved cross-site process |
| Workflow events | Local execution plane | Minimal metadata only; no PHI in headers or telemetry |
| Security/service telemetry | Local logs | Allowlisted, minimized and retention-limited |
| Aggregate operational/economic indicators | Local PISET read model | Release only after approved aggregation, small-cell suppression and disclosure review |
| Model artifacts and evaluation packages | Institution-approved registry | Signed and versioned; no customer data embedded without explicit approval |
| Robot mission records | Local Robot Gateway / facility | Operational metadata only; no patient identity or clinical content |

Any exception requires lawful basis, written institutional instructions, a data-flow assessment and a security design. Pseudonymization does not by itself make data anonymous.

## 4. Trust model

Treat every hospital node as a separate security boundary, even if all belong to one health authority or private group.

Requirements:

1. Unique node identity and credentials per institution.
2. Mutual authentication and key/certificate rotation.
3. Signed, versioned configuration and software artifacts.
4. Local verification of signature, compatibility and policy hash before activation.
5. Tenant/facility authorization for every control-plane command.
6. No global administrator account with unrestricted clinical-record access.
7. No routine remote shell or arbitrary database access for support.
8. Local approval for clinical, financial, retention, identity and workflow policy changes.
9. Remote support sessions are time-bounded, approved, recorded and scoped.
10. A hospital can revoke network connectivity without losing locally authoritative data or workflows.

## 5. Release and policy lifecycle

Recommended rollout:

draft → validated in synthetic environment → institution staging → institution approval → signed release → canary facility → monitored expansion → rollback or withdrawal.

Every release retains source commit, build identifier, dependency manifest/SBOM, artifact digest/signature, schema/migration compatibility, test evidence, threat-model changes, backup and rollback/forward-repair plan, institution approval, node acknowledgements and residual risks.

A policy or pathway change is a controlled institutional configuration change, not an ordinary prompt update.

## 6. Network operations and continuity

The operator service catalog covers node commissioning/decommissioning, version and patch management, backup/recovery evidence, integration reconciliation, capacity guardrails, incident response, remote support, evidence export, disaster recovery exercises and operational review.

Availability promises must reflect staffed coverage, spare capacity, recovery tests and contractual exclusions. Do not promise 24/7 support without the organization and controls to provide it.

## 7. Cross-facility workflow boundaries

Cross-site processes coordinate independently authoritative nodes. They require documented purpose and participating institutions; one accountable owner; opaque references and minimum-necessary payloads; required consent/legal basis; explicit receiver acknowledgement; timeouts/escalation; versioned messages and correlation IDs; local authorization by the receiving institution; and reconciliation for duplicate, delayed or conflicting messages.

A network coordinator may request an action. The receiving institution decides whether local policy and authority permit it.

## 8. Operator economics

The network contract distinguishes:

- base network platform/control-plane fee;
- per-facility execution-node operation;
- implementation and integrations;
- optional managed operations/support coverage;
- optional AI runtime/model services;
- optional robotics/fleet orchestration;
- third-party infrastructure and hardware pass-through charges.

Pricing must be transparent and predictable. Avoid pricing that penalizes clinicians for use or incentivizes suppression of necessary care.

## 9. Commissioning exit criteria

A node is commissioned only after identity/role/facility/purpose scopes pass negative tests; source-of-truth and interface registers are approved; local/offline workflows are exercised; queues, idempotency and reconciliation are verified; backup restore/export are demonstrated; network-plane data minimization is checked; release signatures and update procedures are verified; and incident, support, downtime and exit plans are accepted.

## 10. Alignment with existing MEDFLOW architecture

This design extends docs/architecture/definitive-onprem-architecture.md, docs/architecture/institutional-bootstrap-adaptation-plane.md, docs/architecture/core-data-ownership.md, docs/architecture/core-security-model.md, PISET architecture and ADR-016 through ADR-024. Implementation requires multi-node simulation, partition tests, certificate lifecycle tests and institution-specific governance review.
