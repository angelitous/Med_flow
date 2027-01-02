const EPSILON = 1e-8;

const DEFAULT_WEIGHTS = Object.freeze({
  priority: Object.freeze({ critical: 100, essential: 50, routine: 10 }),
  distancePerKm: 0.05,
  transitHour: 0.2,
  tollPerRouteLoadUnit: 10
});

function assertFinite(value, name, min = 0) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min) {
    throw new TypeError(name + " must be a finite number >= " + min);
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function solveBoundedMaximization(coefficients, limits, objective) {
  const rowCount = coefficients.length;
  const variableCount = objective.length;
  if (limits.length !== rowCount || coefficients.some(row => row.length !== variableCount)) {
    throw new TypeError("Linear-program dimensions do not match");
  }
  if (limits.some(value => !Number.isFinite(value) || value < -EPSILON)) {
    throw new TypeError("Linear-program constraints require finite non-negative limits");
  }
  if (coefficients.flat().some(value => !Number.isFinite(value) || value < -EPSILON) ||
      objective.some(value => !Number.isFinite(value))) {
    throw new TypeError("Linear-program coefficients must be finite and constraint coefficients non-negative");
  }

  const tableau = Array.from({ length: rowCount + 1 }, () =>
    Array(variableCount + 1).fill(0)
  );
  for (let i = 0; i < rowCount; i += 1) {
    for (let j = 0; j < variableCount; j += 1) {
      tableau[i][j] = coefficients[i][j];
    }
    tableau[i][variableCount] = Math.max(0, limits[i]);
  }
  for (let j = 0; j < variableCount; j += 1) {
    tableau[rowCount][j] = -objective[j];
  }

  const basis = Array.from({ length: rowCount }, (_, i) => variableCount + i);
  const pivot = (row, column) => {
    const pivotValue = tableau[row][column];
    if (Math.abs(pivotValue) <= EPSILON) {
      throw new Error("Numerically singular simplex pivot");
    }
    for (let i = 0; i <= rowCount; i += 1) {
      if (i === row) continue;
      for (let j = 0; j <= variableCount; j += 1) {
        if (j === column) continue;
        tableau[i][j] -= tableau[row][j] * tableau[i][column] / pivotValue;
      }
    }
    for (let j = 0; j <= variableCount; j += 1) {
      if (j !== column) tableau[row][j] /= pivotValue;
    }
    for (let i = 0; i <= rowCount; i += 1) {
      if (i !== row) tableau[i][column] /= -pivotValue;
    }
    tableau[row][column] = 1 / pivotValue;
    basis[row] = column;
  };

  let iterations = 0;
  const iterationLimit = Math.max(1000, variableCount * Math.max(1, rowCount) * 20);
  while (true) {
    let entering = -1;
    for (let j = 0; j < variableCount; j += 1) {
      if (tableau[rowCount][j] < -EPSILON) {
        entering = j;
        break;
      }
    }
    if (entering < 0) break;

    let leaving = -1;
    let bestRatio = Number.POSITIVE_INFINITY;
    for (let i = 0; i < rowCount; i += 1) {
      const coefficient = tableau[i][entering];
      if (coefficient <= EPSILON) continue;
      const ratio = tableau[i][variableCount] / coefficient;
      if (
        ratio < bestRatio - EPSILON ||
        (Math.abs(ratio - bestRatio) <= EPSILON &&
          (leaving < 0 || basis[i] < basis[leaving]))
      ) {
        leaving = i;
        bestRatio = ratio;
      }
    }
    if (leaving < 0) {
      throw new Error("Redistribution optimization problem is unbounded");
    }
    pivot(leaving, entering);
    iterations += 1;
    if (iterations > iterationLimit) {
      throw new Error("Redistribution simplex iteration limit exceeded");
    }
  }

  const solution = Array(variableCount).fill(0);
  for (let i = 0; i < rowCount; i += 1) {
    if (basis[i] < variableCount) {
      solution[basis[i]] = Math.max(0, tableau[i][variableCount]);
    }
  }
  return {
    solution,
    objectiveValue: tableau[rowCount][variableCount],
    iterations
  };
}

function objectivePerItem(candidate, weights) {
  const priority = weights.priority[candidate.criticality] ?? weights.priority.routine;
  const urgency = 1 + clamp(candidate.recipientUrgencyRatio ?? 0, 0, 2);
  const tollNormalizationCapacity = Math.max(
    EPSILON,
    candidate.tollNormalizationRouteCapacityLoadUnits ?? candidate.routeCapacityLoadUnits
  );
  const normalizedToll = candidate.tollMxn / tollNormalizationCapacity;
  const generalizedPenalty =
    candidate.distanceKm * weights.distancePerKm +
    candidate.transitHours * weights.transitHour +
    normalizedToll * weights.tollPerRouteLoadUnit;
  return candidate.loadUnitsPerItem * (priority * urgency - generalizedPenalty);
}

export function optimizeRegionalRedistribution(candidates, {
  weights = DEFAULT_WEIGHTS
} = {}) {
  if (!Array.isArray(candidates)) throw new TypeError("candidates must be an array");
  if (weights === null || typeof weights !== "object") throw new TypeError("weights must be an object");
  const mergedWeights = {
    priority: { ...DEFAULT_WEIGHTS.priority, ...(weights.priority ?? {}) },
    distancePerKm: weights.distancePerKm ?? DEFAULT_WEIGHTS.distancePerKm,
    transitHour: weights.transitHour ?? DEFAULT_WEIGHTS.transitHour,
    tollPerRouteLoadUnit: weights.tollPerRouteLoadUnit ?? DEFAULT_WEIGHTS.tollPerRouteLoadUnit
  };
  for (const [key, value] of Object.entries(mergedWeights.priority)) {
    assertFinite(value, "weights.priority." + key, 0);
  }
  assertFinite(mergedWeights.distancePerKm, "weights.distancePerKm", 0);
  assertFinite(mergedWeights.transitHour, "weights.transitHour", 0);
  assertFinite(mergedWeights.tollPerRouteLoadUnit, "weights.tollPerRouteLoadUnit", 0);

  const ids = new Set();
  const donorKeys = new Set();
  const recipientKeys = new Set();
  const routeIds = new Set();
  const routeLimits = new Map();
  const donorLimits = new Map();
  const recipientLimits = new Map();
  for (const [index, candidate] of candidates.entries()) {
    if (!candidate || typeof candidate !== "object") {
      throw new TypeError("candidates[" + index + "] must be an object");
    }
    if (typeof candidate.id !== "string" || candidate.id.length === 0 || ids.has(candidate.id)) {
      throw new TypeError("candidate IDs must be non-empty and unique");
    }
    ids.add(candidate.id);
    for (const field of ["fromKey", "toKey", "routeId", "productKey", "criticality"]) {
      if (typeof candidate[field] !== "string" || candidate[field].length === 0) {
        throw new TypeError("candidates[" + index + "]." + field + " must be a non-empty string");
      }
    }
    if (candidate.fromKey === candidate.toKey) {
      throw new TypeError("lateral transfer cannot have the same donor and recipient key");
    }
    for (const field of [
      "donorSurplusUnits", "recipientDeficitUnits", "routeCapacityLoadUnits",
      "loadUnitsPerItem", "distanceKm", "transitHours", "tollMxn"
    ]) {
      assertFinite(candidate[field], "candidates[" + index + "]." + field, field === "loadUnitsPerItem" ? EPSILON : 0);
    }
    assertFinite(candidate.recipientUrgencyRatio ?? 0, "candidates[" + index + "].recipientUrgencyRatio", 0);
    if (candidate.tollNormalizationRouteCapacityLoadUnits !== undefined) {
      assertFinite(
        candidate.tollNormalizationRouteCapacityLoadUnits,
        "candidates[" + index + "].tollNormalizationRouteCapacityLoadUnits",
        EPSILON
      );
    }
    donorKeys.add(candidate.fromKey);
    recipientKeys.add(candidate.toKey);
    routeIds.add(candidate.routeId);
    const existingCapacity = routeLimits.get(candidate.routeId);
    if (existingCapacity !== undefined &&
        Math.abs(existingCapacity - candidate.routeCapacityLoadUnits) > EPSILON) {
      throw new TypeError("Candidates on one route must share the same residual capacity: " + candidate.routeId);
    }
    routeLimits.set(candidate.routeId, candidate.routeCapacityLoadUnits);
    const donorLimit = donorLimits.get(candidate.fromKey);
    if (donorLimit !== undefined &&
        Math.abs(donorLimit - candidate.donorSurplusUnits) > EPSILON) {
      throw new TypeError("Candidates for one donor SKU must share the same surplus: " + candidate.fromKey);
    }
    donorLimits.set(candidate.fromKey, candidate.donorSurplusUnits);
    const recipientLimit = recipientLimits.get(candidate.toKey);
    if (recipientLimit !== undefined &&
        Math.abs(recipientLimit - candidate.recipientDeficitUnits) > EPSILON) {
      throw new TypeError("Candidates for one recipient SKU must share the same deficit: " + candidate.toKey);
    }
    recipientLimits.set(candidate.toKey, candidate.recipientDeficitUnits);
  }

  if (candidates.length === 0) {
    return {
      allocations: [],
      metadata: {
        algorithm: "deterministic-primal-simplex",
        objective: "priority-weighted regional service gain minus generalized route penalty",
        optimality: "optimal_for_declared_linear_surrogate",
        objectiveValue: 0,
        decisionVariableCount: 0,
        constraintCount: 0,
        simplexIterations: 0,
        weights: mergedWeights,
        tollNormalizationBasis: "nominal_route_monthly_capacity_load_units",
        currencyOptimized: false,
        operationalMovementsCreated: false,
        evidenceType: "synthetic_transfer_allocation_optimization_not_operational_execution"
      }
    };
  }

  const orderedDonors = [...donorKeys].sort();
  const orderedRecipients = [...recipientKeys].sort();
  const orderedRoutes = [...routeIds].sort();
  const rows = [];
  const limits = [];
  const addConstraint = (field, key, limit) => {
    rows.push(candidates.map(candidate => candidate[field] === key
      ? (field === "routeId" ? candidate.loadUnitsPerItem : 1)
      : 0
    ));
    limits.push(limit);
  };

  for (const key of orderedDonors) addConstraint("fromKey", key, donorLimits.get(key));
  for (const key of orderedRecipients) addConstraint("toKey", key, recipientLimits.get(key));

  for (const key of orderedRoutes) addConstraint("routeId", key, routeLimits.get(key));

  for (let j = 0; j < candidates.length; j += 1) {
    const candidate = candidates[j];
    const bound = Math.min(candidate.donorSurplusUnits, candidate.recipientDeficitUnits);
    const row = Array(candidates.length).fill(0);
    row[j] = 1;
    rows.push(row);
    limits.push(bound);
  }

  const objective = candidates.map(candidate => objectivePerItem(candidate, mergedWeights));
  const solved = solveBoundedMaximization(rows, limits, objective);
  const allocations = candidates.map((candidate, index) => ({
    ...candidate,
    units: solved.solution[index],
    loadUnits: solved.solution[index] * candidate.loadUnitsPerItem,
    objectiveUnitValue: objective[index],
    objectiveContribution: solved.solution[index] * objective[index]
  })).filter(row => row.units > EPSILON)
    .sort((a, b) => a.id.localeCompare(b.id));

  return {
    allocations,
    metadata: {
      algorithm: "deterministic-primal-simplex",
      objective: "priority-weighted regional service gain minus generalized route penalty",
      optimality: "optimal_for_declared_linear_surrogate",
      objectiveValue: solved.objectiveValue,
      decisionVariableCount: candidates.length,
      constraintCount: rows.length,
      simplexIterations: solved.iterations,
      weights: mergedWeights,
      tollNormalizationBasis: "nominal_route_monthly_capacity_load_units",
      currencyOptimized: false,
      operationalMovementsCreated: false,
      evidenceType: "synthetic_transfer_allocation_optimization_not_operational_execution"
    }
  };
}
