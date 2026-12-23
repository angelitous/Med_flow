import { evaluateClinicalLearningEligibility } from "./eligibility.js";
import { projectDiagnosticEvidenceMaturity } from "./diagnostic-maturity-gate.js";

const IDENTIFIER_FEATURE = /(^|_)(patient|person|subject|member|medical_record|mrn|curp|name|address|phone|email|birth_date|date_of_birth|encounter|record|account|document|insurance|policy)_?(id|number|key|ref)?$/i;

const REQUIRED_PORTS = [
  "predictionRepository", "feedbackRepository", "adjudicationRepository",
  "authorizationRepository", "privacyAssessmentRepository", "diagnosticEvidenceRepository"
];

function requireMethod(port, method, label) {
  if (!port || typeof port[method] !== "function") {
    throw new TypeError(label + "." + method + " is required");
  }
}

function assertOpaqueReference(value, label) {
  if (typeof value !== "string" || !/^[A-Za-z0-9._:-]{1,200}$/.test(value)) {
    throw new TypeError(label + " must be an opaque, bounded reference");
  }
  return value;
}

function assertPage(page, label) {
  if (!page || !Array.isArray(page.items)) {
    throw new TypeError(label + " must return { items, nextCursor }");
  }
  if (page.nextCursor !== null && page.nextCursor !== undefined &&
      (typeof page.nextCursor !== "string" || page.nextCursor.length > 512)) {
    throw new TypeError(label + " returned an invalid cursor");
  }
  return page;
}

/**
 * Read-only anti-corruption layer between physician-governed clinical records and
 * the learning dataset builder. All repository methods are institution-owned ports.
 * This adapter never writes to a clinical record or treats a prediction as truth.
 */
export function createClinicalLearningSourceAdapter({
  predictionRepository,
  feedbackRepository,
  adjudicationRepository,
  authorizationRepository,
  privacyAssessmentRepository,
  diagnosticEvidenceRepository,
  featureProjection,
  derivePatientPartitionKey,
  snapshotAt = () => new Date().toISOString(),
  maxRecords = 10000,
  pageSize = 250
}) {
  const ports = {
    predictionRepository, feedbackRepository, adjudicationRepository,
    authorizationRepository, privacyAssessmentRepository, diagnosticEvidenceRepository
  };
  for (const name of REQUIRED_PORTS) {
    requireMethod(ports[name], "listForLearning", name);
  }
  requireMethod(diagnosticEvidenceRepository, "assessForLearning", "diagnosticEvidenceRepository");
  requireMethod(featureProjection, "project", "featureProjection");
  if (typeof derivePatientPartitionKey !== "function") {
    throw new TypeError("derivePatientPartitionKey is required");
  }
  if (!Number.isInteger(maxRecords) || maxRecords < 1 || maxRecords > 100000 ||
      !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 1000) {
    throw new RangeError("Invalid source adapter pagination limits");
  }

  async function collect(port, query) {
    const items = [];
    const seenCursors = new Set();
    let cursor = null;
    do {
      const page = assertPage(await port.listForLearning({
        ...query, cursor, limit: pageSize, readOnly: true
      }), "repository");
      items.push(...page.items);
      if (items.length > maxRecords) throw new RangeError("Clinical learning source exceeded maxRecords");
      cursor = page.nextCursor ?? null;
      if (cursor !== null) {
        if (seenCursors.has(cursor)) throw new Error("Repository pagination cursor repeated");
        seenCursors.add(cursor);
      }
    } while (cursor !== null);
    return items;
  }

  return Object.freeze({
    async collectEligibleRecords({ tenantRef, facilityRef, purpose = "research" } = {}) {
      if (!tenantRef || !facilityRef || purpose !== "research") {
        throw new TypeError("tenantRef, facilityRef and research purpose are required");
      }
      const at = snapshotAt();
      if (!Number.isFinite(Date.parse(at))) throw new TypeError("snapshotAt must return an ISO timestamp");
      const query = { tenantRef, facilityRef, purpose, snapshotAt: at };
      const predictions = await collect(predictionRepository, query);
      const records = [];
      const rejected = [];

      for (const prediction of predictions) {
        const predictionRef = assertOpaqueReference(prediction?.predictionRef, "predictionRef");
        const feedbackItems = await collect(feedbackRepository, {
          ...query, predictionRef, state: "finalized"
        });
        for (const feedback of feedbackItems) {
          if (feedback?.state !== "finalized" || feedback?.predictionRef !== predictionRef) continue;
          const outcomeRef = assertOpaqueReference(feedback.outcomeRef, "outcomeRef");
          const [adjudications, authorizations, privacyAssessments] = await Promise.all([
            collect(adjudicationRepository, { ...query, outcomeRef, status: "final" }),
            collect(authorizationRepository, { ...query, purpose, status: "approved" }),
            collect(privacyAssessmentRepository, { ...query, status: "approved" })
          ]);
          const adjudication = adjudications.find(item =>
            item?.outcomeRef === outcomeRef && item?.status === "final"
          );
          const authorization = authorizations.find(item => item?.subjectRef === prediction.subjectRef);
          const privacyAssessment = privacyAssessments.find(item =>
            item?.subjectRef === prediction.subjectRef
          );
          if (!adjudication || !authorization || !privacyAssessment) {
            rejected.push({ predictionRef, outcomeRef, reasons: ["missing_governed_evidence"] });
            continue;
          }

          let maturityAssessment;
          try {
            maturityAssessment = await diagnosticEvidenceRepository.assessForLearning({
              ...query, predictionRef, outcomeRef, snapshotAt: at, readOnly: true
            });
          } catch {
            rejected.push({
              predictionRef, outcomeRef,
              reasons: ["diagnostic_evidence_assessment_unavailable"]
            });
            continue;
          }
          const maturity = projectDiagnosticEvidenceMaturity(maturityAssessment, { snapshotAt: at });
          if (!maturity.eligible) {
            rejected.push({ predictionRef, outcomeRef, reasons: maturity.reasons });
            continue;
          }

          const projected = await featureProjection.project({
            prediction, feedback, snapshotAt: at, allowIdentifiers: false
          });
          if (!projected || typeof projected !== "object" || Array.isArray(projected) ||
              !projected.features || typeof projected.features !== "object" ||
              Array.isArray(projected.features) || Object.keys(projected.features).length === 0) {
            throw new TypeError("featureProjection.project must return a non-empty numeric feature object");
          }
          for (const [featureName, featureValue] of Object.entries(projected.features)) {
            if (IDENTIFIER_FEATURE.test(featureName)) {
              throw new TypeError("featureProjection returned a prohibited direct identifier-like feature");
            }
            if (!Number.isFinite(featureValue)) {
              throw new TypeError("featureProjection returned a non-numeric feature");
            }
          }
          const patientPartitionKey = await derivePatientPartitionKey({
            tenantRef, facilityRef, subjectRef: prediction.subjectRef
          });
          const record = {
            dataClass: "clinical",
            recordRef: assertOpaqueReference(outcomeRef, "outcomeRef"),
            tenantRef, facilityRef, patientPartitionKey,
            features: projected.features,
            label: adjudication.label,
            featuresAsOf: projected.featuresAsOf ?? prediction.featuresAsOf,
            predictionAt: prediction.predictionAt,
            outcomeObservedAt: feedback.outcomeObservedAt,
            learningEligibility: prediction.learningEligibility,
            dataUseAuthorization: authorization,
            privacyAssessment,
            diagnosticEvidenceMaturity: maturity.provenance,
            adjudication: {
              verdict: adjudication.verdict,
              referenceStandard: adjudication.referenceStandard,
              independentReviewer: adjudication.independentReviewer,
              adjudicationRef: adjudication.adjudicationRef,
              adjudicatedAt: adjudication.adjudicatedAt
            }
          };
          const eligibility = evaluateClinicalLearningEligibility(record, { snapshotAt: at });
          if (eligibility.eligible) records.push(record);
          else rejected.push({ predictionRef, outcomeRef, reasons: eligibility.reasons });
          if (records.length + rejected.length > maxRecords) {
            throw new RangeError("Clinical learning source exceeded maxRecords");
          }
        }
      }
      return Object.freeze({
        snapshotAt: at,
        tenantRef,
        facilityRef,
        purpose,
        recordCount: records.length,
        rejectedCount: rejected.length,
        records: Object.freeze(records),
        rejected: Object.freeze(rejected)
      });
    }
  });
}
