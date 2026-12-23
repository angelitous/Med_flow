function assertBinaryArrays(labels, probabilities) {
  if (!Array.isArray(labels) || !Array.isArray(probabilities) || labels.length === 0 ||
      labels.length !== probabilities.length) throw new Error("Labels and probabilities must be non-empty aligned arrays");
  for (let index = 0; index < labels.length; index += 1) {
    if (![0, 1].includes(labels[index]) || !Number.isFinite(probabilities[index]) ||
        probabilities[index] < 0 || probabilities[index] > 1) throw new Error("Binary metric input is invalid");
  }
}
function auc(labels, probabilities) {
  const positives = labels.filter(value => value === 1).length;
  const negatives = labels.length - positives;
  if (!positives || !negatives) return null;
  const ranked = probabilities.map((score, index) => ({ score, label: labels[index] }))
    .sort((left, right) => left.score - right.score);
  let positiveRankSum = 0;
  let index = 0;
  while (index < ranked.length) {
    let end = index + 1;
    while (end < ranked.length && ranked[end].score === ranked[index].score) end += 1;
    const averageRank = ((index + 1) + end) / 2;
    for (let cursor = index; cursor < end; cursor += 1) if (ranked[cursor].label === 1) positiveRankSum += averageRank;
    index = end;
  }
  return (positiveRankSum - positives * (positives + 1) / 2) / (positives * negatives);
}
export function computeBinaryMetrics(labels, probabilities, { threshold = 0.5, calibrationBins = 10 } = {}) {
  assertBinaryArrays(labels, probabilities);
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) throw new Error("Threshold must be in [0,1]");
  const counts = { truePositive: 0, falsePositive: 0, trueNegative: 0, falseNegative: 0 };
  let brier = 0;
  let negativeLogLikelihood = 0;
  for (let index = 0; index < labels.length; index += 1) {
    const label = labels[index];
    const probability = probabilities[index];
    const predicted = probability >= threshold ? 1 : 0;
    if (label === 1 && predicted === 1) counts.truePositive += 1;
    else if (label === 0 && predicted === 1) counts.falsePositive += 1;
    else if (label === 0 && predicted === 0) counts.trueNegative += 1;
    else counts.falseNegative += 1;
    brier += (probability - label) ** 2;
    const clipped = Math.min(1 - 1e-15, Math.max(1e-15, probability));
    negativeLogLikelihood -= label ? Math.log(clipped) : Math.log(1 - clipped);
  }
  const total = labels.length;
  const sensitivity = counts.truePositive + counts.falseNegative
    ? counts.truePositive / (counts.truePositive + counts.falseNegative) : null;
  const specificity = counts.trueNegative + counts.falsePositive
    ? counts.trueNegative / (counts.trueNegative + counts.falsePositive) : null;
  const precision = counts.truePositive + counts.falsePositive
    ? counts.truePositive / (counts.truePositive + counts.falsePositive) : null;
  const f1 = precision === null || sensitivity === null || precision + sensitivity === 0
    ? null : 2 * precision * sensitivity / (precision + sensitivity);
  let ece = 0;
  const bins = Array.from({ length: calibrationBins }, (_, bin) => ({
    lower: bin / calibrationBins, upper: (bin + 1) / calibrationBins,
    count: 0, meanConfidence: 0, observedRate: 0
  }));
  for (let index = 0; index < total; index += 1) {
    const probability = probabilities[index];
    const binIndex = Math.min(calibrationBins - 1, Math.floor(probability * calibrationBins));
    bins[binIndex].count += 1;
    bins[binIndex].meanConfidence += probability;
    bins[binIndex].observedRate += labels[index];
  }
  for (const bin of bins) {
    if (!bin.count) continue;
    bin.meanConfidence /= bin.count;
    bin.observedRate /= bin.count;
    ece += (bin.count / total) * Math.abs(bin.meanConfidence - bin.observedRate);
  }
  return {
    sampleCount: total, positiveCount: counts.truePositive + counts.falseNegative,
    negativeCount: counts.trueNegative + counts.falsePositive,
    accuracy: (counts.truePositive + counts.trueNegative) / total,
    sensitivity, specificity, precision, f1, auroc: auc(labels, probabilities),
    brierScore: brier / total, negativeLogLikelihood: negativeLogLikelihood / total,
    expectedCalibrationError: ece, confusionMatrix: counts, calibrationBins: bins
  };
}
export function fitTemperatureScaling(logits, labels, {
  minimumTemperature = 0.5, maximumTemperature = 3, step = 0.05
} = {}) {
  if (!Array.isArray(logits) || logits.length !== labels.length || logits.length === 0) {
    throw new Error("Temperature calibration requires aligned validation logits and labels");
  }
  if (!(minimumTemperature > 0 && maximumTemperature >= minimumTemperature && step > 0)) {
    throw new Error("Invalid temperature search bounds");
  }
  let best = { temperature: 1, loss: Number.POSITIVE_INFINITY };
  for (let temperature = minimumTemperature; temperature <= maximumTemperature + 1e-9; temperature += step) {
    let loss = 0;
    for (let index = 0; index < logits.length; index += 1) {
      const probability = 1 / (1 + Math.exp(-Math.max(-35, Math.min(35, logits[index] / temperature))));
      const clipped = Math.min(1 - 1e-15, Math.max(1e-15, probability));
      loss -= labels[index] ? Math.log(clipped) : Math.log(1 - clipped);
    }
    loss /= logits.length;
    if (loss < best.loss) best = { temperature: Number(temperature.toFixed(4)), loss };
  }
  return { ...best, method: "temperature_scaling", fittedOn: "validation_only" };
}
function seededRandom(seed) {
  let state = seed >>> 0;
  return () => { state = (1664525 * state + 1013904223) >>> 0; return state / 0x1_0000_0000; };
}
function metricValue(labels, probabilities, metric) {
  return computeBinaryMetrics(labels, probabilities)[metric];
}
/** Paired nonparametric bootstrap CI for candidate-minus-baseline on identical held-out rows. */
export function pairedBootstrapLowerBound(candidateProbabilities, baselineProbabilities, labels, metric, {
  replicates = 1000, seed = 20261223, alpha = 0.05
} = {}) {
  assertBinaryArrays(labels, candidateProbabilities);
  assertBinaryArrays(labels, baselineProbabilities);
  if (replicates < 100 || !Number.isInteger(replicates)) throw new Error("At least 100 bootstrap replicates are required");
  const random = seededRandom(seed);
  const differences = [];
  for (let replicate = 0; replicate < replicates; replicate += 1) {
    const sampledLabels = [], sampledCandidate = [], sampledBaseline = [];
    for (let index = 0; index < labels.length; index += 1) {
      const selected = Math.floor(random() * labels.length);
      sampledLabels.push(labels[selected]);
      sampledCandidate.push(candidateProbabilities[selected]);
      sampledBaseline.push(baselineProbabilities[selected]);
    }
    const candidate = metricValue(sampledLabels, sampledCandidate, metric);
    const baseline = metricValue(sampledLabels, sampledBaseline, metric);
    if (candidate !== null && baseline !== null) differences.push(candidate - baseline);
  }
  if (differences.length < Math.max(100, replicates * 0.5)) throw new Error("Insufficient valid bootstrap replicates");
  differences.sort((left, right) => left - right);
  const index = Math.max(0, Math.min(differences.length - 1, Math.floor(alpha * differences.length)));
  return {
    metric,
    difference: metricValue(labels, candidateProbabilities, metric) - metricValue(labels, baselineProbabilities, metric),
    lowerBound: differences[index], alpha, replicates: differences.length,
    method: "paired_nonparametric_bootstrap"
  };
}
