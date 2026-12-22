# MEDFLOW — Maintenance Resolution v1

**Status:** first operational workflow slice; institutional commissioning is required.  
**Domain:** facilities, biomedical engineering and maintenance.  
**Purpose:** operations only.  
**Subject:** maintenance request; never a patient or encounter.  
**Automation class:** D — human-owned execution with deterministic validation and bounded administrative assistance.

## 1. Delivered scope

This pathway uses the existing durable MEDFLOW task runtime. It does not create a parallel workflow queue.

The implementation includes:
- an institution-scoped asset register;
- maintenance request capture with fixed issue and source codes;
- workflow start bound to the maintenance request as an operational subject;
- a role-owned task with idempotency, task history, due-time/SLA scheduling and normal task claim/update/escalation functions;
- independent closure verification by a second authorized person;
- audit and workflow outbox event on final verification.

There is no live CMMS, DMS, ERP, BMS or vendor connector in this slice. The verification endpoint accepts an opaque source-system reference, SHA-256 and human attestation. It records that attestation; it does not fetch or independently hash external document bytes.

## 2. API contract

All routes require a verified OIDC bearer token and the tenant, facility and purpose headers used by Core v1. The purpose must be operations.

| Method | Path | Required permission | Purpose |
|---|---|---|---|
| POST | /core/v1/maintenance-assets | operations.maintenance.asset.create | Register an asset |
| GET | /core/v1/maintenance-assets | operations.maintenance.asset.read | Read facility asset register |
| POST | /core/v1/maintenance-requests | operations.maintenance.request.create | Open maintenance request |
| GET | /core/v1/maintenance-requests | operations.maintenance.request.read | Read request/workflow state |
| POST | /core/v1/maintenance-requests/{id}/workflow | workflow.instance.start | Start the institution-approved maintenance pathway |
| POST | /core/v1/maintenance-requests/{id}/verify | operations.maintenance.request.verify | Independently verify service completion |

Commands require an Idempotency-Key header. Core adds a correlation identifier. Expected-version checks apply on verification.

### Asset request

    {
      "asset_code": "MON-ER-001",
      "asset_type": "medical_equipment",
      "label": "Monitor multiparámetro",
      "location_code": "ER-BOX-01",
      "criticality": "high"
    }

### Maintenance request

    {
      "asset_id": "d18c9cf0-3d6d-4b5b-a2f9-2f870e5e11cd",
      "request_type": "corrective",
      "issue_code": "power_failure",
      "priority": "high",
      "source_code": "staff_report",
      "due_at": "2026-12-22T12:00:00.000Z"
    }

The asset ID above is a format example only. Production requests must reference a real asset ID returned by the institutional asset register.

### Start workflow

    {
      "pathway_id": "maintenance-resolution",
      "pathway_version": 1
    }

### Verify completion

    {
      "expected_version": 2,
      "evidence_type": "service_report",
      "source_system_code": "facility_cmms",
      "source_reference": "urn:medflow:source:maintenance:work-order-0001",
      "source_sha256": "64-character SHA-256 digest"
    }

The verifying principal must differ from the task owner who completed the work. This enforces separation of duties at the application transaction boundary.

## 3. Approved pathway definition

The sample definition is deployment/pathways/maintenance-resolution-v1.json. It defines one human-owned stage. This is deliberate: v1 tests the complete durable task lifecycle without invoking clinical Safety Hooks or inventing generic multi-domain stage semantics.

Provision it using the privileged migration connection after the institution has approved the named pathway and principals:

    node scripts/provision-maintenance-pathway.js \
      --tenant-id <tenant-uuid> \
      --facility-id <facility-uuid> \
      --pathway-id maintenance-resolution \
      --version 1 \
      --definition deployment/pathways/maintenance-resolution-v1.json \
      --created-by-issuer <issuer-url> \
      --created-by-subject <author-subject> \
      --approved-by-issuer <issuer-url> \
      --approved-by-subject <independent-approver-subject> \\
      --asset-role <asset-register-role> \\
      --request-role <maintenance-intake-role> \\
      --start-role <workflow-start-role> \\
      --verifier-role <independent-verifier-role>

Required environment variable: MEDFLOW_MIGRATION_DATABASE_URL. This privileged migration connection must use a dedicated migration role with BYPASSRLS (or superuser authority); the ordinary MEDFLOW application role must never run migrations or pathway provisioning. Migration 0026 checks this prerequisite because it installs a tightly scoped SECURITY DEFINER predicate for non-recursive subject RLS. The script verifies the active facility and principals, different author/approver, a migration database role with BYPASSRLS (or superuser authority), different task-owner/verifier roles, required active role-permission grants, schema and canonical definition hash. Existing approved versions are immutable; publish a new version for changes.

## 4. Permission provisioning

This feature does not seed global roles. Each institution must approve permission grants for its own role catalogue.

Minimum permissions to map to institution roles:
- maintenance intake staff: operations.maintenance.request.create;
- asset register custodian: operations.maintenance.asset.create and operations.maintenance.asset.read;
- maintenance dispatch supervisor: workflow.instance.start and operations.maintenance.request.read;
- responsible maintenance team role: workflow.task.read, workflow.task.claim, workflow.task.update and workflow.task.escalate;
- independent supervisor/quality role: operations.maintenance.request.verify and operations.maintenance.request.read.

Do not assign all permissions to one shared service account. Assign them through institution-approved role bindings and grants, with time-bounded membership where appropriate.

## 5. State and closure rules

Request progression is derived from authoritative request and workflow/task records:

- workflow_pending: no workflow instance linked;
- in_progress: workflow instance active and task not yet completed;
- awaiting_verification: task completed but independent closeout not yet verified;
- completed: request has second-party attestation and workflow instance is completed.

Task completion does not close the request. The workflow can only be marked completed in the same transaction that records the second-party verification.

If an external system is unavailable, the request remains open. Do not invent a DMS/CMMS acknowledgement or retry an irreversible vendor order based on an unknown outcome.

## 6. Evidence and limitations

The first version records:
- source system code;
- opaque source reference;
- SHA-256 supplied by the verifying actor;
- evidence type;
- authenticated reviewer and timestamp.

The current API does not download the external report or independently verify that its bytes match the supplied digest. To upgrade the chain of custody, a versioned adapter must fetch the approved source object, hash the received bytes, enforce access policy, retain source version and reconcile deletion/retention rules.

No external purchase order is issued, no vendor invoice is paid, and no CMMS ticket is created by this slice.

## 7. Commissioning gates

Before real use:
- approve the pathway and permission grants for the hospital;
- register assets from a verified asset inventory;
- configure facility location codes and criticality policy;
- validate task ownership, SLA calendars and escalation recipients;
- test a normal case, duplicate submission, stale version, wrong facility, retired asset, expired deadline, rejected evidence and verifier/performer same-principal denial;
- demonstrate manual downtime and later reconciliation;
- connect an approved CMMS/DMS adapter only after vendor contract, identity and interface tests;
- measure baseline time-to-acknowledge, time-to-assign, repair lead time, repeat failure and work-order completeness.

This is an engineering slice, not a claim of hospital acceptance or production readiness.
