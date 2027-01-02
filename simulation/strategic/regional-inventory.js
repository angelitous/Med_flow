import { optimizeRegionalRedistribution } from "./redistribution-optimizer.js";

const EPSILON = 1e-9;
const CRITICALITY_ORDER = Object.freeze({
  critical: 0,
  essential: 1,
  routine: 2
});

function requireFinite(value, name, { min = 0 } = {}) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min) {
    throw new TypeError(name + " must be a finite number >= " + min);
  }
}

function keyFor(region, productKey) {
  return region + "::" + productKey;
}

function upstreamSupplyRatio(primarySupplyRatioByRegion, region) {
  const ratio = primarySupplyRatioByRegion.get(region) ?? 0;
  requireFinite(ratio, "primarySupplyRatioByRegion." + region, { min: 0 });
  return ratio;
}

function lotUnits(lots) {
  return lots.reduce((sum, lot) => sum + lot.units, 0);
}

function liveLots(lots) {
  return lots.filter(lot => lot.units > EPSILON);
}

function expireBefore(lots, monthIndex) {
  let expiredUnits = 0;
  let expiredLoadUnits = 0;
  for (const lot of lots) {
    if (lot.expiryMonth < monthIndex && lot.units > EPSILON) {
      expiredUnits += lot.units;
      expiredLoadUnits += lot.units * lot.loadUnitsPerItem;
      lot.units = 0;
    }
  }
  return { expiredUnits, expiredLoadUnits };
}

function expireAfterService(lots, monthIndex) {
  let expiredUnits = 0;
  let expiredLoadUnits = 0;
  for (const lot of lots) {
    if (lot.expiryMonth <= monthIndex && lot.units > EPSILON) {
      expiredUnits += lot.units;
      expiredLoadUnits += lot.units * lot.loadUnitsPerItem;
      lot.units = 0;
    }
  }
  return { expiredUnits, expiredLoadUnits };
}

function addLotWithinStorage(lots, lot, storageCapacityUnits) {
  const availableStorage = Math.max(0, storageCapacityUnits - lotUnits(lots));
  const acceptedUnits = Math.min(lot.units, availableStorage);
  const overflowUnits = Math.max(0, lot.units - acceptedUnits);
  if (acceptedUnits > EPSILON) lots.push({ ...lot, units: acceptedUnits });
  return { acceptedUnits, overflowUnits };
}

function consumeLots(lots, quantity, monthIndex) {
  let remaining = quantity;
  const orderedLots = lots
    .filter(lot => lot.units > EPSILON && lot.expiryMonth >= monthIndex)
    .sort((a, b) => a.expiryMonth - b.expiryMonth || a.receivedMonth - b.receivedMonth);
  for (const lot of orderedLots) {
    if (remaining <= EPSILON) break;
    const consumed = Math.min(lot.units, remaining);
    lot.units -= consumed;
    remaining -= consumed;
  }
  return quantity - remaining;
}

function extractTransferLots(lots, quantity, arrivalMonth) {
  let remaining = quantity;
  const movedLots = [];
  const orderedLots = lots
    .filter(lot => lot.units > EPSILON && lot.expiryMonth >= arrivalMonth)
    .sort((a, b) => a.expiryMonth - b.expiryMonth || a.receivedMonth - b.receivedMonth);
  for (const lot of orderedLots) {
    if (remaining <= EPSILON) break;
    const moved = Math.min(lot.units, remaining);
    if (moved > EPSILON) {
      movedLots.push({ ...lot, units: moved });
      lot.units -= moved;
      remaining -= moved;
    }
  }
  return { movedLots, movedUnits: quantity - remaining };
}

function receiptExpiryMonth(item, absoluteMonth) {
  if (!Number.isFinite(item.shelfLifeMonths)) return Number.POSITIVE_INFINITY;
  const remaining = item.remainingShelfLifeOnReceiptMonths ?? item.shelfLifeMonths;
  return absoluteMonth + Math.max(1, remaining) - 1;
}

function initialExpiryMonth(item, absoluteMonth) {
  if (!Number.isFinite(item.shelfLifeMonths)) return Number.POSITIVE_INFINITY;
  const remaining = item.initialStockRemainingShelfLifeMonths ?? item.shelfLifeMonths;
  return absoluteMonth + Math.max(1, remaining) - 1;
}

function buildMonthlyGroups(demands) {
  const groups = new Map();
  for (const demand of demands) {
    const productKey = demand.productKey ?? demand.supplyCode;
    const key = keyFor(demand.economicRegion, productKey);
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        productKey,
        economicRegion: demand.economicRegion,
        category: demand.category,
        criticality: demand.criticality ?? "routine",
        loadUnitsPerItem: demand.loadUnitsPerItem,
        shelfLifeMonths: demand.shelfLifeMonths,
        initialStockRemainingShelfLifeMonths: demand.initialStockRemainingShelfLifeMonths,
        remainingShelfLifeOnReceiptMonths: demand.remainingShelfLifeOnReceiptMonths,
        transferEligible: demand.transferEligible === true,
        annualDemandUnits: 0,
        annualDemandLoadUnits: 0
      };
      groups.set(key, group);
    } else if (
      group.category !== demand.category ||
      group.criticality !== (demand.criticality ?? "routine") ||
      group.transferEligible !== (demand.transferEligible === true) ||
      group.shelfLifeMonths !== demand.shelfLifeMonths ||
      group.initialStockRemainingShelfLifeMonths !== demand.initialStockRemainingShelfLifeMonths ||
      group.remainingShelfLifeOnReceiptMonths !== demand.remainingShelfLifeOnReceiptMonths ||
      Math.abs(group.loadUnitsPerItem - demand.loadUnitsPerItem) > EPSILON
    ) {
      throw new TypeError(
        "A shared productKey must preserve category, criticality, shelf-life and handling metadata: " +
        productKey
      );
    }
    group.annualDemandUnits += demand.annualDemandUnits;
    group.annualDemandLoadUnits += demand.annualDemandLoadUnits;
  }
  return [...groups.values()].map(group => ({
    ...group,
    monthlyDemandUnits: group.annualDemandUnits / 12,
    monthlyDemandLoadUnits: group.annualDemandLoadUnits / 12
  }));
}

export function createRegionalInventoryState() {
  return {
    monthIndex: 0,
    lots: new Map(),
    pendingTransfers: []
  };
}

export function simulateRegionalInventoryYear({
  network,
  demands,
  primarySupplyRatioByRegion,
  hubDispatchCapacityByRegion,
  logisticsScenario,
  state = createRegionalInventoryState(),
  year,
  initialSafetyStockDays = 14,
  targetSafetyStockDays = 7,
  maximumHubStorageDays = 60,
  redistributionWeights
}) {
  if (!network || !Array.isArray(network.regionalHubs) || !Array.isArray(network.transferRoutes)) {
    throw new TypeError("network must include regionalHubs and transferRoutes");
  }
  if (!Array.isArray(demands)) throw new TypeError("demands must be an array");
  if (!primarySupplyRatioByRegion || typeof primarySupplyRatioByRegion.get !== "function") {
    throw new TypeError("primarySupplyRatioByRegion must be a Map");
  }
  if (!hubDispatchCapacityByRegion || typeof hubDispatchCapacityByRegion.get !== "function") {
    throw new TypeError("hubDispatchCapacityByRegion must be a Map");
  }
  if (!state || !(state.lots instanceof Map) || !Array.isArray(state.pendingTransfers)) {
    throw new TypeError("state must be created by createRegionalInventoryState");
  }
  requireFinite(initialSafetyStockDays, "initialSafetyStockDays", { min: 0 });
  requireFinite(targetSafetyStockDays, "targetSafetyStockDays", { min: 0 });
  requireFinite(maximumHubStorageDays, "maximumHubStorageDays", { min: 1 });
  if (targetSafetyStockDays > initialSafetyStockDays ||
      initialSafetyStockDays > maximumHubStorageDays) {
    throw new RangeError("Safety stock days must satisfy target <= initial <= maximum storage");
  }
  requireFinite(year, "year", { min: 1 });
  const transferCapacityFactor = logisticsScenario.transferCapacityFactor ?? 1;
  requireFinite(transferCapacityFactor, "logisticsScenario.transferCapacityFactor", { min: 0 });

  const groups = buildMonthlyGroups(demands);
  const groupByKey = new Map(groups.map(group => [group.key, group]));
  const regionByProduct = new Map();
  const annualDeliveredUnits = new Map();
  const monthlyInventoryFlows = [];
  const transferFlows = [];
  const redistributionOptimizationRuns = [];
  const regionalTotals = new Map();
  const transferRoutes = new Map(network.transferRoutes.map(route => [
    route.fromRegion + "::" + route.toRegion,
    route
  ]));
  const routeRemaining = new Map();

  for (const route of network.transferRoutes) {
    routeRemaining.set(route.id, route.monthlyCapacityLoadUnits * transferCapacityFactor);
  }
  for (const group of groups) {
    if (!regionByProduct.has(group.productKey)) regionByProduct.set(group.productKey, []);
    regionByProduct.get(group.productKey).push(group);
    if (!state.lots.has(group.key)) {
      const initialUnits = group.monthlyDemandUnits * initialSafetyStockDays / 30;
      state.lots.set(group.key, initialUnits > EPSILON ? [{
        units: initialUnits,
        expiryMonth: initialExpiryMonth(group, state.monthIndex + 1),
        receivedMonth: state.monthIndex + 1,
        loadUnitsPerItem: group.loadUnitsPerItem,
        source: "synthetic_opening_buffer"
      }] : []);
    }
    annualDeliveredUnits.set(group.key, 0);
  }

  for (const [productKey, productGroups] of regionByProduct.entries()) {
    const reference = productGroups[0];
    for (const group of productGroups.slice(1)) {
      if (
        group.category !== reference.category ||
        group.criticality !== reference.criticality ||
        group.transferEligible !== reference.transferEligible ||
        group.shelfLifeMonths !== reference.shelfLifeMonths ||
        group.initialStockRemainingShelfLifeMonths !== reference.initialStockRemainingShelfLifeMonths ||
        group.remainingShelfLifeOnReceiptMonths !== reference.remainingShelfLifeOnReceiptMonths ||
        Math.abs(group.loadUnitsPerItem - reference.loadUnitsPerItem) > EPSILON
      ) {
        throw new TypeError(
          "A shared productKey must preserve category, criticality, shelf-life and handling metadata across regions: " +
          productKey
        );
      }
    }
  }

  let yearDemandLoadUnits = 0;
  let yearDeliveredLoadUnits = 0;
  let yearExpiredLoadUnits = 0;
  let yearTransferLoadUnits = 0;
  let yearTransferUnits = 0;
  let yearEndingInventoryLoadUnits = 0;

  for (let month = 1; month <= 12; month += 1) {
    const absoluteMonth = state.monthIndex + 1;
    const groupMetrics = new Map();
    const regionDemandLoad = new Map();
    const regionDeliveredLoad = new Map();
    const regionInventoryLoad = new Map();
    const regionTransferInLoad = new Map();
    const regionTransferOutLoad = new Map();
    const productTransferOutLoad = new Map();
    const regionExpiredLoad = new Map();
    const regionOverflowLoad = new Map();

    for (const group of groups) {
      if (!regionDemandLoad.has(group.economicRegion)) {
        regionDemandLoad.set(group.economicRegion, 0);
      }
      regionDemandLoad.set(
        group.economicRegion,
        regionDemandLoad.get(group.economicRegion) + group.monthlyDemandLoadUnits
      );
    }

    for (const group of groups) {
      const lots = state.lots.get(group.key);
      const openingStockUnits = lotUnits(lots);
      const expiredBefore = expireBefore(lots, absoluteMonth);
      const expiredState = {
        units: expiredBefore.expiredUnits,
        loadUnits: expiredBefore.expiredLoadUnits
      };
      state.lots.set(group.key, liveLots(lots));

      const pendingNow = [];
      const remainingPending = [];
      for (const pending of state.pendingTransfers) {
        if (pending.toKey === group.key && pending.arrivalMonth <= absoluteMonth) {
          pendingNow.push(pending);
        } else {
          remainingPending.push(pending);
        }
      }
      state.pendingTransfers = remainingPending;

      const storageCapacityUnits = group.monthlyDemandUnits * maximumHubStorageDays / 30;
      let transferReceivedUnits = 0;
      let transferOverflowUnits = 0;
      for (const pending of pendingNow) {
        for (const lot of pending.lots) {
          if (lot.expiryMonth < absoluteMonth) {
            expiredState.units += lot.units;
            expiredState.loadUnits += lot.units * group.loadUnitsPerItem;
            continue;
          }
          const received = addLotWithinStorage(state.lots.get(group.key), {
            ...lot,
            receivedMonth: absoluteMonth,
            source: "interregional_transfer"
          }, storageCapacityUnits);
          transferReceivedUnits += received.acceptedUnits;
          transferOverflowUnits += received.overflowUnits;
        }
      }

      const upstreamRatio = upstreamSupplyRatio(primarySupplyRatioByRegion, group.economicRegion);
      const requestedCentralReceiptUnits = group.monthlyDemandUnits * upstreamRatio;
      const acceptedCentralReceipt = addLotWithinStorage(state.lots.get(group.key), {
        units: requestedCentralReceiptUnits,
        expiryMonth: receiptExpiryMonth(group, absoluteMonth),
        receivedMonth: absoluteMonth,
        loadUnitsPerItem: group.loadUnitsPerItem,
        source: "synthetic_central_replenishment"
      }, storageCapacityUnits);
      const centralReceiptUnits = acceptedCentralReceipt.acceptedUnits;
      const centralOverflowUnits = acceptedCentralReceipt.overflowUnits;

      const expiredLoad = expiredState.loadUnits;
      const overflowLoad = (transferOverflowUnits + centralOverflowUnits) * group.loadUnitsPerItem;
      regionExpiredLoad.set(group.economicRegion,
        (regionExpiredLoad.get(group.economicRegion) ?? 0) + expiredLoad);
      regionOverflowLoad.set(group.economicRegion,
        (regionOverflowLoad.get(group.economicRegion) ?? 0) + overflowLoad);
      regionTransferInLoad.set(group.economicRegion,
        (regionTransferInLoad.get(group.economicRegion) ?? 0) +
        transferReceivedUnits * group.loadUnitsPerItem);

      groupMetrics.set(group.key, {
        group,
        openingStockUnits,
        centralReceiptUnits,
        transferReceivedUnits,
        expiredUnits: expiredState.units,
        storageOverflowUnits: transferOverflowUnits + centralOverflowUnits,
        storageCapacityUnits
      });
    }

    const groupsByRegion = new Map();
    for (const group of groups) {
      if (!groupsByRegion.has(group.economicRegion)) groupsByRegion.set(group.economicRegion, []);
      groupsByRegion.get(group.economicRegion).push(group);
    }

    for (const [region, regionGroups] of groupsByRegion.entries()) {
      let remainingDispatchLoad = Math.max(0, hubDispatchCapacityByRegion.get(region) ?? 0);
      const ordered = [...regionGroups].sort((a, b) =>
        (CRITICALITY_ORDER[a.criticality] ?? 3) - (CRITICALITY_ORDER[b.criticality] ?? 3) ||
        a.productKey.localeCompare(b.productKey)
      );
      for (const group of ordered) {
        const lots = state.lots.get(group.key);
        const availableUnits = lotUnits(lots);
        const maxDispatchUnits = remainingDispatchLoad / group.loadUnitsPerItem;
        const deliveredUnits = Math.min(group.monthlyDemandUnits, availableUnits, maxDispatchUnits);
        const consumedUnits = consumeLots(lots, deliveredUnits, absoluteMonth);
        const metric = groupMetrics.get(group.key);
        metric.deliveredUnits = consumedUnits;
        metric.shortfallUnits = Math.max(0, group.monthlyDemandUnits - consumedUnits);
        metric.endingBeforeTransferUnits = lotUnits(lots);
        remainingDispatchLoad = Math.max(0,
          remainingDispatchLoad - consumedUnits * group.loadUnitsPerItem
        );
        annualDeliveredUnits.set(group.key,
          (annualDeliveredUnits.get(group.key) ?? 0) + consumedUnits
        );
        regionDeliveredLoad.set(region,
          (regionDeliveredLoad.get(region) ?? 0) + consumedUnits * group.loadUnitsPerItem
        );
      }
    }

    for (const group of groups) {
      const lots = state.lots.get(group.key);
      const expiredAfter = expireAfterService(lots, absoluteMonth);
      const metric = groupMetrics.get(group.key);
      metric.expiredUnits += expiredAfter.expiredUnits;
      state.lots.set(group.key, liveLots(lots));
      if (expiredAfter.expiredLoadUnits > 0) {
        regionExpiredLoad.set(group.economicRegion,
          (regionExpiredLoad.get(group.economicRegion) ?? 0) + expiredAfter.expiredLoadUnits
        );
      }
    }

    const routeLoadsRemaining = new Map(routeRemaining);
    const expectedDispatchUnitsByGroup = new Map();
    for (const [region, regionGroups] of groupsByRegion.entries()) {
      let projectedDispatchLoad = Math.max(0, hubDispatchCapacityByRegion.get(region) ?? 0);
      const ordered = [...regionGroups].sort((a, b) =>
        (CRITICALITY_ORDER[a.criticality] ?? 3) - (CRITICALITY_ORDER[b.criticality] ?? 3) ||
        a.productKey.localeCompare(b.productKey)
      );
      for (const group of ordered) {
        const expectedDispatchUnits = Math.min(
          group.monthlyDemandUnits,
          projectedDispatchLoad / group.loadUnitsPerItem
        );
        expectedDispatchUnitsByGroup.set(group.key, expectedDispatchUnits);
        projectedDispatchLoad = Math.max(
          0,
          projectedDispatchLoad - expectedDispatchUnits * group.loadUnitsPerItem
        );
      }
    }

    const transferCandidates = [];
    for (const [productKey, productRegions] of regionByProduct.entries()) {
      if (productRegions.length < 2 || productRegions.some(group => !group.transferEligible)) continue;
      const targetByRegion = new Map(productRegions.map(group => [
        group.economicRegion,
        group.monthlyDemandUnits * targetSafetyStockDays / 30
      ]));
      const arrivalMonth = absoluteMonth + 1;
      const recipientRows = productRegions.map(group => {
        const lots = state.lots.get(group.key);
        const projectedStock = lots
          .filter(lot => lot.units > EPSILON && lot.expiryMonth >= arrivalMonth)
          .reduce((sum, lot) => sum + lot.units, 0);
        const pendingIncoming = state.pendingTransfers
          .filter(pending => pending.toKey === group.key && pending.arrivalMonth <= arrivalMonth)
          .flatMap(pending => pending.lots)
          .filter(lot => lot.expiryMonth >= arrivalMonth)
          .reduce((sum, lot) => sum + lot.units, 0);
        const expectedCentralReceipt = group.monthlyDemandUnits * upstreamSupplyRatio(primarySupplyRatioByRegion, group.economicRegion);
        const storageCapacityUnits = group.monthlyDemandUnits * maximumHubStorageDays / 30;
        const projectedOpeningAtArrival = Math.min(
          storageCapacityUnits,
          projectedStock + pendingIncoming + expectedCentralReceipt
        );
        const expectedDispatchUnits = expectedDispatchUnitsByGroup.get(group.key) ?? 0;
        const target = targetByRegion.get(group.economicRegion);
        // Cover the next-period dispatch requirement and still leave the target safety buffer.
        const deficit = Math.max(0,
          target + expectedDispatchUnits - projectedOpeningAtArrival
        );
        return { group, deficit, target };
      }).filter(row => row.deficit > EPSILON);

      const donorRows = productRegions.map(group => {
        const lots = state.lots.get(group.key);
        const transferableUnits = lots
          .filter(lot => lot.units > EPSILON && lot.expiryMonth >= arrivalMonth)
          .reduce((sum, lot) => sum + lot.units, 0);
        const expectedCentralReceipt = group.monthlyDemandUnits * upstreamSupplyRatio(primarySupplyRatioByRegion, group.economicRegion);
        const storageCapacityUnits = group.monthlyDemandUnits * maximumHubStorageDays / 30;
        const projectedOpeningAtArrival = Math.min(
          storageCapacityUnits,
          transferableUnits + expectedCentralReceipt
        );
        const expectedDispatchUnits = expectedDispatchUnitsByGroup.get(group.key) ?? 0;
        const projectedStockAtArrival = Math.max(
          0,
          projectedOpeningAtArrival - expectedDispatchUnits
        );
        const target = targetByRegion.get(group.economicRegion);
        const currentSurplus = Math.max(0, transferableUnits - target);
        const projectedSurplus = Math.max(0, projectedStockAtArrival - target);
        const surplus = Math.min(currentSurplus, projectedSurplus);
        return { group, surplus };
      }).filter(row => row.surplus > EPSILON);

      for (const recipient of recipientRows) {
        for (const donor of donorRows) {
          if (donor.group.economicRegion === recipient.group.economicRegion) continue;
          const route = transferRoutes.get(
            donor.group.economicRegion + "::" + recipient.group.economicRegion
          );
          if (!route) continue;
          const hubOutageTouchesRoute =
            logisticsScenario.hubOutageRegion === donor.group.economicRegion ||
            logisticsScenario.hubOutageRegion === recipient.group.economicRegion;
          const outageFactor = hubOutageTouchesRoute
            ? (logisticsScenario.hubOutageCapacityFactor ?? logisticsScenario.hubCapacityFactor ?? 1)
            : 1;
          if (outageFactor <= EPSILON) continue;
          const availableRouteLoad = Math.max(0,
            (routeLoadsRemaining.get(route.id) ?? 0) * outageFactor
          );
          if (availableRouteLoad <= EPSILON) continue;
          transferCandidates.push({
            id: [productKey, donor.group.economicRegion, recipient.group.economicRegion].join("::"),
            fromKey: donor.group.key,
            toKey: recipient.group.key,
            productKey,
            fromRegion: donor.group.economicRegion,
            toRegion: recipient.group.economicRegion,
            criticality: recipient.group.criticality,
            donorSurplusUnits: donor.surplus,
            recipientDeficitUnits: recipient.deficit,
            recipientUrgencyRatio: recipient.deficit / Math.max(EPSILON, recipient.target),
            routeId: route.id,
            routeCapacityLoadUnits: availableRouteLoad,
            loadUnitsPerItem: donor.group.loadUnitsPerItem,
            distanceKm: route.distanceKm,
            transitHours: route.estimatedTransitHours,
            tollMxn: route.tollMxn ?? 0,
            leadTimeMonths: route.leadTimeMonths,
            outageFactor,
            routeCapacityBeforeOutage: route.monthlyCapacityLoadUnits * transferCapacityFactor,
            routePreference: route.routePreference ?? "synthetic_assumption",
            routeDataSource: route.routeDataSource ?? null,
            routeEvidenceType: route.evidenceType
          });
        }
      }
    }

    const optimizationResult = optimizeRegionalRedistribution(transferCandidates, {
      ...(redistributionWeights === undefined ? {} : { weights: redistributionWeights })
    });
    redistributionOptimizationRuns.push({
      year,
      month,
      ...optimizationResult.metadata
    });

    for (const allocation of optimizationResult.allocations) {
      const donorGroup = groupByKey.get(allocation.fromKey);
      const recipientGroup = groupByKey.get(allocation.toKey);
      if (!donorGroup || !recipientGroup) {
        throw new Error("Redistribution optimizer returned an unknown regional SKU key");
      }
      const route = transferRoutes.get(donorGroup.economicRegion + "::" + recipientGroup.economicRegion);
      const extraction = extractTransferLots(
        state.lots.get(donorGroup.key),
        allocation.units,
        absoluteMonth + allocation.leadTimeMonths
      );
      if (extraction.movedUnits <= EPSILON) continue;
      const movedLoadUnits = extraction.movedUnits * donorGroup.loadUnitsPerItem;
      const transferId = [
        "SIM-TRANSFER", absoluteMonth, route.fromRegion, route.toRegion, allocation.productKey
      ].join("-");
      state.pendingTransfers.push({
        transferId,
        routeId: route.id,
        fromRegion: donorGroup.economicRegion,
        toRegion: recipientGroup.economicRegion,
        fromKey: donorGroup.key,
        toKey: recipientGroup.key,
        productKey: allocation.productKey,
        arrivalMonth: absoluteMonth + route.leadTimeMonths,
        lots: extraction.movedLots
      });
      routeLoadsRemaining.set(route.id, Math.max(0,
        (routeLoadsRemaining.get(route.id) ?? 0) -
        movedLoadUnits / Math.max(EPSILON, allocation.outageFactor)
      ));
      regionTransferOutLoad.set(donorGroup.economicRegion,
        (regionTransferOutLoad.get(donorGroup.economicRegion) ?? 0) + movedLoadUnits
      );
      productTransferOutLoad.set(donorGroup.key,
        (productTransferOutLoad.get(donorGroup.key) ?? 0) + movedLoadUnits
      );
      yearTransferLoadUnits += movedLoadUnits;
      yearTransferUnits += extraction.movedUnits;
      transferFlows.push({
        transferId,
        year,
        month,
        routeId: route.id,
        fromRegion: donorGroup.economicRegion,
        toRegion: recipientGroup.economicRegion,
        productKey: allocation.productKey,
        criticality: recipientGroup.criticality,
        unitsDispatched: extraction.movedUnits,
        loadUnitsDispatched: movedLoadUnits,
        routeCapacityLoadUnits: allocation.routeCapacityBeforeOutage * allocation.outageFactor,
        estimatedTransitHours: route.estimatedTransitHours,
        distanceKm: route.distanceKm,
        tollMxn: route.tollMxn ?? 0,
        routePreference: route.routePreference ?? "synthetic_assumption",
        routeDataSource: route.routeDataSource ?? null,
        leadTimeMonths: route.leadTimeMonths,
        arrivalYear: year + Math.floor((month + route.leadTimeMonths - 1) / 12),
        arrivalMonth: ((month + route.leadTimeMonths - 1) % 12) + 1,
        expiryMonthAbsolute: (() => {
          const value = Math.min(...extraction.movedLots.map(lot => lot.expiryMonth));
          return Number.isFinite(value) ? value : null;
        })(),
        optimizationObjectiveUnitValue: allocation.objectiveUnitValue,
        optimizationObjectiveContribution: extraction.movedUnits * allocation.objectiveUnitValue,
        evidenceType: "synthetic_same_sku_lateral_transfer_not_operational_movement"
      });
    }

    for (const group of groups) {
      const metric = groupMetrics.get(group.key);
      const lots = state.lots.get(group.key);
      const endingStockUnits = lotUnits(lots);
      const monthlyExpiredLoadUnits = metric.expiredUnits * group.loadUnitsPerItem;
      const monthlyInventoryLoadUnits = endingStockUnits * group.loadUnitsPerItem;
      yearEndingInventoryLoadUnits += monthlyInventoryLoadUnits;
      const row = {
        year,
        month,
        absoluteMonth,
        economicRegion: group.economicRegion,
        productKey: group.productKey,
        category: group.category,
        criticality: group.criticality,
        openingStockUnits: metric.openingStockUnits,
        centralReceiptUnits: metric.centralReceiptUnits,
        transferReceivedUnits: metric.transferReceivedUnits,
        demandUnits: group.monthlyDemandUnits,
        deliveredUnits: metric.deliveredUnits ?? 0,
        shortfallUnits: metric.shortfallUnits ?? group.monthlyDemandUnits,
        expiredUnits: metric.expiredUnits,
        storageOverflowUnits: metric.storageOverflowUnits,
        transferSentLoadUnits: productTransferOutLoad.get(group.key) ?? 0,
        endingStockUnits,
        endingStockLoadUnits: monthlyInventoryLoadUnits,
        targetSafetyStockUnits: group.monthlyDemandUnits * targetSafetyStockDays / 30,
        maximumStorageUnits: metric.storageCapacityUnits,
        coverDaysOnHand: group.monthlyDemandUnits > EPSILON
          ? endingStockUnits / group.monthlyDemandUnits * 30 : 0,
        evidenceType: "synthetic_regional_sku_inventory_not_observed"
      };
      monthlyInventoryFlows.push(row);
      regionInventoryLoad.set(group.economicRegion,
        (regionInventoryLoad.get(group.economicRegion) ?? 0) + monthlyInventoryLoadUnits
      );
      yearDemandLoadUnits += group.monthlyDemandLoadUnits;
      yearDeliveredLoadUnits += (metric.deliveredUnits ?? 0) * group.loadUnitsPerItem;
      yearExpiredLoadUnits += monthlyExpiredLoadUnits;
    }

    for (const [region, demandLoad] of regionDemandLoad.entries()) {
      const key = region + "::" + year;
      const total = regionalTotals.get(key) ?? {
        economicRegion: region,
        year,
        demandLoadUnits: 0,
        deliveredLoadUnits: 0,
        endingInventoryLoadUnits: 0,
        transferInLoadUnits: 0,
        transferOutLoadUnits: 0,
        expiredLoadUnits: 0,
        storageOverflowLoadUnits: 0,
        months: 0
      };
      total.demandLoadUnits += demandLoad;
      total.deliveredLoadUnits += regionDeliveredLoad.get(region) ?? 0;
      total.endingInventoryLoadUnits += regionInventoryLoad.get(region) ?? 0;
      total.transferInLoadUnits += regionTransferInLoad.get(region) ?? 0;
      total.transferOutLoadUnits += regionTransferOutLoad.get(region) ?? 0;
      total.expiredLoadUnits += regionExpiredLoad.get(region) ?? 0;
      total.storageOverflowLoadUnits += regionOverflowLoad.get(region) ?? 0;
      total.months += 1;
      regionalTotals.set(key, total);
    }

    state.monthIndex = absoluteMonth;
  }

  const regionSummaries = [...regionalTotals.values()].map(row => ({
    economicRegion: row.economicRegion,
    year: row.year,
    monthlyDemandLoadUnits: row.demandLoadUnits / row.months,
    monthlyDeliveredLoadUnits: row.deliveredLoadUnits / row.months,
    monthlyShortfallLoadUnits: Math.max(0,
      row.demandLoadUnits - row.deliveredLoadUnits
    ) / row.months,
    monthlyEndingInventoryLoadUnits: row.endingInventoryLoadUnits / row.months,
    monthlyTransferInLoadUnits: row.transferInLoadUnits / row.months,
    monthlyTransferOutLoadUnits: row.transferOutLoadUnits / row.months,
    annualExpiredBufferLoadUnits: row.expiredLoadUnits,
    annualStorageOverflowLoadUnits: row.storageOverflowLoadUnits,
    regionalServiceRatio: row.demandLoadUnits > EPSILON
      ? row.deliveredLoadUnits / row.demandLoadUnits : 1,
    hubUtilization: row.deliveredLoadUnits /
      Math.max(EPSILON,
        (hubDispatchCapacityByRegion.get(row.economicRegion) ?? 0) * row.months
      )
  }));

  const itemServiceRatios = new Map();
  for (const group of groups) {
    const delivered = annualDeliveredUnits.get(group.key) ?? 0;
    itemServiceRatios.set(group.key,
      group.annualDemandUnits > EPSILON ? delivered / group.annualDemandUnits : 1
    );
  }

  return {
    state,
    itemServiceRatios,
    regionalInventoryFlows: monthlyInventoryFlows,
    transferFlows,
    redistributionOptimizationRuns,
    regionSummaries,
    annualTransferLoadUnits: yearTransferLoadUnits,
    annualTransferUnits: yearTransferUnits,
    annualExpiredBufferLoadUnits: yearExpiredLoadUnits,
    annualDemandLoadUnits: yearDemandLoadUnits,
    annualDeliveredLoadUnits: yearDeliveredLoadUnits,
    meanEndingInventoryLoadUnits: yearEndingInventoryLoadUnits / 12
  };
}
