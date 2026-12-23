# MEDFLOW — Non-clinical Supply Requisition v1

**Status:** bounded operational workflow slice; institutional commissioning required.  
**Purpose:** operations only.  
**Subject:** supply requisition; not a patient or encounter.  
**Automation:** class D — human-owned review and authorization.

## Delivered boundary

This workflow captures facility-scoped, non-clinical supply needs and routes them through the existing durable MEDFLOW task runtime. It is not an inventory ledger, a pharmacy system or a procurement execution service.

The catalog is deliberately limited to office supplies, cleaning supplies, linen, food-service supplies, facility-maintenance consumables, IT supplies and general non-clinical supplies.

Pharmaceuticals, controlled substances, implants, medical devices, medical gases, blood products and clinical dispensing are out of scope. The API has no free-text clinical note or patient/encounter field.

The requisition stores a bounded header and 1–20 normalized lines. Each line snapshots the institutional item code, label and unit at the time of submission. Quantities are positive, have up to three decimal places and are capped at 1,000,000 units per line.

## Lifecycle

1. An authorized facility catalog custodian registers catalog items.
2. An authorized service user submits a requisition with item IDs and quantities.
3. A provisioned, hash-pinned, single-stage human-owned pathway creates a task for the institution's supply-chain reviewer.
4. The reviewer claims and completes the task through the existing workflow engine.
5. A different authorized principal records an approval or rejection with a structured reason and evidence reference.
6. The database closes the workflow only when the requisition decision, complete evidence, completed task, requester separation and independent authorizer separation all agree.

A completed task is not approval. A requester's own account cannot authorize its requisition, and the authorizer cannot also be the task owner. Approval authorizes the institutional requisition only; it does not issue a purchase order, transfer stock, reserve stock, commit budget, accept goods, create a vendor order or pay an invoice.

## API

All routes require verified OIDC identity plus tenant, facility and purpose headers. Purpose is operations. Commands require an Idempotency-Key.

| Method | Path | Permission | Meaning |
|---|---|---|---|
| POST | /core/v1/supply-catalog-items | operations.supply.catalog.create | Register a non-clinical catalog item |
| GET | /core/v1/supply-catalog-items | operations.supply.catalog.read | Read facility catalog |
| POST | /core/v1/supply-requisitions | operations.supply.requisition.create | Submit a requisition |
| GET | /core/v1/supply-requisitions | operations.supply.requisition.read | Read requisitions and lines |
| POST | /core/v1/supply-requisitions/{id}/workflow | workflow.instance.start | Start approved pathway |
| POST | /core/v1/supply-requisitions/{id}/decision | operations.supply.requisition.decide | Independently approve or reject |

### Catalog item

    {
      "item_code": "CLEAN-001",
      "category": "cleaning_supply",
      "label": "Detergente neutro institucional",
      "unit_code": "liter"
    }

### Requisition

    {
      "requesting_service_code": "urgencias",
      "delivery_location_code": "almacen-urgencias",
      "priority": "high",
      "reason_code": "unplanned_consumption",
      "due_at": "2026-12-22T12:00:00.000Z",
      "lines": [
        { "catalog_item_id": "<catalog-item-uuid>", "quantity": 12.5 }
      ]
    }

### Decision

    {
      "expected_version": 2,
      "decision": "approved",
      "decision_reason_code": "approved_budget_reviewed",
      "evidence_type": "budget_review",
      "source_system_code": "finance_system",
      "source_reference": "urn:medflow:source:supply:budget-review-0001",
      "source_sha256": "<64-character-lowercase-sha256>"
    }

Evidence references and digests are human-supplied attestations. MEDFLOW does not currently fetch external source bytes or independently recalculate the supplied digest. Do not interpret a supplied digest as proof that an external finance or inventory system was queried.

## Approved pathway provisioning

The pathway is provisioned per tenant/facility using a privileged migration identity after the institution has approved role grants and selected an independent authorizer. The provisioner refuses the application DB role, inactive facilities, inactive author/approver principals, missing active grants and identical reviewer/authorizer roles.

Example (replace every placeholder with institution-approved values; do not store secrets in shell history):

    node scripts/provision-supply-requisition-pathway.js \\
      --tenant-id <tenant-uuid> --facility-id <facility-uuid> \\
      --pathway-id supply-requisition-authorization --version 1 \\
      --created-by-issuer <issuer> --created-by-subject <author-subject> \\
      --approved-by-issuer <issuer> --approved-by-subject <approver-subject> \\
      --catalog-role supply_catalog_custodian --requester-role service_requester \\
      --start-role service_requester --reviewer-role supply_chain_reviewer \\
      --authorizer-role supply_authorizer \\
      --definition deployment/pathways/supply-requisition-authorization-v1.json

Set `MEDFLOW_MIGRATION_DATABASE_URL` through the institution's secret manager before running. Provisioning records the immutable pathway definition and SHA-256; changing its semantics requires a new version.

## Commissioning

Before institutional use, approve catalog category mapping, units, service/location codes, priority and SLA rules, role grants, pathway owner and independent authorizer. Test duplicate commands, duplicate line items, stale versions, wrong-facility access, inactive catalog items, task owner/requester/authorizer separation, incomplete evidence and direct SQL closeout attempts.

An institution must not enable pharmacy, medication, device or financial execution workflows by extending these category allowlists alone. Those require separate domain contracts, clinical/supply safety review, inventory reconciliation, financial controls and vendor adapters.

This is an engineering slice, not hospital acceptance, procurement approval, stock availability certification or production commissioning.
