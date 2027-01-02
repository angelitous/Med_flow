import { computeBinaryMetrics } from "./metrics.js";

function sigmoid(value) {
  return 1 / (1 + Math.exp(-Math.max(-35, Math.min(35, value))));
}
function validateRows(rows, featureNames) {
  if (!Array.isArray(rows) || rows.length === 0) throw new Error("Training requires non-empty rows");
  for (const row of rows) {
    if (!Number.isInteger(row.label) || ![0, 1].includes(row.label)) throw new Error("Binary labels must be 0 or 1");
    for (const name of featureNames) if (!Number.isFinite(row.features?.[name])) throw new Error("Missing/non-finite feature: " + name);
  }
}
function fitScaler(rows, featureNames) {
  const mean = {}, standardDeviation = {};
  for (const name of featureNames) {
    mean[name] = rows.reduce((sum, row) => sum + row.features[name], 0) / rows.length;
    const variance = rows.reduce((sum, row) => sum + (row.features[name] - mean[name]) ** 2, 0) / rows.length;
    standardDeviation[name] = Math.sqrt(variance) || 1;
  }
  return { mean, standardDeviation };
}
function vectorFor(row, featureNames, scaler) {
  return featureNames.map(name => (row.features[name] - scaler.mean[name]) / scaler.standardDeviation[name]);
}
export function predictLogit(model, features) {
  if (!model || !Array.isArray(model.featureNames)) throw new Error("Invalid model artifact");
  let value = model.bias;
  for (let index = 0; index < model.featureNames.length; index += 1) {
    const name = model.featureNames[index];
    if (!Number.isFinite(features?.[name])) throw new Error("Missing model input feature: " + name);
    const normalized = (features[name] - model.scaler.mean[name]) / model.scaler.standardDeviation[name];
    value += model.weights[index] * normalized;
  }
  return value;
}
export function predictProbability(model, features) {
  return sigmoid(predictLogit(model, features) / (model.calibration?.temperature ?? 1));
}
export function predictRows(model, rows) {
  return rows.map(row => predictProbability(model, row.features));
}
export function evaluateModel(model, rows) {
  const probabilities = predictRows(model, rows);
  return { probabilities, metrics: computeBinaryMetrics(rows.map(row => row.label), probabilities) };
}
export function estimateDiagonalFisher(referenceModel, rows) {
  validateRows(rows, referenceModel.featureNames);
  const diagonal = new Array(referenceModel.featureNames.length + 1).fill(0);
  for (const row of rows) {
    const x = vectorFor(row, referenceModel.featureNames, referenceModel.scaler);
    const p = sigmoid(predictLogit(referenceModel, row.features));
    const variance = p * (1 - p);
    for (let index = 0; index < x.length; index += 1) diagonal[index] += variance * x[index] ** 2;
    diagonal[x.length] += variance;
  }
  return diagonal.map(value => value / rows.length);
}
/**
 * Transparent binary logistic reference learner. This is an engineering demonstrator,
 * not a clinically validated diagnostic model.
 */
export function trainBinaryLogisticRegression({
  rows, featureNames, epochs = 250, learningRate = 0.08, l2 = 0.001,
  initialModel = null, ewc = null, replayRows = []
}) {
  if (!Array.isArray(featureNames) || featureNames.length === 0) throw new Error("featureNames are required");
  if (!Number.isInteger(epochs) || epochs < 1 || epochs > 5000) throw new Error("epochs must be between 1 and 5000");
  if (!Number.isFinite(learningRate) || learningRate <= 0 || learningRate > 1) throw new Error("learningRate must be in (0,1]");
  if (!Number.isFinite(l2) || l2 < 0) throw new Error("l2 must be non-negative");
  validateRows(rows, featureNames);
  if (replayRows.length) validateRows(replayRows, featureNames);
  const combinedRows = [...rows, ...replayRows];
  if (initialModel && initialModel.featureNames.join("|") !== featureNames.join("|")) {
    throw new Error("Initial model feature schema does not match training dataset");
  }
  const scaler = initialModel?.scaler ?? fitScaler(rows, featureNames);
  const weights = initialModel ? [...initialModel.weights] : new Array(featureNames.length).fill(0);
  let bias = initialModel?.bias ?? 0;
  if (ewc && (!initialModel || ewc.referenceModel?.modelId !== initialModel.modelId ||
      !Number.isFinite(ewc.lambda) || ewc.lambda < 0 ||
      !Array.isArray(ewc.fisherDiagonal) || ewc.fisherDiagonal.length !== featureNames.length + 1)) {
    throw new Error("EWC requires a matching reference model, non-negative lambda and Fisher diagonal");
  }
  const referenceWeights = initialModel ? [...initialModel.weights, initialModel.bias] : null;
  const fisher = ewc?.fisherDiagonal ?? new Array(featureNames.length + 1).fill(0);

  for (let epoch = 0; epoch < epochs; epoch += 1) {
    const gradient = new Array(featureNames.length).fill(0);
    let biasGradient = 0;
    for (const row of combinedRows) {
      const x = vectorFor(row, featureNames, scaler);
      let logit = bias;
      for (let index = 0; index < weights.length; index += 1) logit += weights[index] * x[index];
      const error = sigmoid(logit) - row.label;
      for (let index = 0; index < weights.length; index += 1) gradient[index] += error * x[index];
      biasGradient += error;
    }
    const denominator = combinedRows.length;
    for (let index = 0; index < weights.length; index += 1) {
      gradient[index] = gradient[index] / denominator + l2 * weights[index];
      if (ewc) gradient[index] += ewc.lambda * fisher[index] * (weights[index] - referenceWeights[index]);
      weights[index] -= learningRate * gradient[index];
    }
    biasGradient /= denominator;
    if (ewc) biasGradient += ewc.lambda * fisher[featureNames.length] * (bias - referenceWeights[featureNames.length]);
    bias -= learningRate * biasGradient;
  }
  return Object.freeze({
    modelId: "clinical-logistic-reference", modelVersion: "0.1.0-candidate",
    algorithm: "binary-logistic-regression", featureNames: Object.freeze([...featureNames]),
    scaler: Object.freeze({ mean: Object.freeze({ ...scaler.mean }), standardDeviation: Object.freeze({ ...scaler.standardDeviation }) }),
    weights: Object.freeze(weights), bias,
    calibration: Object.freeze({ method: "none", temperature: 1 }),
    training: Object.freeze({
      algorithm: "full-batch-gradient-descent", epochs, learningRate, l2,
      replayExamples: replayRows.length, ewcEnabled: Boolean(ewc), ewcLambda: ewc?.lambda ?? 0
    })
  });
}
