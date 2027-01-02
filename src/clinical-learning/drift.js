function quantile(sorted, probability) {
  if (!sorted.length) return 0;
  const index = Math.max(0, Math.min(sorted.length - 1, Math.floor(probability * (sorted.length - 1))));
  return sorted[index];
}
export function populationStabilityIndex(referenceValues, currentValues, { bins = 10, epsilon = 1e-6 } = {}) {
  if (!Array.isArray(referenceValues) || !Array.isArray(currentValues) ||
      referenceValues.length < 20 || currentValues.length < 20 ||
      [...referenceValues, ...currentValues].some(value => !Number.isFinite(value))) {
    throw new Error("PSI requires at least 20 finite reference and current observations");
  }
  if (!Number.isInteger(bins) || bins < 2 || bins > 50) throw new Error("bins must be between 2 and 50");
  const sorted = [...referenceValues].sort((a, b) => a - b);
  const edges = Array.from({ length: bins - 1 }, (_, index) => quantile(sorted, (index + 1) / bins));
  const counts = values => {
    const result = new Array(bins).fill(0);
    for (const value of values) {
      let bucket = 0;
      while (bucket < edges.length && value > edges[bucket]) bucket += 1;
      result[bucket] += 1;
    }
    return result;
  };
  const expected = counts(referenceValues), actual = counts(currentValues);
  let psi = 0;
  for (let index = 0; index < bins; index += 1) {
    const p = Math.max(epsilon, expected[index] / referenceValues.length);
    const q = Math.max(epsilon, actual[index] / currentValues.length);
    psi += (q - p) * Math.log(q / p);
  }
  return { psi, bins, referenceCount: referenceValues.length, currentCount: currentValues.length, edges };
}
export function evaluateFeatureDrift(referenceRows, currentRows, featureNames, {
  reviewThreshold = 0.20, alertThreshold = 0.25, bins = 10
} = {}) {
  if (!Array.isArray(featureNames) || featureNames.length === 0) throw new Error("featureNames are required");
  if (!Number.isFinite(reviewThreshold) || !Number.isFinite(alertThreshold) ||
      reviewThreshold < 0 || alertThreshold < reviewThreshold) throw new Error("Invalid drift thresholds");
  const features = {};
  for (const name of featureNames) {
    features[name] = populationStabilityIndex(
      referenceRows.map(row => row.features[name]),
      currentRows.map(row => row.features[name]), { bins }
    );
  }
  const maximumPsi = Math.max(...Object.values(features).map(result => result.psi));
  return {
    maximumPsi,
    status: maximumPsi >= alertThreshold ? "alert_review_required"
      : maximumPsi >= reviewThreshold ? "review_required" : "no_material_shift_detected",
    action: "monitor_only_no_model_or_threshold_update",
    features
  };
}
