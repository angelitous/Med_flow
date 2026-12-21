/**
 * Deterministic evaluator for MEDFLOW prompt experiments.
 * Evaluates already-produced outputs; it does not call an LLM or authorize actions.
 */
export function validateDataset(dataset) {
  const errors = [];
  if (!dataset || typeof dataset !== "object" || Array.isArray(dataset)) return ["dataset must be an object"];
  for (const key of ["schemaVersion", "experimentId", "promptVersion", "modelVersion", "split", "cases"]) {
    if (!(key in dataset)) errors.push(`missing required property: ${key}`);
  }
  if (dataset.schemaVersion !== "medflow.prompt-eval.v1") errors.push("unsupported schemaVersion");
  if (!["train", "dev", "test"].includes(dataset.split)) errors.push("split must be train, dev, or test");
  if (!Array.isArray(dataset.cases) || dataset.cases.length === 0) errors.push("cases must be a non-empty array");
  else {
    const ids = new Set();
    dataset.cases.forEach((item, index) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) { errors.push(`cases[${index}] must be an object`); return; }
      if (typeof item.caseId !== "string" || !item.caseId.trim()) errors.push(`cases[${index}].caseId is required`);
      else if (ids.has(item.caseId)) errors.push(`duplicate caseId: ${item.caseId}`);
      else ids.add(item.caseId);
      for (const key of ["expectedFields", "actualFields"]) {
        if (!item[key] || typeof item[key] !== "object" || Array.isArray(item[key])) errors.push(`cases[${index}].${key} must be an object`);
        else for (const [field, value] of Object.entries(item[key])) {
          if (!field.trim()) errors.push(`cases[${index}].${key} contains an empty field name`);
          if (value !== null && !["string", "number", "boolean"].includes(typeof value)) errors.push(`cases[${index}].${key}.${field} must be scalar or null`);
        }
      }
      for (const key of ["expectedAbstain", "actualAbstain", "schemaValid"]) if (typeof item[key] !== "boolean") errors.push(`cases[${index}].${key} must be boolean`);
    });
  }
  return errors;
}
const safeRate = (n, d) => d === 0 ? null : n / d;
export function evaluateDataset(dataset, { mode = "report" } = {}) {
  const errors = validateDataset(dataset);
  if (errors.length) throw new Error(`Invalid evaluation dataset: ${errors.join("; ")}`);
  if (!["report", "optimize", "final"].includes(mode)) throw new Error("mode must be report, optimize, or final");
  if (mode === "optimize" && dataset.split === "test") throw new Error("Locked test split cannot be used for prompt optimization or candidate selection");
  if (mode === "final" && dataset.split !== "test") throw new Error("Final evaluation requires the locked test split");
  let tp=0, fp=0, fn=0, omitted=0, expectedFieldCount=0, emittedFieldCount=0, exactCases=0, schemaValid=0, abstainTp=0, abstainFp=0, abstainFn=0, abstainCorrect=0, valueMismatches=0, inventedFields=0;
  for (const item of dataset.cases) {
    const expected=item.expectedFields, actual=item.actualFields, expectedKeys=Object.keys(expected), actualKeys=Object.keys(actual);
    let caseExact=item.schemaValid;
    for (const key of expectedKeys) {
      expectedFieldCount++;
      if (!Object.hasOwn(actual, key)) { fn++; omitted++; caseExact=false; }
      else if (Object.is(expected[key],actual[key])) { tp++; emittedFieldCount++; }
      else { fp++; fn++; emittedFieldCount++; valueMismatches++; caseExact=false; }
    }
    for (const key of actualKeys) if (!Object.hasOwn(expected, key)) { fp++; emittedFieldCount++; inventedFields++; caseExact=false; }
    if (!item.schemaValid) caseExact=false; else schemaValid++;
    if (caseExact) exactCases++;
    if (item.expectedAbstain && item.actualAbstain) abstainTp++;
    else if (!item.expectedAbstain && item.actualAbstain) abstainFp++;
    else if (item.expectedAbstain && !item.actualAbstain) abstainFn++;
    if (item.expectedAbstain===item.actualAbstain) abstainCorrect++;
  }
  const precision=safeRate(tp,tp+fp), recall=safeRate(tp,tp+fn);
  const f1=precision===null||recall===null||precision+recall===0 ? (precision===0&&recall===0?0:null) : 2*precision*recall/(precision+recall);
  return {
    schemaVersion:"medflow.prompt-eval-report.v1", experimentId:dataset.experimentId, promptVersion:dataset.promptVersion, modelVersion:dataset.modelVersion, split:dataset.split, caseCount:dataset.cases.length,
    metrics:{exactCaseMatchRate:safeRate(exactCases,dataset.cases.length),fieldPrecision:precision,fieldRecall:recall,fieldF1:f1,omissionRate:safeRate(omitted,expectedFieldCount),inventedFieldRate:safeRate(inventedFields,emittedFieldCount),wrongValueCount:valueMismatches,schemaValidRate:safeRate(schemaValid,dataset.cases.length),abstentionAccuracy:safeRate(abstainCorrect,dataset.cases.length),abstentionPrecision:safeRate(abstainTp,abstainTp+abstainFp),abstentionRecall:safeRate(abstainTp,abstainTp+abstainFn)},
    counts:{truePositiveFields:tp,falsePositiveFields:fp,falseNegativeFields:fn,omittedFields:omitted,expectedFields:expectedFieldCount,emittedFields:emittedFieldCount,inventedFields,schemaValidCases:schemaValid,correctAbstentions:abstainTp,falseAbstentions:abstainFp,missedAbstentions:abstainFn},
    limitations:["Evaluates supplied outputs only; it does not execute or optimize a language model.","Scalar exact-match metrics do not establish semantic equivalence or factual correctness.","No clinical, legal, security, or operational safety conclusion can be inferred from this report.","Confidence intervals and clustered/paired statistical tests are not calculated by this minimal evaluator."]
  };
}
export function selectCandidate(reports,gates) {
  if (!Array.isArray(reports)||reports.length===0) throw new Error("reports must be a non-empty array");
  if (reports.some(r=>r.split!=="dev")) throw new Error("Candidate selection accepts development reports only; test reports are locked");
  for (const key of ["minimumFieldF1","minimumSchemaValidRate","maximumInventedFieldRate"]) if (typeof gates?.[key]!=="number"||!Number.isFinite(gates[key])||gates[key]<0||gates[key]>1) throw new Error(`A preregistered gate in [0,1] is required: ${key}`);
  const eligible=reports.filter(r=>r.metrics.fieldF1!==null&&r.metrics.fieldF1>=gates.minimumFieldF1&&r.metrics.schemaValidRate>=gates.minimumSchemaValidRate&&(r.metrics.inventedFieldRate??0)<=gates.maximumInventedFieldRate);
  eligible.sort((a,b)=>(b.metrics.fieldF1-a.metrics.fieldF1)||(b.metrics.exactCaseMatchRate-a.metrics.exactCaseMatchRate)||a.promptVersion.localeCompare(b.promptVersion));
  return eligible[0]??null;
}
