import { HEALTH_SYSTEM_MODEL_VERSION, INSTITUTION_RESOURCE_SCOPES, MUNICIPALITIES, JURISDICTIONS, SEED_FACILITIES } from "./reference.js";
import { buildHealthSystemRegistry } from "./normalization.js";

const clone = value => structuredClone(value);
const PREFIX = "/api/health-system";

function response(kind, data, status = 200) {
  return { status, body: { kind, version: HEALTH_SYSTEM_MODEL_VERSION, classification: "PUBLIC_SOURCE_REGISTRY", data } };
}

export function createHealthSystemService(options = {}) {
  const registry = options.registry || buildHealthSystemRegistry({
    seedFacilities: options.seedFacilities || SEED_FACILITIES,
    cluesRows: options.cluesRows || [],
    seseqRows: options.seseqRows || [],
    iterRows: options.iterRows || [],
    areaAssignments: options.areaAssignments || [],
    capacityObservations: options.capacityObservations || [],
    referralRelationships: options.referralRelationships || []
  });

  function overview() {
    return {
      state: "Querétaro", entityCode: "22",
      municipalityCount: MUNICIPALITIES.length,
      jurisdictionCount: JURISDICTIONS.length,
      censusPopulation2020: registry.referencePopulation.totalPopulation,
      facilityRecords: registry.establishments.length,
      seedFacilityRecords: registry.reconciliation.seedFacilityCount,
      cluesRecordsImported: registry.reconciliation.cluesCount,
      seseqDirectoryRecordsImported: registry.reconciliation.seseqDirectoryCount,
      localityRecordsImported: registry.localities.length,
      officialCatchmentAssignments: registry.areaAssignments.filter(item => item.assignmentMethod === "OFFICIAL_ASSIGNMENT").length,
      documentedReferralAssignments: registry.areaAssignments.filter(item => item.assignmentMethod === "DOCUMENTED_REFERRAL").length,
      estimatedCatchmentAssignments: registry.areaAssignments.filter(item => item.assignmentMethod === "GEOSPATIAL_ESTIMATE").length,
      cluesSnapshotImported: registry.reconciliation.cluesSnapshotImported,
      completeStateCatalogVerified: registry.reconciliation.completeStateCatalogVerified,
      completeness: registry.reconciliation.completenessStatus,
      capacityCalibration: "NOT_CALIBRATED",
      populationAssociation: "NOT_ESTABLISHED_UNLESS_SOURCE_ASSIGNMENT_IMPORTED",
      institutionSeparation: ["SESEQ", "IMSS", "ISSSTE", "IMSS_BIENESTAR", "CRUZ_ROJA", "DIF", "OTHER_UNRESOLVED"],
      limitations: [
        "La población municipal no equivale a población adscrita a un centro.",
        "Los universos institucionales pueden solaparse.",
        "Los servicios y horarios publicados no prueban disponibilidad efectiva por turno.",
        "La capacidad no documentada permanece null."
      ]
    };
  }

  function handle(method, pathname) {
    const requestUrl = new URL(pathname, "http://health-system.local");
    const path = requestUrl.pathname;
    if (method !== "GET") return null;
    if (path === PREFIX + "/overview") return response("health-system-overview", overview());
    if (path === PREFIX + "/municipalities") return response("health-system-municipalities", clone(registry.municipalities));
    if (path === PREFIX + "/jurisdictions") return response("health-system-jurisdictions", clone(registry.jurisdictions));
    if (path === PREFIX + "/facilities") {
      const institution = requestUrl.searchParams.get("institution");
      const municipalityCode = requestUrl.searchParams.get("municipalityCode");
      const facilityType = requestUrl.searchParams.get("facilityType");
      const jurisdictionId = requestUrl.searchParams.get("jurisdictionId");
      const items = registry.establishments.filter(item => {
        if (institution && item.institution !== institution) return false;
        if (municipalityCode && item.municipalityCode !== municipalityCode.padStart(3, "0")) return false;
        if (facilityType && item.facilityType !== facilityType) return false;
        if (jurisdictionId && item.jurisdictionId !== jurisdictionId) return false;
        return true;
      });
      return response("health-system-facilities", clone(items));
    }
    if (path === PREFIX + "/catchments") return response("health-system-catchments", clone(registry.catchments));
    if (path === PREFIX + "/infrastructure-observations") return response("health-system-infrastructure-observations", clone(registry.infrastructureObservations));
    if (path === PREFIX + "/referrals") return response("health-system-referrals", clone(registry.referrals));
    if (path === PREFIX + "/localities") return response("health-system-localities", clone(registry.localities));
    if (path === PREFIX + "/resources") return response("health-system-resource-scopes", clone(INSTITUTION_RESOURCE_SCOPES));
    if (path === PREFIX + "/reconciliation") return response("health-system-reconciliation", clone(registry.reconciliation));
    if (path.startsWith(PREFIX + "/facilities/")) {
      const clues = decodeURIComponent(path.slice((PREFIX + "/facilities/").length)).toUpperCase();
      const item = registry.establishments.find(facility => facility.clues === clues || facility.id === clues);
      if (!item) return { status: 404, body: { error: { code: "FACILITY_NOT_FOUND", message: "Establecimiento no encontrado en el padrón cargado." } } };
      return response("health-system-facility", clone(item));
    }
    if (path.startsWith(PREFIX + "/")) return { status: 404, body: { error: { code: "NOT_FOUND", message: "Ruta del sistema sanitario no encontrada." } } };
    return null;
  }

  return { handle, getOverview: overview, getRegistry: () => clone(registry) };
}
