# MEDFLOW Core recovery and degraded-mode model

## Recovery objectives

RPO/RTO are institution-specific and cannot be inferred from simulation. Do not publish numeric recovery guarantees before requirements, target infrastructure and measured restore drills exist.

## Local operational modes

| Dependency state | Allowed behavior | Must stop/defer |
|---|---|---|
| Public Internet unavailable; hospital LAN and local Core healthy | Local workflows whose dependencies and authority are available; local capture only when durable local storage is available | Public endpoints, cloud identity/model services and external data not locally authoritative |
| Institutional IdP unavailable | Explicitly approved low-risk cached/offline operations within bounded authority, only when policy and token freshness permit | New privileged sessions, clinical approval/signing and actions requiring current authorization |
| PostgreSQL unavailable | Read-only cache only where freshness and access scope are proven | All durable writes, approval, task completion or event acknowledgement requiring commit |
| Object storage unavailable | Previously authorized metadata may remain visible if policy permits | New evidence capture/approval if original source bytes cannot be durably preserved |
| Partner HIS/LIS/RIS/PACS unavailable | Queue committed integration intents within strict count/age bounds | Claiming external success, overwriting stale partner source or silent dual-write |
| Local worker unavailable | Commit a durable outbox intent and mark delivery pending | Claiming downstream completion |
| Queue at capacity | Apply admission control, defer/reject by explicit priority policy, alert operations | Unbounded queue growth or silent loss of committed work |

## Recovery sequence

1. Establish dependency health and verify configuration/policy versions.
2. Restore PostgreSQL from the institution-approved backup/WAL strategy; validate timeline, integrity and key availability.
3. Restore object-store metadata and objects; verify checksums and retention state.
4. Reconcile record versions, audit entries and outbox/inbox positions.
5. Start workers at bounded concurrency; drain per-aggregate order without bypassing authorization or replay controls.
6. Reconcile partner IDs and acknowledgements; quarantine conflicts.
7. Publish degraded-to-normal transition and reconcile pending tasks with accountable owners.
8. Retain recovery evidence and update risk register.

## Mandatory drills

- process/power termination before commit and after commit before acknowledgement;
- database restart and restore to a known recovery point;
- object storage outage and checksum mismatch;
- LAN partition, WAN loss, IdP outage and partner outage;
- worker crash after publish before marking outbox complete;
- consumer crash after effect before acknowledgement;
- queue saturation, retry storm and poison event;
- key rotation and expired/revoked sessions.

The current simulation lab explores selected in-memory command/acknowledgement, duplicate-event, poison-message and queue saturation scenarios. It has not tested real process death, disks, PostgreSQL, object storage, network appliances, identity federation or backup restore.
