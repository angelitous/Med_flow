import test from "node:test";
import assert from "node:assert/strict";
import {
  assertSupplyCatalogItemCreate,
  assertSupplyRequisitionCreate,
  assertSupplyRequisitionDecision,
  assertSupplyRequisitionPathwayDefinition,
  SupplyRequisitionContractError
} from "../../src/operations/supply-requisition-contract.js";

const NOW = Date.parse("2026-12-21T12:00:00.000Z");
const ITEM_ID = "d18c9cf0-3d6d-4b5b-a2f9-2f870e5e11cd";

test("accepts only catalog categories and units explicitly scoped to non-clinical supplies", () => {
  const item = assertSupplyCatalogItemCreate({
    item_code: "CLEAN-001",
    category: "cleaning_supply",
    label: "Detergente neutro institucional",
    unit_code: "liter"
  });
  assert.equal(item.category, "cleaning_supply");
  assert.throws(() => assertSupplyCatalogItemCreate({
    item_code: "MED-001", category: "pharmaceutical", label: "Medicamento", unit_code: "box"
  }), error => error instanceof SupplyRequisitionContractError && error.code === "INVALID_CATEGORY");
  assert.throws(() => assertSupplyCatalogItemCreate({
    item_code: "CLEAN-002", category: "cleaning_supply", label: "Producto", unit_code: "unknown"
  }));
  assert.throws(() => assertSupplyCatalogItemCreate({
    item_code: "CLEAN-003", category: "cleaning_supply", label: "Producto", unit_code: "liter", notes: "free text"
  }));
});

test("accepts bounded requisitions with 1-20 unique catalog lines", () => {
  const result = assertSupplyRequisitionCreate({
    requesting_service_code: "urgencias",
    delivery_location_code: "almacen-urgencias",
    priority: "high",
    reason_code: "unplanned_consumption",
    due_at: "2026-12-22T12:00:00.000Z",
    lines: [{ catalog_item_id: ITEM_ID, quantity: 2.5 }]
  }, { now: NOW });
  assert.equal(result.lines.length, 1);
  assert.equal(result.lines[0].quantity, 2.5);
});

test("rejects patient data, arbitrary fields, duplicate lines and invalid quantities", () => {
  const valid = {
    requesting_service_code: "urgencias",
    delivery_location_code: "almacen-urgencias",
    priority: "normal",
    reason_code: "routine_replenishment",
    lines: [{ catalog_item_id: ITEM_ID, quantity: 1 }]
  };
  assert.throws(() => assertSupplyRequisitionCreate({ ...valid, patient_id: ITEM_ID }, { now: NOW }));
  assert.throws(() => assertSupplyRequisitionCreate({
    ...valid, lines: [{ catalog_item_id: ITEM_ID, quantity: 1 }, { catalog_item_id: ITEM_ID, quantity: 2 }]
  }, { now: NOW }), error => error.code === "DUPLICATE_CATALOG_ITEM");
  assert.throws(() => assertSupplyRequisitionCreate({
    ...valid, lines: [{ catalog_item_id: ITEM_ID, quantity: 0 }]
  }, { now: NOW }));
  assert.throws(() => assertSupplyRequisitionCreate({
    ...valid, lines: Array.from({ length: 21 }, (_, i) => ({
      catalog_item_id: "d18c9cf0-3d6d-4b5b-a2f9-2f870e5e11cd".replace(/.$/, String(i % 10)), quantity: 1
    }))
  }, { now: NOW }));
});

test("requires evidence, version and a decision-specific reason for human authorization", () => {
  const decision = assertSupplyRequisitionDecision({
    expected_version: 2,
    decision: "approved",
    decision_reason_code: "approved_budget_reviewed",
    evidence_type: "budget_review",
    source_system_code: "finance_system",
    source_reference: "urn:medflow:source:supply:budget-review-0001",
    source_sha256: "a".repeat(64)
  });
  assert.equal(decision.decision, "approved");
  assert.throws(() => assertSupplyRequisitionDecision({
    expected_version: 2,
    decision: "approved",
    decision_reason_code: "rejected_duplicate",
    evidence_type: "budget_review",
    source_system_code: "finance_system",
    source_reference: "urn:medflow:source:supply:budget-review-0001",
    source_sha256: "a".repeat(64)
  }));
  assert.throws(() => assertSupplyRequisitionDecision({
    expected_version: 2,
    decision: "approved",
    decision_reason_code: "approved_budget_reviewed",
    evidence_type: "budget_review",
    source_system_code: "finance_system",
    source_reference: "https://example.org/report",
    source_sha256: "a".repeat(64)
  }));
});

const validPathway = {
  operational_domain: "supply_chain",
  subject_type: "supply_requisition",
  initial_stage: "authorize_requisition",
  transitions: [],
  stages: [{
    id: "authorize_requisition",
    owner: "supply_chain_reviewer",
    title: "Review institutional non-clinical supply requisition",
    automation_class: "D",
    requires_evidence: false,
    terminal: true,
    priority: "high"
  }]
};

test("accepts only the pinned single-stage human-owned supply authorization pathway", () => {
  assert.equal(assertSupplyRequisitionPathwayDefinition(validPathway).owner_role_code, "supply_chain_reviewer");
  const automated = structuredClone(validPathway);
  automated.stages[0].automation_class = "A";
  assert.throws(() => assertSupplyRequisitionPathwayDefinition(automated));
  const multiStage = structuredClone(validPathway);
  multiStage.stages.push({ ...multiStage.stages[0], id: "second_stage" });
  assert.throws(() => assertSupplyRequisitionPathwayDefinition(multiStage));
});
