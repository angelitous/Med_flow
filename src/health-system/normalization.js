import { MUNICIPALITIES, JURISDICTIONS, QUERETARO_ENTITY_CODE, SEED_FACILITIES } from "./reference.js";

const clean = value => {
  const result = String(value ?? "").trim();
  return result === "" ? null : result;
};
const headerKey = value => String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const aliases = (row, names) => {
  const lookup = new Map(Object.entries(row || {}).map(([key, value]) => [headerKey(key), value]));
  for (const name of names) {
    const value = clean(lookup.get(headerKey(name)));
    if (value !== null) return value;
  }
  return null;
};
const intOrNull = value => {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(String(value).replace(/[, ]/g, ""));
  return Number.isSafeInteger(number) ? number : null;
};
const decimalOrNull = value => {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(String(value).replace(",", "."));
  return Number.isFinite(number) ? number : null;
};
const coordinateOrNull = value => {
  const decimal = decimalOrNull(value);
  if (decimal !== null) return decimal;
  const raw = clean(value);
  if (!raw) return null;
  const match = raw.match(/^(-?\d+(?:\.\d+)?)\s*[°º]\s*(\d+(?:\.\d+)?)\s*['’′]\s*(\d+(?:\.\d+)?)(?:\s*["”″])?\s*([NSEWO])?$/i);
  if (!match) return null;
  const degrees = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if (!Number.isFinite(degrees) || !Number.isFinite(minutes) || !Number.isFinite(seconds) || minutes >= 60 || seconds >= 60) return null;
  const hemisphere = (match[4] || "").toUpperCase();
  const sign = hemisphere === "W" || hemisphere === "O" || hemisphere === "S" || degrees < 0 ? -1 : 1;
  return sign * (Math.abs(degrees) + minutes / 60 + seconds / 3600);
};
const municipalityCode = value => {
  if (value === null) return null;
  const digits = String(value).replace(/\D/g, "");
  return digits ? digits.padStart(3, "0").slice(-3) : null;
};
const booleanOrNull = value => {
  const key = headerKey(value);
  if (["si", "yes", "true", "1", "activo", "disponible"].includes(key)) return true;
  if (["no", "false", "0", "inactivo", "nodisponible"].includes(key)) return false;
  return null;
};
const institutionCode = value => {
  const key = headerKey(value);
  if (key.includes("imssbienestar")) return "IMSS_BIENESTAR";
  if (key.includes("imss")) return "IMSS";
  if (key.includes("issste")) return "ISSSTE";
  if (key.includes("seseq") || key.includes("serviciosdesalud") || key === "ssa") return "SESEQ";
  if (key.includes("cruzroja")) return "CRUZ_ROJA";
  if (key.includes("dif")) return "DIF";
  return key ? "OTHER_UNRESOLVED" : null;
};
const facilityType = value => {
  const key = headerKey(value);
  if (key.includes("hospital")) return "HOSPITAL";
  if (key.includes("cessa")) return "CESSA";
  if (key.includes("unidadmedicinafamiliar") || key === "umf") return "FAMILY_MEDICINE_UNIT";
  if (key.includes("centrodesalud")) return "HEALTH_CENTER";
  if (key.includes("movil")) return "MOBILE_UNIT";
  if (key.includes("unidadmedica")) return "MEDICAL_UNIT";
  return key ? "OTHER" : "UNKNOWN";
};

export function parseDelimitedText(input, delimiter) {
  if (typeof input !== "string") throw new TypeError("El contenido tabular debe ser texto.");
  const text = input.replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/, 1)[0] || "";
  const selected = delimiter || [",", ";", "\t"].map(char => ({
    char, count: [...first].filter(item => item === char).length
  })).sort((a, b) => b.count - a.count)[0].char;
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else quoted = !quoted;
    } else if (char === selected && !quoted) {
      row.push(field);
      field = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field);
      if (row.some(value => value.trim() !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  row.push(field);
  if (row.some(value => value.trim() !== "")) rows.push(row);
  if (rows.length < 2) return [];
  const headers = rows[0].map(value => value.trim());
  return rows.slice(1).map(values => Object.fromEntries(headers.map((key, index) => [key, values[index] ?? ""])));
}

function isQueretaro(row) {
  const code = aliases(row, ["CLAVE DE ENTIDAD", "CLAVE_ENTIDAD", "CVE_ENT", "CVE_ENTIDAD", "ENTIDAD"]);
  if (code !== null) {
    const digits = code.replace(/\D/g, "");
    if (digits !== "") return digits === QUERETARO_ENTITY_CODE;
  }
  return headerKey(aliases(row, ["NOMBRE DE LA ENTIDAD", "ENTIDAD", "NOM_ENT", "NOMBRE_ENTIDAD", "ENTIDAD_FEDERATIVA"]) || "").includes("queretaro");
}

export function normalizeCluesRows(rows, options = {}) {
  if (!Array.isArray(rows)) throw new TypeError("CLUES rows debe ser arreglo.");
  const source = { sourceId: options.sourceId || "DGIS_CLUES", url: options.sourceUrl || "https://www.dgis.salud.gob.mx/contenidos/intercambio/clues_gobmx.html", retrievedOn: options.retrievedOn || new Date().toISOString().slice(0, 10) };
  const result = rows.filter(isQueretaro).map(row => {
    const clues = aliases(row, ["CLUES", "CLAVE_CLUES", "CLAVE_UNICA"]);
    if (!clues) return null;
    const typeRaw = aliases(row, ["NOMBRE DEL TIPO DE ESTABLECIMIENTO", "NOMBRE_TIPO_ESTABLECIMIENTO", "NOMBRE_TIPOLOGIA", "DESCRIPCION_TIPO_ESTABLECIMIENTO", "TIPOLOGIA", "TIPO_UNIDAD", "TIPO_ESTABLECIMIENTO"]);
    return {
      id: clues.toUpperCase(), clues: clues.toUpperCase(),
      name: aliases(row, ["NOMBRE DEL ESTABLECIMIENTO", "NOMBRE_ESTABLECIMIENTO", "NOMBRE DE LA UNIDAD", "NOM_ESTAB", "NOM_UNIDAD", "NOMBRE_UNIDAD", "ESTABLECIMIENTO"]),
      institution: institutionCode(aliases(row, ["NOMBRE DE LA INSTITUCION", "NOMBRE_INSTITUCION", "INSTITUCION_NOMBRE", "INSTITUCION", "CLAVE_INSTITUCION"])),
      institutionRaw: aliases(row, ["NOMBRE DE LA INSTITUCION", "INSTITUCION", "NOMBRE_INSTITUCION", "INSTITUCION_NOMBRE", "CLAVE_INSTITUCION"]),
      municipalityCode: municipalityCode(aliases(row, ["CLAVE DE MUNICIPIO", "CLAVE_MUNICIPIO", "MUN", "CVE_MUN"])),
      municipality: aliases(row, ["NOM_MUN", "MUNICIPIO", "NOMBRE_MUNICIPIO"]),
      localityCode: aliases(row, ["CLAVE DE LOCALIDAD", "CLAVE_LOCALIDAD", "LOC", "CVE_LOC"]),
      locality: aliases(row, ["NOM_LOC", "LOCALIDAD", "NOMBRE_LOCALIDAD"]),
      address: aliases(row, ["DOMICILIO", "DIRECCION", "VIALIDAD", "CALLE"]),
      postalCode: aliases(row, ["CODIGO_POSTAL", "CP", "COD_POSTAL"]),
      latitude: coordinateOrNull(aliases(row, ["LAT_DECIMAL", "LATITUD", "LATITUDE", "LAT"])),
      longitude: coordinateOrNull(aliases(row, ["LONGITUD", "LONGITUDE", "LON", "LONG"])),
      rawFacilityType: typeRaw,
      facilityType: facilityType(typeRaw),
      levelOfCare: aliases(row, ["NIVEL_ATENCION", "NIVEL_DE_ATENCION", "NIVEL"]),
      operatingStatusRaw: aliases(row, ["ESTATUS_FUNCIONAL", "ESTATUS_DE_OPERACION", "ESTATUS_OPERACION", "ESTATUS", "STATUS", "SITUACION"]),
      sources: [source], services: null, schedule: null, capacity: null,
      populationAssociation: { status: "NOT_ASSIGNED", assignedResidents: null, method: null }
    };
  }).filter(Boolean);
  const seen = new Set();
  for (const item of result) {
    if (seen.has(item.clues)) throw new Error("CLUES duplicada: " + item.clues);
    seen.add(item.clues);
  }
  return result;
}

export function normalizeSeseqRows(rows, options = {}) {
  if (!Array.isArray(rows)) throw new TypeError("SESEQ rows debe ser arreglo.");
  const source = { sourceId: options.sourceId || "SESEQ_PRIMARY_CARE_DIRECTORY", url: options.sourceUrl || "https://www.seseq.gob.mx/dir_unidades", retrievedOn: options.retrievedOn || new Date().toISOString().slice(0, 10) };
  const result = rows.map(row => {
    const clues = aliases(row, ["CLUES", "CLAVE_CLUES"]);
    if (!clues) return null;
    return {
      id: clues.toUpperCase(), clues: clues.toUpperCase(),
      name: aliases(row, ["NOMBRE_ESTABLECIMIENTO", "NOMBRE_UNIDAD", "ESTABLECIMIENTO"]),
      institution: "SESEQ",
      municipality: aliases(row, ["MUNICIPIO", "NOMBRE_MUNICIPIO"]),
      jurisdictionNumber: intOrNull(aliases(row, ["JURISDICCION", "NUMERO_JURISDICCION"])),
      address: aliases(row, ["DIRECCION", "DOMICILIO"]),
      schedule: {
        days: aliases(row, ["DIAS_DE_ATENCION", "DIAS_ATENCION"]),
        hours: aliases(row, ["HORARIOS_DE_ATENCION", "HORARIO_ATENCION", "HORARIO"])
      },
      services: {
        generalMedicine: booleanOrNull(aliases(row, ["C_MEDICA_GENERAL", "CONSULTA_MEDICA_GENERAL", "MEDICINA_GENERAL"])),
        dentistry: booleanOrNull(aliases(row, ["C_ODONTOLOGICA", "C_DE_ODONTOLOGICA", "CONSULTA_ODONTOLOGICA", "ODONTOLOGIA"])),
        nutrition: booleanOrNull(aliases(row, ["C_NUTRICION", "C_DE_NUTRICION", "CONSULTA_NUTRICION", "NUTRICION"])),
        psychology: booleanOrNull(aliases(row, ["C_PSICOLOGIA", "C_DE_PSICOLOGIA", "CONSULTA_PSICOLOGIA", "PSICOLOGIA"])),
        obstetricUltrasound: booleanOrNull(aliases(row, ["ULTRASONIDO_OBSTETRICO"])),
        vaccination: booleanOrNull(aliases(row, ["SERVICIO_VACUNACION", "S_VACUNACION", "VACUNACION"])),
        xray: booleanOrNull(aliases(row, ["RAYOS_X", "RADIOLOGIA"])),
        laboratorySampling: booleanOrNull(aliases(row, ["TOMA_MUESTRAS_LAB", "TOMA_DE_MUESTRAS_LAB", "TOMA_DE_MUESTRAS_LABORATORIO", "LABORATORIO"])),
        telemedicine: booleanOrNull(aliases(row, ["TELEMEDICINA"])),
        specialtyConsultation: booleanOrNull(aliases(row, ["CONSULTA_ESPECIALIDAD", "C_ESPECIALIDAD", "C_DE_ESPECIALIDAD"])),
        traditionalMedicine: booleanOrNull(aliases(row, ["MEDICINA_TRADICIONAL"]))
      },
      sources: [source]
    };
  }).filter(Boolean);
  const seen = new Set();
  for (const item of result) {
    if (seen.has(item.clues)) throw new Error("CLUES duplicada en directorio SESEQ: " + item.clues);
    seen.add(item.clues);
  }
  return result;
}

export function normalizeIterRows(rows, options = {}) {
  if (!Array.isArray(rows)) throw new TypeError("ITER rows debe ser arreglo.");
  const source = { sourceId: options.sourceId || "INEGI_CPV2020_ITER", url: options.sourceUrl || "https://www.inegi.org.mx/programas/ccpv/2020/#Datos_abiertos", retrievedOn: options.retrievedOn || new Date().toISOString().slice(0, 10) };
  return rows.filter(isQueretaro).map(row => {
    const municipality = municipalityCode(aliases(row, ["CLAVE DE MUNICIPIO", "CLAVE_MUNICIPIO", "MUN", "CVE_MUN"]));
    const locality = aliases(row, ["CLAVE DE LOCALIDAD", "CLAVE_LOCALIDAD", "LOC", "CVE_LOC"]);
    return {
      entityCode: QUERETARO_ENTITY_CODE,
      municipalityCode: municipality,
      municipality: aliases(row, ["NOM_MUN", "MUNICIPIO"]),
      localityCode: locality ? locality.padStart(4, "0") : null,
      locality: aliases(row, ["NOM_LOC", "LOCALIDAD"]),
      localityType: locality === "9998" ? "ONE_DWELLING_LOCALITIES_AGGREGATE" : locality === "9999" ? "TWO_DWELLING_LOCALITIES_AGGREGATE" : "LOCALITY",
      assignableToFacility: locality !== "9998" && locality !== "9999",
      populationTotal: intOrNull(aliases(row, ["POBTOT", "POBLACION_TOTAL", "POBLACION"])),
      populationMale: intOrNull(aliases(row, ["POBMAS", "POBLACION_MASCULINA", "HOMBRES"])),
      populationFemale: intOrNull(aliases(row, ["POBFEM", "POBLACION_FEMENINA", "MUJERES"])),
      ageStructure: {
        age0To14: intOrNull(aliases(row, ["POB0_14"])),
        age15To64: intOrNull(aliases(row, ["POB15_64"])),
        age65Plus: intOrNull(aliases(row, ["POB65_MAS"])),
        age60Plus: intOrNull(aliases(row, ["P_60YMAS"])),
        age60PlusFemale: intOrNull(aliases(row, ["P_60YMAS_F"])),
        age60PlusMale: intOrNull(aliases(row, ["P_60YMAS_M"])),
        age0To2: intOrNull(aliases(row, ["P_0A2"])),
        age0To2Female: intOrNull(aliases(row, ["P_0A2_F"])),
        age0To2Male: intOrNull(aliases(row, ["P_0A2_M"])),
        age18To24: intOrNull(aliases(row, ["P_18A24"])),
        age18To24Female: intOrNull(aliases(row, ["P_18A24_F"])),
        age18To24Male: intOrNull(aliases(row, ["P_18A24_M"]))
      },
      healthAffiliation: {
        affiliatedTotal: intOrNull(aliases(row, ["PDER_SS"])),
        notAffiliated: intOrNull(aliases(row, ["PSINDER"])),
        imss: intOrNull(aliases(row, ["PDER_IMSS"])),
        issste: intOrNull(aliases(row, ["PDER_ISTE"])),
        isssteState: intOrNull(aliases(row, ["PDER_ISTEE"])),
        insabi: intOrNull(aliases(row, ["PDER_SEGP"])),
        imssBienestar: intOrNull(aliases(row, ["PDER_IMSSB"])),
        pemexDefenseMarina: intOrNull(aliases(row, ["PAFIL_PDOM"])),
        privateInstitution: intOrNull(aliases(row, ["PAFIL_IPRIV", "PAFIL_IPRI"])),
        otherInstitution: intOrNull(aliases(row, ["PAFIL_OTRA", "PAFIL_OTRAI"]))
      },
      latitude: coordinateOrNull(aliases(row, ["LAT_DECIMAL", "LATITUD", "LATITUDE", "LAT"])),
      longitude: coordinateOrNull(aliases(row, ["LON_DECIMAL", "LONGITUD", "LONGITUDE", "LON", "LONG"])),
      source
    };
  }).filter(item => item.municipalityCode && item.localityCode && item.localityCode !== "0000" && Number.isInteger(item.populationTotal));
}

const normalizeText = value => headerKey(value);
export function mergeFacilitySources(cluesFacilities = [], seseqFacilities = []) {
  const cluesMap = new Map(cluesFacilities.map(item => [item.clues, item]));
  const seseqMap = new Map(seseqFacilities.map(item => [item.clues, item]));
  const ids = new Set([...cluesMap.keys(), ...seseqMap.keys()]);
  const establishments = [];
  const conflicts = [];
  for (const id of [...ids].sort()) {
    const clues = cluesMap.get(id);
    const seseq = seseqMap.get(id);
    if (clues && seseq) {
      for (const field of ["name", "municipality"]) {
        if (clues[field] && seseq[field] && normalizeText(clues[field]) !== normalizeText(seseq[field])) {
          conflicts.push({ clues: id, field, catalogValue: clues[field], directoryValue: seseq[field] });
        }
      }
    }
    establishments.push({
      ...(clues || {}), ...(seseq || {}),
      id, clues: id,
      sources: [...(clues?.sources || []), ...(seseq?.sources || [])],
      name: seseq?.name || clues?.name || null,
      municipality: seseq?.municipality || clues?.municipality || null,
      services: seseq?.services || clues?.services || null,
      schedule: seseq?.schedule || clues?.schedule || null,
      normalizationStatus: clues && seseq ? "MATCHED_BY_CLUES" : clues ? "CLUES_ONLY" : "SESEQ_DIRECTORY_ONLY"
    });
  }
  return {
    establishments,
    reconciliation: {
      cluesCount: cluesFacilities.length, seseqDirectoryCount: seseqFacilities.length,
      matchedCount: establishments.filter(item => item.normalizationStatus === "MATCHED_BY_CLUES").length,
      cluesOnlyCount: establishments.filter(item => item.normalizationStatus === "CLUES_ONLY").length,
      seseqOnlyCount: establishments.filter(item => item.normalizationStatus === "SESEQ_DIRECTORY_ONLY").length,
      conflictCount: conflicts.length, conflicts
    }
  };
}

export function normalizeAreaAssignments(assignments, localities, establishments = null) {
  if (!Array.isArray(assignments)) throw new TypeError("Asignaciones debe ser arreglo.");
  const lookup = new Map(localities.map(item => [item.municipalityCode + ":" + item.localityCode, item]));
  const facilityMap = establishments ? new Map(establishments.map(item => [item.clues, item])) : null;
  const official = new Set();
  return assignments.map((item, index) => {
    const clues = clean(item.clues)?.toUpperCase();
    const mun = municipalityCode(clean(item.municipalityCode));
    const loc = clean(item.localityCode)?.padStart(4, "0");
    const method = clean(item.assignmentMethod);
    if (!clues || !mun || !loc || !method || !clean(item.sourceUrl) || !clean(item.sourceName)) {
      throw new Error("Asignación territorial incompleta en fila " + (index + 1));
    }
    if (facilityMap && !facilityMap.has(clues)) throw new Error("CLUES no existe en el padrón importado: " + clues);
    const facility = facilityMap?.get(clues);
    const assignmentInstitution = item.institution || facility?.institution || "SESEQ";
    if (facility?.institution && facility.institution !== assignmentInstitution) throw new Error("La institución de la adscripción no coincide con el establecimiento: " + clues);
    if (method === "GEOSPATIAL_ESTIMATE" && !clean(item.methodDetails)) throw new Error("Toda asignación geoespacial requiere methodDetails.");
    const key = mun + ":" + loc;
    const locality = lookup.get(key);
    if (!locality) throw new Error("Localidad no encontrada en ITER: " + key);
    if (locality.assignableToFacility === false || locality.localityType !== "LOCALITY") throw new Error("Los acumulados ITER 9998/9999 no pueden asignarse a centros: " + key);
    if (!["OFFICIAL_ASSIGNMENT", "DOCUMENTED_REFERRAL", "GEOSPATIAL_ESTIMATE"].includes(method)) throw new Error("Método de asignación inválido: " + method);
    if (method === "OFFICIAL_ASSIGNMENT") {
      const uniqueKey = (item.institution || "SESEQ") + ":" + key;
      if (official.has(uniqueKey)) throw new Error("Doble adscripción oficial: " + uniqueKey);
      official.add(uniqueKey);
    }
    return {
      id: item.id || clues + ":" + key, clues, institution: assignmentInstitution,
      municipalityCode: mun, localityCode: loc, assignmentMethod: method,
      assignmentStatus: method === "OFFICIAL_ASSIGNMENT" ? "OFFICIAL" : method === "DOCUMENTED_REFERRAL" ? "DOCUMENTED_REGIONAL_REFERRAL" : "ESTIMATED",
      methodDetails: clean(item.methodDetails),
      source: { sourceId: item.sourceId || null, sourceName: item.sourceName, sourceUrl: item.sourceUrl, retrievedOn: item.retrievedOn || new Date().toISOString().slice(0, 10) },
      populationTotal: locality.populationTotal
    };
  });
}

export function calculateFacilityCatchments(assignments = []) {
  const grouped = new Map();
  for (const item of assignments) {
    const key = item.institution + ":" + item.clues;
    if (!grouped.has(key)) grouped.set(key, {
      clues: item.clues, institution: item.institution,
      officialAssignedResidents: 0, documentedReferralResidents: 0, estimatedResidents: 0,
      localityCount: 0, localities: []
    });
    const target = grouped.get(key);
    target.localityCount += 1;
    target.localities.push({
      municipalityCode: item.municipalityCode, localityCode: item.localityCode,
      populationTotal: item.populationTotal, assignmentMethod: item.assignmentMethod, source: item.source
    });
    if (item.assignmentMethod === "OFFICIAL_ASSIGNMENT") target.officialAssignedResidents += item.populationTotal;
    else if (item.assignmentMethod === "DOCUMENTED_REFERRAL") target.documentedReferralResidents += item.populationTotal;
    else target.estimatedResidents += item.populationTotal;
  }
  return [...grouped.values()].sort((a, b) => a.clues.localeCompare(b.clues));
}

const CAPACITY_METRICS = new Set([
  "consultationRooms", "censableBeds", "nonCensableBeds", "intensiveCareBeds",
  "operatingRooms", "deliveryRooms", "laboratoryStations", "radiologyRooms",
  "ultrasoundUnits", "CTUnits", "MRIUnits", "dialysisStations"
]);
const CAPACITY_STATUSES = new Set(["CURRENT_VERIFIED", "PUBLISHED_HISTORICAL", "PLANNED", "NOT_VERIFIED"]);

export function normalizeCapacityObservations(observations, establishments) {
  if (!Array.isArray(observations)) throw new TypeError("Observaciones de infraestructura debe ser arreglo.");
  const facilityMap = new Map(establishments.map(item => [item.clues, item]));
  return observations.map((item, index) => {
    const clues = clean(item.clues)?.toUpperCase();
    const metric = clean(item.metric);
    const value = Number(item.value);
    const status = clean(item.evidenceStatus);
    if (!clues || !metric || item.value === null || item.value === undefined || item.value === "" || !Number.isInteger(value) || value < 0 ||
        !clean(item.unit) || !clean(item.sourceName) || !clean(item.sourceUrl) ||
        !clean(item.observedOn) || !CAPACITY_METRICS.has(metric) || !CAPACITY_STATUSES.has(status)) {
      throw new Error("Observación de infraestructura incompleta o inválida en fila " + (index + 1));
    }
    const target = facilityMap.get(clues);
    if (!target) throw new Error("CLUES de infraestructura no existe en el padrón: " + clues);
    if (!target.capacityEvidence) target.capacityEvidence = [];
    if (!target.capacity) target.capacity = {};
    const observation = {
      clues, metric, value, unit: item.unit, evidenceStatus: status,
      currentOperationalStatus: item.currentOperationalStatus || "NOT_VERIFIED",
      observedOn: item.observedOn,
      source: { sourceId: item.sourceId || null, sourceName: item.sourceName, sourceUrl: item.sourceUrl, retrievedOn: item.retrievedOn || new Date().toISOString().slice(0, 10) },
      note: clean(item.note)
    };
    target.capacityEvidence.push(observation);
    if (status === "CURRENT_VERIFIED" && observation.currentOperationalStatus === "FUNCTIONAL") {
      target.capacity[metric] = value;
    }
    return observation;
  });
}

export function normalizeReferralRelationships(relationships, establishments) {
  if (!Array.isArray(relationships)) throw new TypeError("Relaciones de referencia debe ser arreglo.");
  const facilityIds = new Set(establishments.map(item => item.clues));
  const allowedTypes = new Set(["REFERRAL", "REGIONAL_REFERRAL", "EMERGENCY_TRANSFER", "DIAGNOSTIC_SERVICE"]);
  const seen = new Set();
  return relationships.map((item, index) => {
    const originClues = clean(item.originClues)?.toUpperCase();
    const destinationClues = clean(item.destinationClues)?.toUpperCase();
    const type = clean(item.relationshipType);
    if (!originClues || !destinationClues || originClues === destinationClues ||
        !facilityIds.has(originClues) || !facilityIds.has(destinationClues) ||
        !allowedTypes.has(type) || !clean(item.institution) ||
        !clean(item.sourceName) || !clean(item.sourceUrl) || !clean(item.effectiveDate)) {
      throw new Error("Relación de referencia incompleta o inválida en fila " + (index + 1));
    }
    const status = item.status || "DOCUMENTED";
    if (!["DOCUMENTED", "PLANNED", "SYNTHETIC_ONLY"].includes(status)) throw new Error("Estado de relación de referencia inválido: " + status);
    const key = [item.institution, originClues, destinationClues, type, item.serviceLine || ""].join(":");
    if (seen.has(key)) throw new Error("Relación de referencia duplicada: " + key);
    seen.add(key);
    return {
      id: item.id || "REF-" + String(index + 1).padStart(5, "0"),
      originClues, destinationClues, institution: item.institution,
      relationshipType: type, serviceLine: clean(item.serviceLine),
      status,
      effectiveDate: item.effectiveDate,
      source: { sourceName: item.sourceName, sourceUrl: item.sourceUrl, retrievedOn: item.retrievedOn || new Date().toISOString().slice(0, 10) },
      note: clean(item.note)
    };
  });
}

export function buildHealthSystemRegistry(options = {}) {
  const clues = normalizeCluesRows(options.cluesRows || []);
  const seseq = normalizeSeseqRows(options.seseqRows || []);
  const imported = mergeFacilitySources(clues, seseq);
  const establishmentMap = new Map(imported.establishments.map(item => [item.clues, item]));
  let seedOnlyCount = 0;
  let matchedSeedReferenceCount = 0;
  for (const seed of (options.seedFacilities || SEED_FACILITIES)) {
    const current = establishmentMap.get(seed.clues);
    if (!current) {
      establishmentMap.set(seed.clues, { ...structuredClone(seed), normalizationStatus: "SEED_REFERENCE_ONLY" });
      seedOnlyCount += 1;
      continue;
    }
    matchedSeedReferenceCount += 1;
    establishmentMap.set(seed.clues, {
      ...structuredClone(seed),
      ...current,
      id: seed.clues,
      clues: seed.clues,
      name: current.name || seed.name,
      institution: current.institution === "OTHER_UNRESOLVED" ? seed.institution : current.institution || seed.institution,
      municipalityCode: current.municipalityCode || seed.municipalityCode,
      municipality: current.municipality || seed.municipality,
      jurisdictionId: seed.jurisdictionId || current.jurisdictionId || null,
      facilityType: ["UNKNOWN", "OTHER", "HOSPITAL"].includes(current.facilityType) ? seed.facilityType : current.facilityType,
      levelOfCare: current.levelOfCare || seed.levelOfCare,
      address: current.address || seed.address,
      schedule: current.schedule || seed.schedule,
      services: current.services || seed.services,
      capacity: current.capacity || seed.capacity,
      capacityEvidence: [...(seed.capacityEvidence || []), ...(current.capacityEvidence || [])],
      workforceEvidence: [...(seed.workforceEvidence || []), ...(current.workforceEvidence || [])],
      populationAssociation: current.populationAssociation || seed.populationAssociation,
      sources: [...(current.sources || []), ...(seed.sources || [])],
      seedReferenceMatched: true,
      normalizationStatus: "MATCHED_BY_CLUES_WITH_SEED_REFERENCE"
    });
  }
  const establishments = [...establishmentMap.values()].map(item => {
    const municipality = item.municipalityCode ? null : MUNICIPALITIES.find(entry => headerKey(entry.name) === headerKey(item.municipality));
    const code = item.municipalityCode || municipality?.code || null;
    const jurisdiction = item.institution === "SESEQ" ? JURISDICTIONS.find(entry => entry.municipalityCodes.includes(code)) : null;
    return { ...item, municipalityCode: code, jurisdictionId: item.jurisdictionId || jurisdiction?.id || null };
  });
  const localities = normalizeIterRows(options.iterRows || []);
  const assignments = normalizeAreaAssignments(options.areaAssignments || [], localities, establishments);
  normalizeCapacityObservations(options.capacityObservations || [], establishments);
  const infrastructureObservations = establishments.flatMap(item => item.capacityEvidence || []);
  const referrals = normalizeReferralRelationships(options.referralRelationships || [], establishments);
  const catchments = calculateFacilityCatchments(assignments);
  for (const facility of establishments) {
    const assigned = catchments.find(item => item.clues === facility.clues && item.institution === facility.institution);
    facility.populationAssociation = assigned ? {
      status: assigned.officialAssignedResidents > 0 ? "OFFICIAL_ASSIGNMENT_PRESENT" :
        assigned.documentedReferralResidents > 0 ? "DOCUMENTED_REFERRAL_PRESENT" : "GEOSPATIAL_ESTIMATE_ONLY",
      officialAssignedResidents: assigned.officialAssignedResidents,
      documentedReferralResidents: assigned.documentedReferralResidents,
      estimatedResidents: assigned.estimatedResidents,
      assignedLocalityCount: assigned.localityCount
    } : { status: "NOT_ASSIGNED", officialAssignedResidents: 0, documentedReferralResidents: 0, estimatedResidents: 0, assignedLocalityCount: 0 };
  }
  const totalPopulation = MUNICIPALITIES.reduce((sum, item) => sum + item.population2020, 0);
  const municipalities = MUNICIPALITIES.map(item => {
    const localFacilities = establishments.filter(facility => facility.municipalityCode === item.code);
    const countBy = key => Object.fromEntries([...new Set(localFacilities.map(facility => facility[key]).filter(Boolean))]
      .sort().map(value => [value, localFacilities.filter(facility => facility[key] === value).length]));
    const localityRows = localities.filter(locality => locality.municipalityCode === item.code);
    return {
      ...item,
      censusYear: 2020,
      censusSourceId: "INEGI_CPV2020_ITER",
      jurisdiction: JURISDICTIONS.find(jurisdiction => jurisdiction.municipalityCodes.includes(item.code))?.number || null,
      registryFacilityCount: localFacilities.length,
      facilityCountByInstitution: countBy("institution"),
      facilityCountByType: countBy("facilityType"),
      localityRecordsImported: localityRows.length,
      localityPopulationImported: localityRows.reduce((sum, locality) => sum + locality.populationTotal, 0),
      facilityCatchmentsAssigned: assignments.filter(assignment => assignment.municipalityCode === item.code).length
    };
  });
  const jurisdictionSummaries = JURISDICTIONS.map(jurisdiction => {
    const memberMunicipalities = municipalities.filter(item => jurisdiction.municipalityCodes.includes(item.code));
    const inAreaFacilities = establishments.filter(item => jurisdiction.municipalityCodes.includes(item.municipalityCode));
    const institutionCounts = Object.fromEntries([...new Set(inAreaFacilities.map(item => item.institution).filter(Boolean))]
      .sort().map(institution => [institution, inAreaFacilities.filter(item => item.institution === institution).length]));
    return {
      ...jurisdiction,
      municipalityCount: memberMunicipalities.length,
      censusPopulation2020: memberMunicipalities.reduce((sum, item) => sum + item.population2020, 0),
      censusSourceId: "INEGI_CPV2020_ITER",
      facilitiesLocatedInMunicipalitySet: inAreaFacilities.length,
      facilityRecordsByInstitution: institutionCounts,
      seseqJurisdictionFacilityRecords: inAreaFacilities.filter(item => item.institution === "SESEQ" && item.jurisdictionId === jurisdiction.id).length,
      localityRecordsImported: localities.filter(item => jurisdiction.municipalityCodes.includes(item.municipalityCode)).length,
      officialCatchmentAssignments: assignments.filter(item =>
        item.assignmentMethod === "OFFICIAL_ASSIGNMENT" &&
        jurisdiction.municipalityCodes.includes(item.municipalityCode)
      ).length,
      estimatedCatchmentAssignments: assignments.filter(item =>
        item.assignmentMethod === "GEOSPATIAL_ESTIMATE" &&
        jurisdiction.municipalityCodes.includes(item.municipalityCode)
      ).length
    };
  });
  return {
    version: "1.0.0", entityCode: QUERETARO_ENTITY_CODE,
    classification: "PUBLIC_SOURCE_REGISTRY_WITH_COMPLETENESS_LIMITS",
    referencePopulation: { censusYear: 2020, totalPopulation, sourceId: "INEGI_CPV2020_ITER" },
    municipalities, jurisdictions: jurisdictionSummaries, establishments, localities,
    areaAssignments: assignments, catchments,
    infrastructureObservations, referrals,
    reconciliation: {
      ...imported.reconciliation,
      seedFacilityCount: seedOnlyCount,
      matchedSeedReferenceCount,
      totalRegistryFacilityCount: establishments.length,
      cluesSnapshotImported: clues.length > 0,
      completeStateCatalogVerified: false,
      completenessStatus: clues.length > 0 ? "CLUES_IMPORTED_REQUIRES_RECONCILIATION" : "PARTIAL_SEED_ONLY",
      caveat: clues.length > 0
        ? "Se importaron filas CLUES; no se declara completo el padrón ni se valida el estado operativo sin reconciliación independiente."
        : "No se importó el catálogo CLUES; solo hay registros semilla de referencia. No presentar como padrón estatal completo."
    }
  };
}
