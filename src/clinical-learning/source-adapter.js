import { createHash } from "node:crypto";
import { evaluateClinicalLearningEligibility } from "./eligibility.js";
import { projectDiagnosticEvidenceMaturity } from "./diagnostic-maturity-gate.js";

const OPAQUE_REF = /^[a-z][a-z0-9_-]{1,31}:[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/i;
const HMAC_PATIENT_KEY = /^hmac-sha256:[a-f0-9]{64}$/;
const SAFE_FEATURE_NAME = /^[a-z][a-z0-9_]{0,63}$/;
const IDENTIFIER_FEATURE = /(^|_)(patient|person|subject|member|medical_record|mrn|curp|nss|name|address|phone|email|birth_date|date_of_birth|encounter|record|account|document|insurance|policy)_?(id|number|key|ref)?$/i;

const REQUIRED_PORTS = [
  "predictionRepository", "feedbackRepository", "adjudicationRepository",
  "authorizationRepository", "privacyAssessmentRepository"
];

function requireMethod(port, method, label) {
  if (!port || typeof port[method] !== "function") {
    throw new TypeError(label + "." + method + " is required");
  }
}

function assertOpaqueReference(value, label) {
  if (typeof value !== "string" || !OPAQUE_REF.test(value)) {
    throw new TypeError(label + " must be a namespaced opaque reference");
  }
  return value;
}

function hashReference(value) {
  return createHash("sha256").update(String(value)).digest("hex");
}

function normalizeSourceManifestRefs(...sources) {
  const refs = sources.flatMap(source => Array.isArray(source) ? source : []);
  if (refs.some(ref => typeof ref !== "string" || !OPAQUE_REF.test(ref))) {
    throw new TypeError("source manifest references must be namespaced opaque references");
  }
  return [...new Set(refs)].sort();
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

function projectAuthorization(value) {
  return Object.freeze({
    status: value.status,
    purpose: value.purpose,
    authorizationRef: assertOpaqueReference(value.authorizationRef, "authorizationRef"),
    validFrom: value.validFrom,
    validUntil: value.validUntil,
    revokedAt: value.revokedAt ?? null
  });
}

function projectPrivacyAssessment(value) {
  return Object.freeze({
    status: value.status,
    assessmentRef: assertOpaqueReference(value.assessmentRef, "assessmentRef"),
    expiresAt: value.expiresAt
  });
}

/**
 * Read-only anti-corruption layer between physician-governed clinical records and
 * the learning dataset builder. All repository methods are institution-owned ports.
 * This adapter never writes to a clinical record or treats a prediction as truth.
 * Rejected references are hashed; raw source payloads are never returned.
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
  for (const name of REQUIRED_PORTS) requireMethod(ports[name], "listForLearning", name);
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
      assertOpaqueReference(tenantRef, "tenantRef");
      assertOpaqueReference(facilityRef, "facilityRef");
      if (purpose !== "research") throw new TypeError("research purpose is required");
      const at = snapshotAt();
      if (typeof at !== "string" || !/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(at) ||
          !Number.isFinite(Date.parse(at))) {
        throw new TypeError("snapshotAt must return an ISO timestamp with timezone");
      }
      const query = { tenantRef, facilityRef, purpose, snapshotAt: at };
      const predictions = await collect(predictionRepository, query);
      const records = [];
      const rejected = [];
      const allSourceManifestRefs = new Set();

      const reject = (predictionRef, outcomeRef, reasons) => rejected.push({
        predictionRefHash: predictionRef ? hashReference(predictionRef) : null,
        outcomeRefHash: outcomeRef ? hashReference(outcomeRef) : null,
        reasons: [...new Set(reasons)].sort()
      });

      for (const prediction of predictions) {
        const predictionRef = assertOpaqueReference(prediction?.predictionRef, "predictionRef");
        const subjectRef = assertOpaqueReference(prediction?.subjectRef, "subjectRef");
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
          const authorization = authorizations.find(item => item?.subjectRef === subjectRef);
          const privacyAssessment = privacyAssessments.find(item => item?.subjectRef === subjectRef);
          if (!adjudication || !authorization || !privacyAssessment) {
            reject(predictionRef, outcomeRef, ["missing_governed_evidence"]);
            continue;
          }

          const patientPartitionKey = await derivePatientPartitionKey({
            tenantRef, facilityRef, subjectRef
          });
          if (typeof patientPartitionKey !== "string" || !HMAC_PATIENT_KEY.test(patientPartitionKey)) {
            reject(predictionRef, outcomeRef, ["invalid_patient_partition_key"]);
            continue;
          }

          let maturityAssessment;
          try {
            maturityAssessment = await diagnosticEvidenceRepository.assessForLearning({
              ...query, predictionRef, outcomeRef, subjectPartitionKey: patientPartitionKey, snapshotAt: at, readOnly: true
            });
          } catch {
            reject(predictionRef, outcomeRef, ["diagnostic_evidence_assessment_unavailable"]);
            continue;
          }
          const maturity = projectDiagnosticEvidenceMaturity(maturityAssessment, {
            snapshotAt: at, expectedSubjectPartitionKey: patientPartitionKey
          });
          if (!maturity.eligible) {
            reject(predictionRef, outcomeRef, maturity.reasons);
            continue;
          }

          const referenceLabel = adjudication.referenceLabel;
          if (!Number.isInteger(referenceLabel) || ![0, 1].includes(referenceLabel) ||
              (adjudication.label !== undefined && adjudication.label !== referenceLabel)) {
            reject(predictionRef, outcomeRef, ["adjudicated_reference_label_invalid_or_conflicting"]);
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
            if (!SAFE_FEATURE_NAME.test(featureName)) {
              throw new TypeError("featureProjection returned an invalid feature name");
            }
            if (IDENTIFIER_FEATURE.test(featureName)) {
              throw new TypeError("featureProjection returned a prohibited direct identifier-like feature");
            }
            if (!Number.isFinite(featureValue)) {
              throw new TypeError("featureProjection returned a non-numeric feature");
            }
          }

          const sourceManifestRefs = normalizeSourceManifestRefs(
            prediction.sourceManifestRefs,
            feedback.sourceManifestRefs,
            adjudication.sourceManifestRefs,
            authorization.sourceManifestRefs,
            privacyAssessment.sourceManifestRefs,
            projected.sourceManifestRefs
          );
          if (sourceManifestRefs.length === 0) {
            reject(predictionRef, outcomeRef, ["source_manifest_provenance_missing"]);
            continue;
          }
          for (const ref of sourceManifestRefs) allSourceManifestRefs.add(ref);

          const record = {
            dataClass: "clinical",
            recordRef: outcomeRef,
            tenantRef,
            facilityRef,
            patientPartitionKey,
            sourceManifestRefs,
            features: projected.features,
            label: referenceLabel,
            featuresAsOf: projected.featuresAsOf ?? prediction.featuresAsOf,
            predictionAt: prediction.predictionAt,
            outcomeObservedAt: feedback.outcomeObservedAt,
            learningEligibility: {
              status: prediction.learningEligibility?.status,
              useType: prediction.learningEligibility?.useType
            },
            dataUseAuthorization: projectAuthorization(authorization),
            privacyAssessment: projectPrivacyAssessment(privacyAssessment),
            diagnosticEvidenceMaturity: maturity.provenance,
            adjudication: {
              verdict: adjudication.verdict,
              referenceStandard: adjudication.referenceStandard,
              independentReviewer: adjudication.independentReviewer,
              adjudicationRef: assertOpaqueReference(adjudication.adjudicationRef, "adjudicationRef"),
              referenceLabel,
              adjudicatedAt: adjudication.adjudicatedAt
            }
          };
          const eligibility = evaluateClinicalLearningEligibility(record, { snapshotAt: at });
          if (eligibility.eligible) records.push(record);
          else reject(predictionRef, outcomeRef, eligibility.reasons);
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
        sourceManifestRefs: Object.freeze([...allSourceManifestRefs].sort()),
        recordCount: records.length,
        rejectedCount: rejected.length,
        records: Object.freeze(records),
        rejected: Object.freeze(rejected)
      });
    }
  });
}
