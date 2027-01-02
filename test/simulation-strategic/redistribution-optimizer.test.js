import test from "node:test";
import assert from "node:assert/strict";
import { optimizeRegionalRedistribution } from "../../simulation/strategic/redistribution-optimizer.js";

function candidate({
  id, fromKey, toKey, routeId, criticality = "critical",
  donorSurplusUnits = 100, recipientDeficitUnits = 100,
  routeCapacityLoadUnits = 10, loadUnitsPerItem = 1,
  distanceKm = 10, transitHours = 1, tollMxn = 0, urgency = 1
}) {
  return {
    id,
    fromKey,
    toKey,
    routeId,
    productKey: "SKU-A",
    criticality,
    donorSurplusUnits,
    recipientDeficitUnits,
    routeCapacityLoadUnits,
    loadUnitsPerItem,
    distanceKm,
    transitHours,
    tollMxn,
    recipientUrgencyRatio: urgency
  };
}

test("redistribution LP respects donor SKU, recipient SKU and shared route capacities", () => {
  const result = optimizeRegionalRedistribution([
    candidate({
      id: "critical", fromKey: "A::SKU-A", toKey: "B::SKU-A",
      routeId: "A-B", criticality: "critical", loadUnitsPerItem: 1
    }),
    candidate({
      id: "routine", fromKey: "A::SKU-B", toKey: "B::SKU-B",
      routeId: "A-B", criticality: "routine", loadUnitsPerItem: 1
    })
  ]);
  const byId = new Map(result.allocations.map(row => [row.id, row.units]));
  assert.ok((byId.get("critical") ?? 0) > 0);
  assert.ok((byId.get("routine") ?? 0) < 1e-8);
  assert.ok(result.allocations.reduce((sum, row) => sum + row.loadUnits, 0) <= 10 + 1e-8);
  assert.equal(result.metadata.optimality, "optimal_for_declared_linear_surrogate");
  assert.equal(result.metadata.currencyOptimized, false);
});

test("objective favors the shorter route when priority and receiving deficit are equal", () => {
  const result = optimizeRegionalRedistribution([
    candidate({
      id: "near", fromKey: "A::SKU-A", toKey: "C::SKU-A",
      routeId: "A-C", distanceKm: 10, routeCapacityLoadUnits: 5
    }),
    candidate({
      id: "far", fromKey: "B::SKU-A", toKey: "C::SKU-A",
      routeId: "B-C", distanceKm: 4000, routeCapacityLoadUnits: 5
    })
  ]);
  const allocations = new Map(result.allocations.map(row => [row.id, row.units]));
  assert.ok((allocations.get("near") ?? 0) > (allocations.get("far") ?? 0));
  assert.ok((allocations.get("near") ?? 0) > 0);
});

test("optimizer is deterministic, handles empty candidate sets and rejects invalid capacity contracts", () => {
  const candidates = [
    candidate({
      id: "one", fromKey: "A::SKU-A", toKey: "B::SKU-A",
      routeId: "A-B", distanceKm: 25
    }),
    candidate({
      id: "two", fromKey: "A::SKU-A", toKey: "C::SKU-A",
      routeId: "A-C", distanceKm: 60
    })
  ];
  const first = optimizeRegionalRedistribution(candidates);
  const second = optimizeRegionalRedistribution(candidates);
  assert.deepEqual(first, second);
  assert.deepEqual(optimizeRegionalRedistribution([]).allocations, []);
  assert.throws(() => optimizeRegionalRedistribution([
    candidates[0],
    { ...candidates[1], routeId: "A-B", routeCapacityLoadUnits: 999 }
  ]), /share the same residual capacity/);
  assert.throws(() => optimizeRegionalRedistribution([
    candidates[0],
    { ...candidates[1], fromKey: candidates[0].fromKey, donorSurplusUnits: 999 }
  ]), /share the same surplus/);
});
