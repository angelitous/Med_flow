import { createHash, randomUUID } from "node:crypto";
import { decodeReadCursor, paginateReadRows, parseReadPage } from "./read-pagination.js";

const ROLE_SET = new Set(["director","doctor","nurse","admissions","medical_records","quality","it_admin","pharmacy","social_work","specialist"]);
const ADMISSION_ROLES = new Set(["director","nurse","admissions"]);
const REVIEW_ROLES = new Set(["director","doctor","nurse","specialist","quality"]);
const OBSERVATION_CODES = new Set(["heart_rate","respiratory_rate","temperature","oxygen_saturation","systolic_bp","diastolic_bp"]);

function fail(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}
function stable(value) {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + stable(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}
function digest(value) {
  return createHash("sha256").update(stable(value)).digest("hex");
}
function assertFields(body, allowed) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw fail(400,"INVALID_BODY","Se requiere un objeto JSON.");
  const unknown = Object.keys(body).filter(key => !allowed.has(key));
  if (unknown.length) throw fail(400,"UNKNOWN_FIELD","Campo no permitido: " + unknown.join(", "));
}
function textField(value, name, min, max) {
  if (typeof value !== "string" || value.trim().length < min || value.trim().length > max) {
    throw fail(400,"INVALID_FIELD",name + " debe contener entre " + min + " y " + max + " caracteres.");
  }
  return value.trim();
}
function idempotency(value) {
  return textField(value,"idempotencyKey",8,128);
}
async function startCommand(client, key, type, requestDigest) {
  await client.query(
    "INSERT INTO synthetic_demo.commands(idempotency_key,command_type,request_digest) VALUES($1,$2,$3) ON CONFLICT(idempotency_key) DO NOTHING",
    [key,type,requestDigest]
  );
  const result = await client.query(
    "SELECT command_type,request_digest,response FROM synthetic_demo.commands WHERE idempotency_key=$1 FOR UPDATE",
    [key]
  );
  if (result.rowCount !== 1) throw fail(500,"IDEMPOTENCY_STATE_MISSING","No se pudo confirmar el estado de idempotencia.");
  const row = result.rows[0];
  if (row.command_type !== type || row.request_digest !== requestDigest) {
    throw fail(409,"IDEMPOTENCY_KEY_REUSED","La clave de idempotencia ya se utilizó con otro comando o contenido.");
  }
  if (row.response !== null) return { replayed:true,response:row.response };
  return { replayed:false };
}
async function finishCommand(client,key,response) {
  await client.query("UPDATE synthetic_demo.commands SET response=$2::jsonb WHERE idempotency_key=$1",[key,JSON.stringify(response)]);
}
async function appendEvent(client,encounterId,eventType,actorRole,payload) {
  // Existing encounter mutations hold the encounter row FOR UPDATE. A new
  // encounter is transaction-local until commit. Keep that serialization
  // contract while calculating the next version and inserting in one round-trip.
  const result = await client.query(
    "INSERT INTO synthetic_demo.encounter_events(event_id,encounter_id,event_version,event_type,actor_role,payload) " +
    "VALUES($1,$2,(SELECT COALESCE(MAX(event_version),0)::int+1 FROM synthetic_demo.encounter_events WHERE encounter_id=$2),$3,$4,$5::jsonb) " +
    "RETURNING event_version",
    [randomUUID(),encounterId,eventType,actorRole,JSON.stringify(payload)]
  );
  const version = result.rows[0].event_version;
  return {version,eventType,actorRole,payload,classification:"SYNTHETIC_ONLY"};
}
async function updateEncounter(client,encounterId,values) {
  await client.query(
    "UPDATE synthetic_demo.encounters SET status=$2,service_id=COALESCE($3,service_id),triage_acuity=COALESCE($4,triage_acuity),record_version=record_version+1,admitted_at=COALESCE($5,admitted_at),discharged_at=COALESCE($6,discharged_at),updated_at=now() WHERE encounter_id=$1",
    [encounterId,values.status,values.serviceId ?? null,values.triageAcuity ?? null,values.admittedAt ?? null,values.dischargedAt ?? null]
  );
}
function validateObservations(observations) {
  if (observations === undefined) return [];
  if (!Array.isArray(observations) || observations.length > 8) throw fail(400,"INVALID_OBSERVATIONS","Observations debe ser un arreglo de máximo ocho elementos.");
  return observations.map(item => {
    assertFields(item,new Set(["metricCode","value","unitCode"]));
    if (!OBSERVATION_CODES.has(item.metricCode)) throw fail(400,"INVALID_OBSERVATION_CODE","Código de observación no permitido.");
    if (typeof item.value !== "number" || !Number.isFinite(item.value)) throw fail(400,"INVALID_OBSERVATION_VALUE","El valor de observación debe ser numérico y finito.");
    const unitCode=textField(item.unitCode,"unitCode",1,24);
    return {metricCode:item.metricCode,value:item.value,unitCode};
  });
}
async function ensureHospitalServiceExists(client,hospitalId,serviceId) {
  const result=await client.query(
    "SELECT h.hospital_id,s.service_id FROM synthetic_demo.hospitals h " +
    "LEFT JOIN synthetic_demo.services s ON s.hospital_id=h.hospital_id AND s.service_id=$2 " +
    "WHERE h.hospital_id=$1",
    [hospitalId,serviceId]
  );
  if(result.rowCount!==1) throw fail(404,"HOSPITAL_NOT_FOUND","Hospital sintético no encontrado.");
  if(result.rows[0].service_id===null) {
    throw fail(404,"SERVICE_NOT_FOUND","Servicio sintético no encontrado en el hospital seleccionado.");
  }
}
async function lockEncounter(client,encounterId) {
  const result=await client.query(
    "SELECT e.encounter_id,e.patient_id,e.hospital_id,e.service_id,e.status,e.record_version,p.patient_reference FROM synthetic_demo.encounters e JOIN synthetic_demo.patients p ON p.patient_id=e.patient_id WHERE e.encounter_id=$1 FOR UPDATE OF e",
    [encounterId]
  );
  if(result.rowCount!==1) throw fail(404,"ENCOUNTER_NOT_FOUND","Encuentro sintético no encontrado.");
  return result.rows[0];
}
async function lockActiveBed(client,encounterId) {
  const result=await client.query(
    "SELECT a.assignment_id,a.hospital_id,a.bed_id,b.bed_code,b.service_id FROM synthetic_demo.bed_assignments a JOIN synthetic_demo.beds b ON b.bed_id=a.bed_id WHERE a.encounter_id=$1 AND a.released_at IS NULL FOR UPDATE OF a,b",
    [encounterId]
  );
  if(result.rowCount!==1) throw fail(409,"ACTIVE_BED_NOT_FOUND","El encuentro no tiene exactamente una cama activa.");
  return result.rows[0];
}

export function createSyntheticOperationsService({pool}) {
  if(!pool || typeof pool.connect!=="function") throw new TypeError("A dedicated synthetic demo PostgreSQL pool is required.");

  async function overview() {
    const result=await pool.query(
      "SELECT h.hospital_id,h.name,h.short_name,h.provider,h.provider_code,h.municipality,h.capacity_reference_beds,h.source_references,h.classification,COUNT(b.bed_id)::int AS inventory_beds,COUNT(b.bed_id) FILTER (WHERE b.status='occupied')::int AS occupied_beds,COUNT(b.bed_id) FILTER (WHERE b.status='available')::int AS available_beds,(SELECT COUNT(*)::int FROM synthetic_demo.encounters e WHERE e.hospital_id=h.hospital_id AND e.status NOT IN ('discharged','cancelled')) AS active_encounters,(SELECT COUNT(*)::int FROM synthetic_demo.transfers t WHERE t.destination_hospital_id=h.hospital_id OR t.source_hospital_id=h.hospital_id) AS transfers FROM synthetic_demo.hospitals h LEFT JOIN synthetic_demo.beds b ON b.hospital_id=h.hospital_id GROUP BY h.hospital_id ORDER BY h.provider_code"
    );
    const [transferResult,reconciliationResult,snapshotResult]=await Promise.all([
      pool.query("SELECT COUNT(*)::int AS transfer_count FROM synthetic_demo.transfers"),
      pool.query("SELECT COUNT(*) FILTER (WHERE b.status='occupied')::int AS occupied_beds,COUNT(a.assignment_id)::int AS active_assignments,COUNT(*) FILTER (WHERE (b.status='occupied') <> (a.assignment_id IS NOT NULL))::int AS bed_status_discrepancies FROM synthetic_demo.beds b LEFT JOIN synthetic_demo.bed_assignments a ON a.bed_id=b.bed_id AND a.hospital_id=b.hospital_id AND a.released_at IS NULL"),
      pool.query("SELECT statement_timestamp() AS snapshot_at")
    ]);
    const hospitals=result.rows.map(row=>({...row,source_references:row.source_references,classification:"SYNTHETIC_ONLY"}));
    const transferCount=transferResult.rows[0].transfer_count;
    const reconciliation=reconciliationResult.rows[0];
    const snapshotAt=snapshotResult.rows[0].snapshot_at;
    return {
      environment:"SYNTHETIC_ONLY",
      persistence:"postgresql-dedicated-synthetic-schema",
      clinicalCoreWriteback:false,
      totals:{
        hospitals:hospitals.length,
        referenceBeds:hospitals.reduce((sum,row)=>sum+row.capacity_reference_beds,0),
        inventoryBeds:hospitals.reduce((sum,row)=>sum+row.inventory_beds,0),
        occupiedBeds:hospitals.reduce((sum,row)=>sum+row.occupied_beds,0),
        availableBeds:hospitals.reduce((sum,row)=>sum+row.available_beds,0),
        activeEncounters:hospitals.reduce((sum,row)=>sum+row.active_encounters,0),
        transfers:transferCount
      },
      provenance:{
        projectionVersion:"synthetic-operations-overview.v1",
        schema:"synthetic_demo",
        sourceTables:["hospitals","services","beds","bed_assignments","patients","encounters","transfers"],
        period:{kind:"point_in_time",snapshotAt},
        geography:{kind:"selected_synthetic_hospital_network",hospitalCount:hospitals.length},
        classification:"SYNTHETIC_ONLY",
        metricDefinitions:{
          inventoryBeds:"COUNT(synthetic_demo.beds.bed_id)",
          occupiedBeds:"COUNT(beds WHERE status='occupied')",
          availableBeds:"COUNT(beds WHERE status='available')",
          activeEncounters:"COUNT(encounters WHERE status NOT IN ('discharged','cancelled'))",
          transfers:"COUNT(synthetic_demo.transfers.transfer_id); one row per transfer"
        }
      },
      reconciliation:{
        occupiedBeds:reconciliation.occupied_beds,
        activeBedAssignments:reconciliation.active_assignments,
        bedStatusDiscrepancies:reconciliation.bed_status_discrepancies
      },
      hospitals,
      limitations:["Los perfiles y eventos son sintéticos; las capacidades publicadas conservan su referencia y fecha.","El rol DEMO es una selección de interfaz, no IAM ni autenticación clínica.","Las revisiones del prototipo no son atestaciones profesionales ni validación clínica.","Este esquema no escribe ni consulta el expediente clínico institucional."]
    };
  }

  async function hospitals() {
    const result=await pool.query(
      "SELECT h.hospital_id,h.name,h.short_name,h.provider,h.provider_code,h.municipality,h.hospital_type,h.capacity_reference_beds,h.source_references,h.model_version,h.classification,s.service_id,s.service_code,s.name AS service_name,s.bed_weight FROM synthetic_demo.hospitals h LEFT JOIN synthetic_demo.services s ON s.hospital_id=h.hospital_id ORDER BY h.provider_code,s.service_code"
    );
    const map=new Map();
    for(const row of result.rows) {
      if(!map.has(row.hospital_id)) map.set(row.hospital_id,{
        id:row.hospital_id,name:row.name,shortName:row.short_name,provider:row.provider,
        providerCode:row.provider_code,municipality:row.municipality,hospitalType:row.hospital_type,
        capacityReferenceBeds:row.capacity_reference_beds,sourceReferences:row.source_references,
        modelVersion:row.model_version,classification:row.classification,services:[]
      });
      if(row.service_id) map.get(row.hospital_id).services.push({
        id:row.service_id,code:row.service_code,name:row.service_name,bedWeight:Number(row.bed_weight)
      });
    }
    return Array.from(map.values());
  }

  async function campusProjection() {
    const [overviewData, hospitalData, patientRows, bedRows, taskBoard, workforceCounts, eventRows] = await Promise.all([
      overview(),
      hospitals(),
      patientCensus(),
      bedInventory(),
      listTasks(),
      pool.query(
        "WITH active AS (SELECT hospital_id,service_id,shift_code,workforce_role_code," +
        "COUNT(*) FILTER (WHERE status='assigned')::int AS assigned_positions," +
        "COUNT(*) FILTER (WHERE status='absent')::int AS absent_positions " +
        "FROM synthetic_demo.workforce_assignments WHERE shift_date=CURRENT_DATE " +
        "GROUP BY hospital_id,service_id,shift_code,workforce_role_code) " +
        "SELECT COALESCE(SUM(p.planned_positions),0)::int AS planned_positions," +
        "COALESCE(SUM(a.assigned_positions),0)::int AS assigned_positions," +
        "COALESCE(SUM(a.absent_positions),0)::int AS absent_positions " +
        "FROM synthetic_demo.workforce_planning_targets p LEFT JOIN active a " +
        "ON a.hospital_id=p.hospital_id AND a.service_id=p.service_id " +
        "AND a.shift_code=p.shift_code AND a.workforce_role_code=p.workforce_role_code"
      ),
      pool.query(
        "SELECT source,event_type,event_version,actor_role,payload,recorded_at,patient_reference,encounter_id " +
        "FROM (" +
        "SELECT 'encounter'::text AS source,ee.event_type,ee.event_version,ee.actor_role,ee.payload,ee.recorded_at," +
        "p.patient_reference,ee.encounter_id FROM synthetic_demo.encounter_events ee " +
        "JOIN synthetic_demo.encounters e ON e.encounter_id=ee.encounter_id " +
        "JOIN synthetic_demo.patients p ON p.patient_id=e.patient_id " +
        "UNION ALL " +
        "SELECT 'task'::text AS source,te.event_type,te.event_version,te.actor_role,te.payload,te.recorded_at," +
        "t.related_reference AS patient_reference,t.encounter_id FROM synthetic_demo.task_events te " +
        "JOIN synthetic_demo.tasks t ON t.task_id=te.task_id " +
        "UNION ALL " +
        "SELECT 'voice'::text AS source,ve.event_type,ve.event_version,ve.actor_role," +
        "ve.payload || jsonb_build_object('voiceSessionId',v.voice_session_id),ve.recorded_at," +
        "p.patient_reference,v.encounter_id FROM synthetic_demo.voice_capture_events ve " +
        "JOIN synthetic_demo.voice_capture_sessions v ON v.voice_session_id=ve.voice_session_id " +
        "JOIN synthetic_demo.encounters e ON e.encounter_id=v.encounter_id " +
        "JOIN synthetic_demo.patients p ON p.patient_id=e.patient_id" +
        ") AS unified_events ORDER BY recorded_at DESC,event_version DESC LIMIT 40"
      )
    ]);
    const activePatients = patientRows.map(row => ({
      id: row.patient_reference,
      reference: row.patient_reference,
      encounterId: row.encounter_id,
      hospitalId: row.hospital_id,
      hospitalShortName: row.hospital_short_name,
      serviceId: row.service_id,
      serviceCode: row.service_code,
      targetDepartmentId: row.service_code,
      status: row.bed_id ? "admitted" : "boarding",
      bedId: row.bed_code || null,
      triageAcuity: row.triage_acuity,
      classification: "SYNTHETIC_ONLY"
    }));
    const beds = bedRows.map(row => ({
      id: row.bed_id,
      bedId: row.bed_id,
      code: row.bed_code,
      bedCode: row.bed_code,
      status: row.status,
      floorId: row.service_code,
      serviceCode: row.service_code,
      serviceId: row.service_id,
      hospitalId: row.hospital_id,
      hospitalShortName: row.hospital_short_name,
      patientId: row.patient_reference || null,
      encounterId: row.encounter_id || null,
      classification: "SYNTHETIC_ONLY"
    }));
    const tasks = taskBoard.tasks.map(task => ({
      id: task.id,
      title: task.title,
      patientId: task.relatedReference,
      encounterId: task.encounterId,
      ownerRole: task.assignedRole,
      status: task.status,
      updatedAt: task.updatedAt,
      classification: task.classification
    }));
    const events = eventRows.rows.slice().reverse().map(row => ({
      type: row.event_type,
      minute: new Date(row.recorded_at).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" }),
      recordedAt: row.recorded_at,
      stateVersion: row.event_version,
      actorRole: row.actor_role,
      source: "PostgreSQL synthetic_demo." + (row.source === "voice" ? "voice_capture_events" : row.source + "_events"),
      data: {
        ...(row.payload || {}),
        patientId: row.patient_reference || row.payload?.patientReference || null,
        encounterId: row.encounter_id || row.payload?.sourceEncounterId || null
      }
    }));
    const plannedPositions = workforceCounts.rows[0]?.planned_positions || 0;
    const assignedPositions = workforceCounts.rows[0]?.assigned_positions || 0;
    const snapshotAt = overviewData.provenance.period.snapshotAt;
    const occupiedBeds = beds.filter(item => item.status === "occupied").length;
    const boarding = activePatients.filter(item => item.status === "boarding").length;
    return {
      environment: "SYNTHETIC_ONLY",
      persistence: "postgresql-dedicated-synthetic-schema",
      clinicalCoreWriteback: false,
      projectionVersion: "medflow.synthetic-campus-operational-projection.v1",
      sourceSchema: "synthetic_demo",
      sourceTables: ["hospitals", "services", "beds", "bed_assignments", "patients", "encounters", "encounter_events", "tasks", "task_events", "voice_capture_sessions", "voice_capture_events", "workforce_assignments"],
      snapshotAt,
      overview: overviewData,
      hospitals: hospitalData,
      patients: activePatients,
      beds,
      tasks,
      events,
      runtime: {
        snapshotAt,
        stateVersion: events.length ? events[events.length - 1].stateVersion : 0,
        clockMinute: new Date(snapshotAt).toISOString(),
        counters: { arrivals: activePatients.length, admissionsAccepted: occupiedBeds, transfers: overviewData.totals.transfers, diagnosticOrders: 0, diagnosticsCompleted: 0 },
        patientStatuses: { boarding, admitted: activePatients.length - boarding },
        taskStatuses: {
          open: taskBoard.counts.open,
          in_progress: taskBoard.counts.inProgress,
          blocked: taskBoard.counts.blocked,
          completed: taskBoard.counts.completed,
          cancelled: taskBoard.counts.cancelled
        },
        staff: { available: Math.max(0, plannedPositions - assignedPositions), busy: assignedPositions },
        provenance: { projectionVersion: "medflow.synthetic-campus-operational-projection.v1", schema: "synthetic_demo", snapshotAt }
      },
      workforce: {
        plannedPositions,
        assignedPositions,
        absentPositions: workforceCounts.rows[0]?.absent_positions || 0
      },
      reconciliation: overviewData.reconciliation,
      limitations: [
        "El centro de mando y el campus leen los mismos pacientes, camas, tareas y eventos de synthetic_demo.",
        "La geometría del campus y sus escenarios de sensibilidad son un modelo conceptual separado; no modifican el censo operativo.",
        "Los puestos y asignaciones son perfiles laborales sintéticos, no personal real ni suficiencia de cobertura.",
        "El selector de rol DEMO no constituye IAM ni autenticación clínica.",
        "Este esquema no consulta ni escribe el expediente clínico institucional."
      ]
    };
  }
  async function pisetProjection() {
    const result=await pool.query(
      "SELECT h.hospital_id,h.short_name,h.provider,h.municipality,h.model_version,h.source_references,h.capacity_reference_beds,COUNT(b.bed_id)::int AS inventory_beds,COUNT(a.assignment_id)::int AS occupied_beds,COUNT(b.bed_id) FILTER (WHERE b.status='available')::int AS available_beds,COUNT(*) FILTER (WHERE b.bed_id IS NOT NULL AND ((b.status='occupied') <> (a.assignment_id IS NOT NULL)))::int AS bed_status_discrepancies,(SELECT COUNT(*)::int FROM synthetic_demo.encounters e WHERE e.hospital_id=h.hospital_id AND e.status NOT IN ('discharged','cancelled')) AS active_encounters,statement_timestamp() AS snapshot_at FROM synthetic_demo.hospitals h LEFT JOIN synthetic_demo.beds b ON b.hospital_id=h.hospital_id LEFT JOIN synthetic_demo.bed_assignments a ON a.hospital_id=b.hospital_id AND a.bed_id=b.bed_id AND a.released_at IS NULL GROUP BY h.hospital_id ORDER BY h.provider_code"
    );
    const snapshotAt=result.rows[0]?.snapshot_at||new Date().toISOString();
    return {
      classification:"SYNTHETIC_ONLY",
      sourceCode:"DEMO_SYNTHETIC",
      sourceSchema:"synthetic_demo",
      sourceTables:["hospitals","beds","bed_assignments","encounters"],
      projectionVersion:"medflow.synthetic-operations.piset-capacity.v1",
      geographyLevel:"facility",
      period:{kind:"point_in_time",snapshotAt,date:new Date(snapshotAt).toISOString().slice(0,10)},
      reconciliation:{bedStatusDiscrepancies:result.rows.reduce((sum,row)=>sum+row.bed_status_discrepancies,0)},
      hospitals:result.rows.map(row=>({
        geoCode:row.hospital_id,
        geoLabel:row.short_name,
        provider:row.provider,
        municipality:row.municipality,
        modelVersion:row.model_version,
        sourceReferences:row.source_references,
        capacityReferenceBeds:row.capacity_reference_beds,
        inventoryBeds:row.inventory_beds,
        occupiedBeds:row.occupied_beds,
        availableBeds:row.available_beds,
        activeEncounters:row.active_encounters
      }))
    };
  }

  async function patientCensus(page = null) {
    const cursor = page?.cursor
      ? decodeReadCursor(page.cursor, ["openedAt", "encounterId"])
      : null;
    if (cursor && (
      typeof cursor.openedAt !== "string" ||
      !Number.isFinite(Date.parse(cursor.openedAt)) ||
      typeof cursor.encounterId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cursor.encounterId)
    )) {
      const error = new Error("El cursor del censo no contiene una fecha y un encuentro válidos.");
      error.status = 400;
      error.code = "INVALID_PAGE_CURSOR";
      throw error;
    }

    const values = cursor
      ? [cursor.openedAt, cursor.encounterId, page.limit + 1]
      : page
        ? [page.limit + 1]
        : [];
    const cursorFilter = cursor
      ? " AND (e.opened_at,e.encounter_id) < ($1::timestamptz,$2::uuid)"
      : "";
    const limitClause = page ? " LIMIT $" + String(values.length) : "";
    const orderClause = page
      ? " ORDER BY e.opened_at DESC,e.encounter_id DESC"
      : " ORDER BY e.opened_at DESC,e.encounter_id";
    const result = await pool.query(
      "SELECT p.patient_reference,e.encounter_id,e.status,e.triage_acuity,e.opened_at,e.opened_at::text AS opened_at_cursor,e.admitted_at," +
      "h.hospital_id,h.short_name AS hospital_short_name,s.service_id,s.service_code,s.name AS service_name," +
      "b.bed_id,b.bed_code FROM synthetic_demo.encounters e " +
      "JOIN synthetic_demo.patients p ON p.patient_id=e.patient_id " +
      "JOIN synthetic_demo.hospitals h ON h.hospital_id=e.hospital_id " +
      "LEFT JOIN synthetic_demo.services s ON s.service_id=e.service_id " +
      "LEFT JOIN synthetic_demo.bed_assignments a ON a.encounter_id=e.encounter_id AND a.released_at IS NULL " +
      "LEFT JOIN synthetic_demo.beds b ON b.bed_id=a.bed_id " +
      "WHERE e.status NOT IN ('discharged','cancelled')" + cursorFilter +
      orderClause + limitClause,
      values
    );
    if (!page) return result.rows.map(({ opened_at_cursor, ...row }) => row);
    const paginated = paginateReadRows(result.rows, page.limit, row => ({
      openedAt: row.opened_at_cursor,
      encounterId: row.encounter_id
    }));
    return {
      items: paginated.items.map(({ opened_at_cursor, ...row }) => row),
      pagination: paginated.pagination
    };
  }

  async function bedInventory(page = null) {
    const cursor = page?.cursor
      ? decodeReadCursor(page.cursor, ["hospitalId", "serviceId", "bedCode", "bedId"])
      : null;
    if (cursor && (
      !["hospitalId", "serviceId", "bedCode"].every(key =>
        typeof cursor[key] === "string" && cursor[key].length > 0 && cursor[key].length <= 80
      ) ||
      typeof cursor.bedId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cursor.bedId)
    )) {
      const error = new Error("El cursor del inventario de camas no es válido.");
      error.status = 400;
      error.code = "INVALID_PAGE_CURSOR";
      throw error;
    }

    const values = cursor
      ? [cursor.hospitalId, cursor.serviceId, cursor.bedCode, cursor.bedId, page.limit + 1]
      : page
        ? [page.limit + 1]
        : [];
    const cursorFilter = cursor
      ? " WHERE (b.hospital_id,b.service_id,b.bed_code,b.bed_id) > ($1::text,$2::text,$3::text,$4::uuid)"
      : "";
    const limitClause = page ? " LIMIT $" + String(values.length) : "";
    const orderClause = page
      ? " ORDER BY b.hospital_id,b.service_id,b.bed_code,b.bed_id"
      : " ORDER BY h.provider_code,s.service_code,b.bed_code,b.bed_id";
    const result = await pool.query(
      "SELECT b.bed_id,b.bed_code,b.status,h.hospital_id,h.short_name AS hospital_short_name," +
      "h.provider_code,s.service_id,s.service_code,s.name AS service_name,p.patient_reference,e.encounter_id,a.assigned_at " +
      "FROM synthetic_demo.beds b " +
      "JOIN synthetic_demo.hospitals h ON h.hospital_id=b.hospital_id " +
      "JOIN synthetic_demo.services s ON s.service_id=b.service_id " +
      "LEFT JOIN synthetic_demo.bed_assignments a ON a.hospital_id=b.hospital_id AND a.bed_id=b.bed_id AND a.released_at IS NULL " +
      "LEFT JOIN synthetic_demo.encounters e ON e.encounter_id=a.encounter_id " +
      "LEFT JOIN synthetic_demo.patients p ON p.patient_id=e.patient_id" +
      cursorFilter +
      orderClause + limitClause,
      values
    );
    if (!page) return result.rows.map(({ provider_code, ...row }) => row);
    const paginated = paginateReadRows(result.rows, page.limit, row => ({
      hospitalId: row.hospital_id,
      serviceId: row.service_id,
      bedCode: row.bed_code,
      bedId: row.bed_id
    }));
    return {
      items: paginated.items.map(({ provider_code, ...row }) => row),
      pagination: paginated.pagination
    };
  }

  async function listJourneys() {
    const result=await pool.query(
      "SELECT e.encounter_id,e.status,e.triage_acuity,e.opened_at,e.admitted_at,e.discharged_at,p.patient_reference,h.hospital_id,h.short_name,s.service_code,s.name AS service_name,b.bed_code FROM synthetic_demo.encounters e JOIN synthetic_demo.patients p ON p.patient_id=e.patient_id JOIN synthetic_demo.hospitals h ON h.hospital_id=e.hospital_id LEFT JOIN synthetic_demo.services s ON s.service_id=e.service_id LEFT JOIN synthetic_demo.bed_assignments a ON a.encounter_id=e.encounter_id AND a.released_at IS NULL LEFT JOIN synthetic_demo.beds b ON b.bed_id=a.bed_id ORDER BY e.opened_at DESC LIMIT 200"
    );
    return result.rows;
  }

  async function journeyDetail(encounterId) {
    const result=await pool.query(
      "SELECT e.encounter_id,e.status,e.triage_acuity,e.record_version,e.opened_at,e.admitted_at,e.discharged_at,p.patient_reference,p.age_years,p.sex_at_registration,h.hospital_id,h.short_name,s.service_code,s.name AS service_name,b.bed_code,b.status AS bed_status FROM synthetic_demo.encounters e JOIN synthetic_demo.patients p ON p.patient_id=e.patient_id JOIN synthetic_demo.hospitals h ON h.hospital_id=e.hospital_id LEFT JOIN synthetic_demo.services s ON s.service_id=e.service_id LEFT JOIN synthetic_demo.bed_assignments a ON a.encounter_id=e.encounter_id AND a.released_at IS NULL LEFT JOIN synthetic_demo.beds b ON b.bed_id=a.bed_id WHERE e.encounter_id=$1",
      [encounterId]
    );
    if(result.rowCount!==1) throw fail(404,"ENCOUNTER_NOT_FOUND","Encuentro sintético no encontrado.");
    const [events,observations,evolutions,consultations,reviews,voiceSessions,voiceEvents]=await Promise.all([
      pool.query("SELECT event_version,event_type,actor_role,payload,classification,recorded_at FROM synthetic_demo.encounter_events WHERE encounter_id=$1 ORDER BY event_version",[encounterId]),
      pool.query("SELECT metric_code,value_numeric,unit_code,observed_at,classification FROM synthetic_demo.observations WHERE encounter_id=$1 ORDER BY observed_at",[encounterId]),
      pool.query("SELECT note,author_role,classification,created_at FROM synthetic_demo.evolutions WHERE encounter_id=$1 ORDER BY created_at",[encounterId]),
      pool.query("SELECT specialty_code,status,requested_by_role,created_at FROM synthetic_demo.consultations WHERE encounter_id=$1 ORDER BY created_at",[encounterId]),
      pool.query("SELECT review_decision,reviewer_role,review_type,clinical_attestation,note,reviewed_at FROM synthetic_demo.professional_reviews WHERE encounter_id=$1 ORDER BY reviewed_at",[encounterId]),
      pool.query(
        "SELECT voice_session_id,status,source_sha256,source_byte_size,source_duration_ms,sample_rate_hz,channel_count,bits_per_sample,"+
        "encryption_algorithm,encryption_key_id,storage_provider,transcript_sha256,transcript_revision,transcript_kind,"+
        "review_type,review_decision,clinical_attestation,record_version,created_at,updated_at "+
        "FROM synthetic_demo.voice_capture_sessions WHERE encounter_id=$1 ORDER BY created_at",
        [encounterId]
      ),
      pool.query(
        "SELECT voice_session_id,event_version,event_type,actor_role,payload,classification,recorded_at "+
        "FROM synthetic_demo.voice_capture_events WHERE voice_session_id IN "+
        "(SELECT voice_session_id FROM synthetic_demo.voice_capture_sessions WHERE encounter_id=$1) "+
        "ORDER BY recorded_at,event_version",
        [encounterId]
      )
    ]);
    return {
      encounter:result.rows[0],
      events:events.rows,
      observations:observations.rows,
      evolutions:evolutions.rows,
      consultations:consultations.rows,
      reviews:reviews.rows,
      voiceSessions:voiceSessions.rows,
      voiceEvents:voiceEvents.rows,
      environment:"SYNTHETIC_ONLY"
    };
  }

  async function createConsultationFollowUpTask(client, encounter, specialtyCode, actorRole) {
    const taskKey = "TASK-ENCOUNTER-CONSULT-" + encounter.encounterId;
    const inserted = await client.query(
      "INSERT INTO synthetic_demo.tasks " +
      "(task_id,task_key,hospital_id,service_id,encounter_id,category,title,related_reference,assigned_role,priority,status,due_at,record_version,classification,created_by_role) " +
      "VALUES ($1,$2,$3,$4,$5,'consultation',$6,$7,'specialist','high','open',now()+INTERVAL '2 hours',1,'SYNTHETIC_ONLY',$8) " +
      "ON CONFLICT (task_key) DO NOTHING RETURNING task_id",
      [
        randomUUID(),
        taskKey,
        encounter.hospitalId,
        encounter.serviceId,
        encounter.encounterId,
        "Coordinar seguimiento de interconsulta sintética: " + specialtyCode,
        encounter.patientReference,
        actorRole
      ]
    );
    if (inserted.rowCount === 0) {
      const existing = await client.query(
        "SELECT task_id,task_key,status,record_version FROM synthetic_demo.tasks WHERE task_key=$1",
        [taskKey]
      );
      if (existing.rowCount !== 1) {
        throw fail(500,"CONSULTATION_FOLLOW_UP_TASK_MISSING","No se pudo reconciliar la tarea de interconsulta.");
      }
      return {
        id: existing.rows[0].task_id,
        taskKey: existing.rows[0].task_key,
        status: existing.rows[0].status,
        recordVersion: existing.rows[0].record_version,
        created: false
      };
    }

    const taskId = inserted.rows[0].task_id;
    await client.query(
      "INSERT INTO synthetic_demo.task_events " +
      "(event_id,task_id,event_version,event_type,actor_role,payload) " +
      "VALUES ($1,$2,1,'task.created','system',$3::jsonb)",
      [
        randomUUID(),
        taskId,
        JSON.stringify({
          category:"consultation",
          assignedRole:"specialist",
          priority:"high",
          recordVersion:1,
          specialtyCode,
          sourceEvent:"consultation.requested",
          sourceEncounterId:encounter.encounterId,
          classification:"SYNTHETIC_ONLY"
        })
      ]
    );
    return {
      id: taskId,
      taskKey,
      status:"open",
      recordVersion:1,
      created:true
    };
  }

  async function createJourney(body,role) {
    if(!ADMISSION_ROLES.has(role)) throw fail(403,"DEMO_ROLE_FORBIDDEN","El perfil DEMO seleccionado no puede ejecutar este flujo sintético.");
    assertFields(body,new Set(["hospitalId","serviceId","triageAcuity","idempotencyKey","ageYears","sexAtRegistration","observations","evolutionNote","consultationSpecialty","requestedBedId"]));
    const hospitalId=textField(body.hospitalId,"hospitalId",3,100);
    const serviceId=textField(body.serviceId,"serviceId",3,140);
    const acuity=body.triageAcuity;
    if(!Number.isInteger(acuity)||acuity<1||acuity>5) throw fail(400,"INVALID_TRIAGE_ACUITY","triageAcuity debe ser entero entre 1 y 5.");
    const age=body.ageYears===undefined?null:body.ageYears;
    if(age!==null&&(!Number.isInteger(age)||age<0||age>120)) throw fail(400,"INVALID_AGE","ageYears debe estar entre 0 y 120.");
    const sex=body.sexAtRegistration===undefined?"UNSPECIFIED":body.sexAtRegistration;
    if(!["F","M","X","UNSPECIFIED"].includes(sex)) throw fail(400,"INVALID_SEX","sexAtRegistration no permitido.");
    const observations=validateObservations(body.observations);
    const evolutionNote=textField(body.evolutionNote??"Evolución simulada: recorrido sintético de prueba.", "evolutionNote",1,2000);
    const consultation=body.consultationSpecialty===undefined?null:textField(body.consultationSpecialty,"consultationSpecialty",2,60);
    const requestedBedId=body.requestedBedId??null;
    if(requestedBedId!==null&&typeof requestedBedId!=="string") throw fail(400,"INVALID_BED_ID","requestedBedId inválido.");
    const key=idempotency(body.idempotencyKey);
    const input={hospitalId,serviceId,acuity,age,sex,observations,evolutionNote,consultation,requestedBedId};
    const requestDigest=digest(input);
    const client=await pool.connect();
    try {
      await client.query("BEGIN");
      const command=await startCommand(client,key,"journey.create",requestDigest);
      if(command.replayed) {
        await client.query("COMMIT");
        return {status:200,body:{environment:"SYNTHETIC_ONLY",replayed:true,data:command.response}};
      }
      await ensureHospitalServiceExists(client,hospitalId,serviceId);
      const patientId=randomUUID();
      const encounterId=randomUUID();
      const patientReference="SYN-"+patientId.toUpperCase();
      await client.query(
        "INSERT INTO synthetic_demo.patients(patient_id,patient_reference,age_years,sex_at_registration) VALUES($1,$2,$3,$4)",
        [patientId,patientReference,age,sex]
      );
      await client.query(
        "INSERT INTO synthetic_demo.encounters(encounter_id,patient_id,hospital_id,status,triage_acuity) VALUES($1,$2,$3,'registered',$4)",
        [encounterId,patientId,hospitalId,acuity]
      );
      const events=[];
      events.push(await appendEvent(client,encounterId,"patient.registered",role,{patientReference,classification:"SYNTHETIC_ONLY"}));
      events.push(await appendEvent(client,encounterId,"encounter.registered",role,{status:"registered"}));
      await updateEncounter(client,encounterId,{status:"triaged",triageAcuity:acuity});
      events.push(await appendEvent(client,encounterId,"encounter.triaged",role,{acuity,classification:"SYNTHETIC_ONLY"}));
      await updateEncounter(client,encounterId,{status:"service_assigned",serviceId});
      events.push(await appendEvent(client,encounterId,"encounter.service_assigned",role,{serviceId}));
      const bedResult=await client.query(
        "SELECT bed_id,bed_code FROM synthetic_demo.beds WHERE hospital_id=$1 AND service_id=$2 AND status='available' AND ($3::uuid IS NULL OR bed_id=$3::uuid) ORDER BY bed_code LIMIT 1 FOR UPDATE SKIP LOCKED",
        [hospitalId,serviceId,requestedBedId]
      );
      if(bedResult.rowCount!==1) throw fail(409,"NO_SYNTHETIC_BED_AVAILABLE","No hay una cama sintética disponible para ese servicio.");
      const bed=bedResult.rows[0];
      await client.query("UPDATE synthetic_demo.beds SET status='occupied',updated_at=now() WHERE bed_id=$1 AND status='available'",[bed.bed_id]);
      await client.query("INSERT INTO synthetic_demo.bed_assignments(assignment_id,encounter_id,hospital_id,bed_id) VALUES($1,$2,$3,$4)",[randomUUID(),encounterId,hospitalId,bed.bed_id]);
      await updateEncounter(client,encounterId,{status:"admitted",admittedAt:new Date().toISOString()});
      events.push(await appendEvent(client,encounterId,"encounter.bed_assigned",role,{bedId:bed.bed_id,bedCode:bed.bed_code}));
      await updateEncounter(client,encounterId,{status:"in_care"});
      for(const observation of observations) {
        await client.query(
          "INSERT INTO synthetic_demo.observations(observation_id,encounter_id,metric_code,value_numeric,unit_code) VALUES($1,$2,$3,$4,$5)",
          [randomUUID(),encounterId,observation.metricCode,observation.value,observation.unitCode]
        );
        events.push(await appendEvent(client,encounterId,"observation.recorded",role,observation));
      }
      await client.query(
        "INSERT INTO synthetic_demo.evolutions(evolution_id,encounter_id,note,author_role) VALUES($1,$2,$3,$4)",
        [randomUUID(),encounterId,evolutionNote,role]
      );
      events.push(await appendEvent(client,encounterId,"evolution.recorded",role,{classification:"SYNTHETIC_ONLY"}));
      let consultationTask=null;
      if(consultation) {
        await client.query(
          "INSERT INTO synthetic_demo.consultations(consultation_id,encounter_id,specialty_code,status,requested_by_role) VALUES($1,$2,$3,'requested',$4)",
          [randomUUID(),encounterId,consultation,role]
        );
        events.push(await appendEvent(client,encounterId,"consultation.requested",role,{specialtyCode:consultation}));
        consultationTask=await createConsultationFollowUpTask(client,{
          encounterId,
          patientReference,
          hospitalId,
          serviceId
        },consultation,role);
      }
      const reviewerRole=REVIEW_ROLES.has(role)?role:"director";
      const reviewNote="Checkpoint de revisión de demostración. No constituye interpretación ni atestación clínica.";
      await client.query(
        "INSERT INTO synthetic_demo.professional_reviews(review_id,encounter_id,review_decision,reviewer_role,note) VALUES($1,$2,'deferred',$3,$4)",
        [randomUUID(),encounterId,reviewerRole,reviewNote]
      );
      events.push(await appendEvent(client,encounterId,"review.simulated_deferred",reviewerRole,{clinicalAttestation:false,reviewType:"SIMULATED_DEMO_ROLE_REVIEW"}));
      await updateEncounter(client,encounterId,{status:"reviewed"});
      events.push(await appendEvent(client,encounterId,"encounter.reviewed",reviewerRole,{clinicalAttestation:false}));
      const response={
        patient:{id:patientId,reference:patientReference,ageYears:age,sexAtRegistration:sex},
        encounter:{id:encounterId,status:"reviewed",triageAcuity:acuity},
        hospital:{id:hospitalId},
        service:{id:serviceId},
        bed:{id:bed.bed_id,code:bed.bed_code},
        eventCount:events.length,
        events,
        review:{decision:"deferred",reviewType:"SIMULATED_DEMO_ROLE_REVIEW",clinicalAttestation:false},
        consultationTask,
        classification:"SYNTHETIC_ONLY"
      };
      await finishCommand(client,key,response);
      await client.query("COMMIT");
      return {status:201,body:{environment:"SYNTHETIC_ONLY",replayed:false,data:response}};
    } catch(error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally { client.release(); }
  }

  async function transferJourney(encounterId,body,role) {
    if(!ADMISSION_ROLES.has(role)) throw fail(403,"DEMO_ROLE_FORBIDDEN","El perfil DEMO seleccionado no puede ejecutar traslados sintéticos.");
    assertFields(body,new Set(["destinationHospitalId","destinationServiceId","idempotencyKey"]));
    const destinationHospitalId=textField(body.destinationHospitalId,"destinationHospitalId",3,100);
    const destinationServiceId=textField(body.destinationServiceId,"destinationServiceId",3,140);
    const key=idempotency(body.idempotencyKey);
    const input={encounterId,destinationHospitalId,destinationServiceId};
    const requestDigest=digest(input);
    const client=await pool.connect();
    try {
      await client.query("BEGIN");
      const command=await startCommand(client,key,"journey.transfer",requestDigest);
      if(command.replayed){await client.query("COMMIT");return {status:200,body:{environment:"SYNTHETIC_ONLY",replayed:true,data:command.response}};}
      const encounter=await lockEncounter(client,encounterId);
      if(["discharged","cancelled"].includes(encounter.status)) throw fail(409,"TERMINAL_ENCOUNTER","No se puede trasladar un encuentro cerrado.");
      if(encounter.hospital_id===destinationHospitalId) throw fail(409,"SAME_HOSPITAL_TRANSFER","El hospital destino debe ser distinto.");
      await ensureHospitalServiceExists(client,destinationHospitalId,destinationServiceId);
      const sourceBed=await lockActiveBed(client,encounterId);
      const target=await client.query(
        "SELECT bed_id,bed_code FROM synthetic_demo.beds WHERE hospital_id=$1 AND service_id=$2 AND status='available' ORDER BY bed_code LIMIT 1 FOR UPDATE SKIP LOCKED",
        [destinationHospitalId,destinationServiceId]
      );
      if(target.rowCount!==1) throw fail(409,"DESTINATION_BED_UNAVAILABLE","No hay cama disponible en el hospital destino.");
      const targetBed=target.rows[0];
      await client.query("UPDATE synthetic_demo.bed_assignments SET released_at=now() WHERE assignment_id=$1 AND released_at IS NULL",[sourceBed.assignment_id]);
      await client.query("UPDATE synthetic_demo.beds SET status='available',updated_at=now() WHERE bed_id=$1",[sourceBed.bed_id]);
      await client.query("UPDATE synthetic_demo.beds SET status='occupied',updated_at=now() WHERE bed_id=$1 AND status='available'",[targetBed.bed_id]);
      await client.query("INSERT INTO synthetic_demo.bed_assignments(assignment_id,encounter_id,hospital_id,bed_id) VALUES($1,$2,$3,$4)",[randomUUID(),encounterId,destinationHospitalId,targetBed.bed_id]);
      await client.query("INSERT INTO synthetic_demo.transfers(transfer_id,encounter_id,source_hospital_id,destination_hospital_id,source_bed_id,destination_bed_id) VALUES($1,$2,$3,$4,$5,$6)",[randomUUID(),encounterId,encounter.hospital_id,destinationHospitalId,sourceBed.bed_id,targetBed.bed_id]);
      await client.query("UPDATE synthetic_demo.encounters SET hospital_id=$2,service_id=$3,record_version=record_version+1,updated_at=now() WHERE encounter_id=$1",[encounterId,destinationHospitalId,destinationServiceId]);
      const event=await appendEvent(client,encounterId,"encounter.transferred",role,{sourceHospitalId:encounter.hospital_id,destinationHospitalId,sourceBedId:sourceBed.bed_id,destinationBedId:targetBed.bed_id});
      const response={encounterId,sourceHospitalId:encounter.hospital_id,destinationHospitalId,sourceBed:{id:sourceBed.bed_id,code:sourceBed.bed_code},destinationBed:{id:targetBed.bed_id,code:targetBed.bed_code},event,classification:"SYNTHETIC_ONLY"};
      await finishCommand(client,key,response);
      await client.query("COMMIT");
      return {status:201,body:{environment:"SYNTHETIC_ONLY",replayed:false,data:response}};
    } catch(error) {
      try {await client.query("ROLLBACK");}catch{}
      throw error;
    } finally {client.release();}
  }

  async function createDischargeFollowUpTask(client, encounter, actorRole) {
    const taskKey = "TASK-ENCOUNTER-DISCHARGE-" + encounter.encounter_id;
    const inserted = await client.query(
      "INSERT INTO synthetic_demo.tasks " +
      "(task_id,task_key,hospital_id,service_id,encounter_id,category,title,related_reference,assigned_role,priority,status,due_at,record_version,classification,created_by_role) " +
      "VALUES ($1,$2,$3,$4,$5,'quality',$6,$7,'quality','normal','open',now()+INTERVAL '24 hours',1,'SYNTHETIC_ONLY',$8) " +
      "ON CONFLICT (task_key) DO NOTHING RETURNING task_id",
      [
        randomUUID(),
        taskKey,
        encounter.hospital_id,
        encounter.service_id,
        encounter.encounter_id,
        "Verificar consistencia administrativa posterior al egreso",
        encounter.patient_reference,
        actorRole
      ]
    );
    if (inserted.rowCount === 0) {
      const existing = await client.query(
        "SELECT task_id,task_key,status,record_version FROM synthetic_demo.tasks WHERE task_key=$1",
        [taskKey]
      );
      if (existing.rowCount !== 1) {
        throw fail(500,"DISCHARGE_FOLLOW_UP_TASK_MISSING","No se pudo reconciliar la tarea posterior al egreso.");
      }
      return {
        id: existing.rows[0].task_id,
        taskKey: existing.rows[0].task_key,
        status: existing.rows[0].status,
        recordVersion: existing.rows[0].record_version,
        created: false
      };
    }

    const taskId = inserted.rows[0].task_id;
    await client.query(
      "INSERT INTO synthetic_demo.task_events " +
      "(event_id,task_id,event_version,event_type,actor_role,payload) " +
      "VALUES ($1,$2,1,'task.created','system',$3::jsonb)",
      [
        randomUUID(),
        taskId,
        JSON.stringify({
          category:"quality",
          assignedRole:"quality",
          priority:"normal",
          recordVersion:1,
          sourceEvent:"encounter.discharged",
          sourceEncounterId:encounter.encounter_id,
          classification:"SYNTHETIC_ONLY"
        })
      ]
    );
    return {
      id: taskId,
      taskKey,
      status:"open",
      recordVersion:1,
      created:true
    };
  }

  async function dischargeJourney(encounterId,body,role) {
    if(!ADMISSION_ROLES.has(role)) throw fail(403,"DEMO_ROLE_FORBIDDEN","El perfil DEMO seleccionado no puede ejecutar egresos sintéticos.");
    assertFields(body,new Set(["idempotencyKey","dischargeSummary"]));
    const key=idempotency(body.idempotencyKey);
    const summary=textField(body.dischargeSummary??"Egreso simulado completado.","dischargeSummary",1,1000);
    const requestDigest=digest({encounterId,summary});
    const client=await pool.connect();
    try {
      await client.query("BEGIN");
      const command=await startCommand(client,key,"journey.discharge",requestDigest);
      if(command.replayed){await client.query("COMMIT");return {status:200,body:{environment:"SYNTHETIC_ONLY",replayed:true,data:command.response}};}
      const encounter=await lockEncounter(client,encounterId);
      if(encounter.status!=="reviewed"&&encounter.status!=="in_care") throw fail(409,"INVALID_DISCHARGE_STATE","El encuentro debe estar en revisión o atención antes del egreso.");
      const active=await lockActiveBed(client,encounterId);
      await client.query("UPDATE synthetic_demo.bed_assignments SET released_at=now() WHERE assignment_id=$1",[active.assignment_id]);
      await client.query("UPDATE synthetic_demo.beds SET status='available',updated_at=now() WHERE bed_id=$1",[active.bed_id]);
      await updateEncounter(client,encounterId,{status:"discharged",dischargedAt:new Date().toISOString()});
      const event=await appendEvent(client,encounterId,"encounter.discharged",role,{summary,bedReleased:active.bed_code});
      const followUpTask=await createDischargeFollowUpTask(client,encounter,role);
      const response={
        encounterId,
        status:"discharged",
        releasedBed:{id:active.bed_id,code:active.bed_code},
        event,
        followUpTask,
        classification:"SYNTHETIC_ONLY"
      };
      await finishCommand(client,key,response);
      await client.query("COMMIT");
      return {status:201,body:{environment:"SYNTHETIC_ONLY",replayed:false,data:response}};
    } catch(error) {
      try {await client.query("ROLLBACK");}catch{}
      throw error;
    } finally {client.release();}
  }


  function parseWorkforceShiftDate(value) {
    const date = textField(value, "shiftDate", 10, 10);
    const parts = date.split("-");
    if (parts.length !== 3 || parts[0].length !== 4 || parts[1].length !== 2 || parts[2].length !== 2 ||
        parts.some(part => !Number.isInteger(Number(part))) ||
        !Number.isFinite(Date.parse(date + "T00:00:00Z")) ||
        new Date(date + "T00:00:00Z").toISOString().slice(0, 10) !== date) {
      throw fail(400, "INVALID_SHIFT_DATE", "shiftDate debe ser una fecha calendario válida en formato YYYY-MM-DD.");
    }
    return date;
  }

  function assertWorkforceManager(role) {
    if (!["director", "it_admin"].includes(role)) {
      throw fail(403, "WORKFORCE_DEMO_FORBIDDEN", "Solo los perfiles de dirección o administración TI pueden modificar la programación sintética.");
    }
  }

  async function appendWorkforceEvent(client, assignmentId, memberId, eventType, payload) {
    const version = await client.query(
      "SELECT COALESCE(MAX(event_version),0)::int+1 AS next_version " +
      "FROM synthetic_demo.workforce_events WHERE assignment_id=$1",
      [assignmentId]
    );
    await client.query(
      "INSERT INTO synthetic_demo.workforce_events " +
      "(assignment_id,member_id,event_version,event_type,payload) VALUES ($1,$2,$3,$4,$5::jsonb)",
      [assignmentId, memberId, version.rows[0].next_version, eventType, JSON.stringify(payload)]
    );
    return { eventVersion: version.rows[0].next_version, eventType, classification: "SYNTHETIC_ONLY" };
  }

  async function lockWorkforceMember(client, memberId) {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
      ["synthetic-workforce-member:" + memberId]
    );
  }

  async function lockWorkforceTarget(client, hospitalId, serviceId, shiftCode, roleCode, shiftDate, excludeAssignmentId = null) {
    const lockKey = ["synthetic-workforce-target",hospitalId,serviceId,shiftCode,roleCode].join(":");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
      [lockKey]
    );
    const target = await client.query(
      "SELECT planned_positions FROM synthetic_demo.workforce_planning_targets " +
      "WHERE hospital_id=$1 AND service_id=$2 AND shift_code=$3 AND workforce_role_code=$4",
      [hospitalId, serviceId, shiftCode, roleCode]
    );
    if (target.rowCount !== 1) throw fail(409, "WORKFORCE_TARGET_NOT_DEFINED", "No existe una meta sintética para ese servicio, turno y rol.");
    const current = await client.query(
      "SELECT COUNT(*)::int AS assigned_positions FROM synthetic_demo.workforce_assignments " +
      "WHERE hospital_id=$1 AND service_id=$2 AND shift_date=$3::date AND shift_code=$4 " +
      "AND workforce_role_code=$5 AND status='assigned' AND ($6::uuid IS NULL OR assignment_id<>$6::uuid)",
      [hospitalId, serviceId, shiftDate, shiftCode, roleCode, excludeAssignmentId]
    );
    if (current.rows[0].assigned_positions >= target.rows[0].planned_positions) {
      throw fail(409, "WORKFORCE_TARGET_FULL", "La meta de dotación del escenario ya está cubierta para ese turno y rol.");
    }
  }

  async function assertNoWorkforceShiftOverlap(client, memberId, shiftDate, shiftCode, excludeAssignmentId = null) {
    const overlap = await client.query(
      "SELECT existing.assignment_id FROM synthetic_demo.workforce_assignments existing " +
      "JOIN synthetic_demo.workforce_shifts existing_shift ON existing_shift.shift_code=existing.shift_code " +
      "JOIN synthetic_demo.workforce_shifts requested_shift ON requested_shift.shift_code=$3 " +
      "WHERE existing.member_id=$1 AND existing.status IN ('assigned','absent') " +
      "AND ($4::uuid IS NULL OR existing.assignment_id<>$4::uuid) " +
      "AND (existing.shift_date + existing_shift.starts_at) < " +
      "($2::date + requested_shift.ends_at + CASE WHEN requested_shift.ends_next_day THEN INTERVAL '1 day' ELSE INTERVAL '0' END) " +
      "AND ($2::date + requested_shift.starts_at) < " +
      "(existing.shift_date + existing_shift.ends_at + CASE WHEN existing_shift.ends_next_day THEN INTERVAL '1 day' ELSE INTERVAL '0' END) " +
      "LIMIT 1",
      [memberId, shiftDate, shiftCode, excludeAssignmentId]
    );
    if (overlap.rowCount) {
      throw fail(409, "WORKFORCE_SHIFT_OVERLAP", "La persona sintética ya tiene una asignación activa cuyo intervalo se solapa con el turno solicitado.");
    }
  }

  async function workforceProjection() {
    const dateResult = await pool.query("SELECT CURRENT_DATE::text AS shift_date");
    const shiftDate = dateResult.rows[0].shift_date;
    const [rosterResult, slotResult] = await Promise.all([
      pool.query(
        "SELECT hospital_id,COUNT(*)::int AS registered_staff_count " +
        "FROM synthetic_demo.workforce_members WHERE status='active' GROUP BY hospital_id"
      ),
      pool.query(
        "SELECT h.hospital_id,h.name AS hospital_name,h.short_name,h.provider,h.provider_code," +
        "s.service_id,s.service_code,s.name AS service_name,sh.shift_code,sh.label AS shift_label," +
        "to_char(sh.starts_at,'HH24:MI') AS starts_at,to_char(sh.ends_at,'HH24:MI') AS ends_at," +
        "sh.ends_next_day,t.workforce_role_code,t.planned_positions,t.target_basis,t.model_version," +
        "COUNT(a.assignment_id) FILTER (WHERE a.status='assigned')::int AS assigned_positions," +
        "COUNT(a.assignment_id) FILTER (WHERE a.status='absent')::int AS absent_positions " +
        "FROM synthetic_demo.workforce_planning_targets t " +
        "JOIN synthetic_demo.hospitals h ON h.hospital_id=t.hospital_id " +
        "JOIN synthetic_demo.services s ON s.hospital_id=t.hospital_id AND s.service_id=t.service_id " +
        "JOIN synthetic_demo.workforce_shifts sh ON sh.shift_code=t.shift_code " +
        "LEFT JOIN synthetic_demo.workforce_assignments a ON a.hospital_id=t.hospital_id " +
        "AND a.service_id=t.service_id AND a.shift_code=t.shift_code " +
        "AND a.workforce_role_code=t.workforce_role_code AND a.shift_date=$1::date " +
        "WHERE h.classification='SYNTHETIC_ONLY' " +
        "GROUP BY h.hospital_id,h.name,h.short_name,h.provider,h.provider_code," +
        "s.service_id,s.service_code,s.name,sh.shift_code,sh.label,sh.starts_at,sh.ends_at,sh.ends_next_day," +
        "t.workforce_role_code,t.planned_positions,t.target_basis,t.model_version " +
        "ORDER BY h.provider_code,s.service_code,sh.starts_at,t.workforce_role_code",
        [shiftDate]
      )
    ]);
    const rosterCounts = new Map(rosterResult.rows.map(row => [row.hospital_id, row.registered_staff_count]));
    const facilities = new Map();
    for (const row of slotResult.rows) {
      if (!facilities.has(row.hospital_id)) {
        facilities.set(row.hospital_id, {
          hospitalId: row.hospital_id,
          hospitalName: row.hospital_name,
          shortName: row.short_name,
          provider: row.provider,
          providerCode: row.provider_code,
          registeredStaffCount: rosterCounts.get(row.hospital_id) || 0,
          services: [],
          totals: { assignedPositions: 0, plannedPositions: 0, absentPositions: 0, unfilledPositions: 0 }
        });
      }
      const facility = facilities.get(row.hospital_id);
      let service = facility.services.find(item => item.serviceId === row.service_id);
      if (!service) {
        service = { serviceId: row.service_id, serviceCode: row.service_code, serviceName: row.service_name, shifts: [] };
        facility.services.push(service);
      }
      let shift = service.shifts.find(item => item.shiftCode === row.shift_code);
      if (!shift) {
        shift = {
          shiftCode: row.shift_code,
          shiftLabel: row.shift_label,
          startsAt: row.starts_at,
          endsAt: row.ends_at,
          endsNextDay: row.ends_next_day,
          roles: []
        };
        service.shifts.push(shift);
      }
      const planned = row.planned_positions;
      const assigned = row.assigned_positions;
      const absent = row.absent_positions;
      const unfilled = Math.max(0, planned - assigned);
      shift.roles.push({
        roleCode: row.workforce_role_code,
        plannedPositions: planned,
        assignedPositions: assigned,
        absentPositions: absent,
        unfilledPositions: unfilled,
        targetBasis: row.target_basis,
        modelVersion: row.model_version
      });
      facility.totals.plannedPositions += planned;
      facility.totals.assignedPositions += assigned;
      facility.totals.absentPositions += absent;
      facility.totals.unfilledPositions += unfilled;
    }
    const hospitals = Array.from(facilities.values()).map(facility => ({
      ...facility,
      totals: {
        ...facility.totals,
        coveragePercent: facility.totals.plannedPositions
          ? Math.round(1000 * facility.totals.assignedPositions / facility.totals.plannedPositions) / 10
          : null
      }
    }));
    const totals = hospitals.reduce((sum, facility) => ({
      registeredStaffCount: sum.registeredStaffCount + facility.registeredStaffCount,
      assignedPositions: sum.assignedPositions + facility.totals.assignedPositions,
      plannedPositions: sum.plannedPositions + facility.totals.plannedPositions,
      absentPositions: sum.absentPositions + facility.totals.absentPositions,
      unfilledPositions: sum.unfilledPositions + facility.totals.unfilledPositions
    }), { registeredStaffCount: 0, assignedPositions: 0, plannedPositions: 0, absentPositions: 0, unfilledPositions: 0 });
    totals.coveragePercent = totals.plannedPositions
      ? Math.round(1000 * totals.assignedPositions / totals.plannedPositions) / 10
      : null;
    return {
      classification: "SYNTHETIC_ONLY",
      sourceSchema: "synthetic_demo",
      projectionVersion: "medflow.synthetic-workforce.coverage.v1",
      period: { kind: "shift_date", shiftDate },
      geography: { level: "facility", facilityCount: hospitals.length },
      totals,
      hospitals,
      provenance: {
        sourceTables: [
          "synthetic_demo.workforce_members",
          "synthetic_demo.workforce_assignments",
          "synthetic_demo.workforce_planning_targets",
          "synthetic_demo.workforce_shifts",
          "synthetic_demo.services",
          "synthetic_demo.hospitals"
        ],
        method: "assignedPositions / plannedPositions * 100",
        targetBasis: "SYNTHETIC_DEMO_SCENARIO_PARAMETER",
        modelVersion: "medflow.synthetic-workforce-coverage.v1",
        snapshotAt: new Date().toISOString(),
        classification: "SYNTHETIC_ONLY"
      },
      limitations: [
        "El padrón es una muestra sintética y no contiene identidades, cédulas, credenciales ni datos laborales reales.",
        "Las metas de un médico y dos integrantes de enfermería por servicio y turno son parámetros ilustrativos del escenario, no estándares normativos ni plantillas aprobadas.",
        "El porcentaje representa posiciones asignadas frente a posiciones planeadas por el escenario; no demuestra suficiencia, calidad ni seguridad de la atención.",
        "Esta proyección no consulta identity.workforce_assignments ni otros registros institucionales."
      ]
    };
  }

  async function assignWorkforceMember(body, role) {
    assertWorkforceManager(role);
    assertFields(body, new Set(["memberReference","serviceId","shiftDate","shiftCode","idempotencyKey"]));
    const memberReference = textField(body.memberReference, "memberReference", 8, 100);
    const serviceId = textField(body.serviceId, "serviceId", 3, 140);
    const shiftDate = parseWorkforceShiftDate(body.shiftDate);
    const shiftCode = textField(body.shiftCode, "shiftCode", 3, 16);
    if (!new Set(["DAY","EVENING","NIGHT"]).has(shiftCode)) throw fail(400, "INVALID_SHIFT_CODE", "shiftCode no está en el catálogo sintético.");
    const key = idempotency(body.idempotencyKey);
    const requestDigest = digest({ memberReference, serviceId, shiftDate, shiftCode });
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const command = await startCommand(client, key, "workforce.assignment.create", requestDigest);
      if (command.replayed) {
        await client.query("COMMIT");
        return { status: 200, body: { environment: "SYNTHETIC_ONLY", replayed: true, data: command.response } };
      }
      const memberSnapshot = await client.query(
        "SELECT member_id FROM synthetic_demo.workforce_members WHERE staff_reference=$1 AND status='active'",
        [memberReference]
      );
      if (memberSnapshot.rowCount !== 1) throw fail(404, "WORKFORCE_MEMBER_NOT_FOUND", "No existe una persona activa en el roster sintético.");
      await lockWorkforceMember(client, memberSnapshot.rows[0].member_id);
      const memberResult = await client.query(
        "SELECT member_id,hospital_id,staff_reference,workforce_role_code FROM synthetic_demo.workforce_members " +
        "WHERE member_id=$1 AND staff_reference=$2 AND status='active'",
        [memberSnapshot.rows[0].member_id, memberReference]
      );
      if (memberResult.rowCount !== 1) throw fail(409, "WORKFORCE_MEMBER_INACTIVE", "La persona dejó de estar activa en el roster.");
      const member = memberResult.rows[0];
      const service = await client.query(
        "SELECT hospital_id FROM synthetic_demo.services WHERE service_id=$1",
        [serviceId]
      );
      if (service.rowCount !== 1) throw fail(404, "SERVICE_NOT_FOUND", "El servicio sintético solicitado no existe.");
      if (service.rows[0].hospital_id !== member.hospital_id) {
        throw fail(409, "WORKFORCE_FACILITY_MISMATCH", "La persona y el servicio deben pertenecer al mismo hospital sintético.");
      }
      await lockWorkforceTarget(client, member.hospital_id, serviceId, shiftCode, member.workforce_role_code, shiftDate);
      await assertNoWorkforceShiftOverlap(client, member.member_id, shiftDate, shiftCode);
      const inserted = await client.query(
        "INSERT INTO synthetic_demo.workforce_assignments " +
        "(hospital_id,service_id,member_id,workforce_role_code,shift_date,shift_code,status,created_by_role) " +
        "VALUES ($1,$2,$3,$4,$5::date,$6,'assigned',$7) " +
        "RETURNING assignment_id,record_version,status",
        [member.hospital_id, serviceId, member.member_id, member.workforce_role_code, shiftDate, shiftCode, role]
      );
      const event = await appendWorkforceEvent(client, inserted.rows[0].assignment_id, member.member_id, "assignment.created", {
        hospitalId: member.hospital_id, serviceId, shiftDate, shiftCode,
        workforceRoleCode: member.workforce_role_code, actorRole: role
      });
      const response = {
        assignment: {
          id: inserted.rows[0].assignment_id,
          memberReference: member.staff_reference,
          hospitalId: member.hospital_id,
          serviceId,
          shiftDate,
          shiftCode,
          workforceRoleCode: member.workforce_role_code,
          status: inserted.rows[0].status,
          recordVersion: inserted.rows[0].record_version
        },
        event,
        classification: "SYNTHETIC_ONLY"
      };
      await finishCommand(client, key, response);
      await client.query("COMMIT");
      return { status: 201, body: { environment: "SYNTHETIC_ONLY", replayed: false, data: response } };
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async function reassignWorkforceMember(assignmentId, body, role) {
    assertWorkforceManager(role);
    assertFields(body, new Set(["serviceId","shiftDate","shiftCode","idempotencyKey"]));
    const serviceId = textField(body.serviceId, "serviceId", 3, 140);
    const shiftDate = parseWorkforceShiftDate(body.shiftDate);
    const shiftCode = textField(body.shiftCode, "shiftCode", 3, 16);
    if (!new Set(["DAY","EVENING","NIGHT"]).has(shiftCode)) throw fail(400, "INVALID_SHIFT_CODE", "shiftCode no está en el catálogo sintético.");
    const key = idempotency(body.idempotencyKey);
    const input = { assignmentId, serviceId, shiftDate, shiftCode };
    const requestDigest = digest(input);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const command = await startCommand(client, key, "workforce.assignment.reassign", requestDigest);
      if (command.replayed) {
        await client.query("COMMIT");
        return { status: 200, body: { environment: "SYNTHETIC_ONLY", replayed: true, data: command.response } };
      }
      const assignmentSnapshot = await client.query(
        "SELECT member_id FROM synthetic_demo.workforce_assignments WHERE assignment_id=$1",
        [assignmentId]
      );
      if (assignmentSnapshot.rowCount !== 1) throw fail(404, "WORKFORCE_ASSIGNMENT_NOT_FOUND", "La asignación sintética no existe.");
      await lockWorkforceMember(client, assignmentSnapshot.rows[0].member_id);
      const assignmentResult = await client.query(
        "SELECT assignment_id,hospital_id,service_id,member_id,workforce_role_code,shift_date::text,shift_code,status,record_version " +
        "FROM synthetic_demo.workforce_assignments WHERE assignment_id=$1 FOR UPDATE",
        [assignmentId]
      );
      if (assignmentResult.rowCount !== 1) throw fail(404, "WORKFORCE_ASSIGNMENT_NOT_FOUND", "La asignación sintética no existe.");
      const assignment = assignmentResult.rows[0];
      if (assignment.status !== "assigned") throw fail(409, "WORKFORCE_ASSIGNMENT_NOT_ACTIVE", "Solo se pueden reprogramar asignaciones activas.");
      if (assignment.member_id !== assignmentSnapshot.rows[0].member_id) throw fail(409, "WORKFORCE_ASSIGNMENT_CONFLICT", "El titular de la asignación cambió durante la reprogramación.");
      const memberResult = await client.query(
        "SELECT member_id,hospital_id,staff_reference FROM synthetic_demo.workforce_members " +
        "WHERE member_id=$1 AND status='active'",
        [assignment.member_id]
      );
      if (memberResult.rowCount !== 1) throw fail(409, "WORKFORCE_MEMBER_INACTIVE", "La persona sintética ya no está activa en el roster.");
      const service = await client.query("SELECT hospital_id FROM synthetic_demo.services WHERE service_id=$1", [serviceId]);
      if (service.rowCount !== 1) throw fail(404, "SERVICE_NOT_FOUND", "El servicio sintético solicitado no existe.");
      if (service.rows[0].hospital_id !== assignment.hospital_id) {
        throw fail(409, "WORKFORCE_FACILITY_MISMATCH", "La reasignación no puede cruzar hospitales.");
      }
      await lockWorkforceTarget(client, assignment.hospital_id, serviceId, shiftCode, assignment.workforce_role_code, shiftDate, assignmentId);
      await assertNoWorkforceShiftOverlap(client, assignment.member_id, shiftDate, shiftCode, assignmentId);
      const updated = await client.query(
        "UPDATE synthetic_demo.workforce_assignments SET service_id=$2,shift_date=$3::date,shift_code=$4," +
        "updated_by_role=$5,record_version=record_version+1,updated_at=now() " +
        "WHERE assignment_id=$1 AND status='assigned' RETURNING assignment_id,record_version,status",
        [assignmentId, serviceId, shiftDate, shiftCode, role]
      );
      if (updated.rowCount !== 1) throw fail(409, "WORKFORCE_ASSIGNMENT_CONFLICT", "La asignación cambió durante la reprogramación.");
      const event = await appendWorkforceEvent(client, assignmentId, assignment.member_id, "assignment.reassigned", {
        hospitalId: assignment.hospital_id,
        from: { serviceId: assignment.service_id, shiftDate: assignment.shift_date, shiftCode: assignment.shift_code },
        to: { serviceId, shiftDate, shiftCode },
        actorRole: role
      });
      const response = {
        assignment: {
          id: assignmentId,
          memberReference: memberResult.rows[0].staff_reference,
          hospitalId: assignment.hospital_id,
          serviceId,
          shiftDate,
          shiftCode,
          workforceRoleCode: assignment.workforce_role_code,
          status: updated.rows[0].status,
          recordVersion: updated.rows[0].record_version
        },
        event,
        classification: "SYNTHETIC_ONLY"
      };
      await finishCommand(client, key, response);
      await client.query("COMMIT");
      return { status: 200, body: { environment: "SYNTHETIC_ONLY", replayed: false, data: response } };
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async function changeWorkforceAssignmentStatus(assignmentId, body, role, nextStatus) {
    assertWorkforceManager(role);
    const allowed = nextStatus === "absent"
      ? new Set(["idempotencyKey","reasonCode"])
      : new Set(["idempotencyKey"]);
    assertFields(body, allowed);
    const key = idempotency(body.idempotencyKey);
    const reasonCode = nextStatus === "absent" ? textField(body.reasonCode, "reasonCode", 3, 40) : null;
    if (reasonCode && !["unplanned_absence","scheduled_leave","training"].includes(reasonCode)) {
      throw fail(400, "INVALID_ABSENCE_REASON", "reasonCode debe ser un código de ausencia sintético permitido.");
    }
    const input = { assignmentId, nextStatus, reasonCode };
    const requestDigest = digest(input);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const commandType = nextStatus === "absent" ? "workforce.assignment.absence" : "workforce.assignment.release";
      const command = await startCommand(client, key, commandType, requestDigest);
      if (command.replayed) {
        await client.query("COMMIT");
        return { status: 200, body: { environment: "SYNTHETIC_ONLY", replayed: true, data: command.response } };
      }
      const assignmentSnapshot = await client.query(
        "SELECT member_id FROM synthetic_demo.workforce_assignments WHERE assignment_id=$1",
        [assignmentId]
      );
      if (assignmentSnapshot.rowCount !== 1) throw fail(404, "WORKFORCE_ASSIGNMENT_NOT_FOUND", "La asignación sintética no existe.");
      await lockWorkforceMember(client, assignmentSnapshot.rows[0].member_id);
      const current = await client.query(
        "SELECT assignment_id,member_id,hospital_id,service_id,workforce_role_code,shift_date::text,shift_code,status,record_version " +
        "FROM synthetic_demo.workforce_assignments WHERE assignment_id=$1 FOR UPDATE",
        [assignmentId]
      );
      if (current.rowCount !== 1) throw fail(404, "WORKFORCE_ASSIGNMENT_NOT_FOUND", "La asignación sintética no existe.");
      if (current.rows[0].member_id !== assignmentSnapshot.rows[0].member_id) throw fail(409, "WORKFORCE_ASSIGNMENT_CONFLICT", "El titular de la asignación cambió durante la actualización.");
      if (current.rows[0].status !== "assigned") throw fail(409, "WORKFORCE_ASSIGNMENT_NOT_ACTIVE", "Solo una asignación activa puede marcarse como ausencia o liberarse.");
      const updated = await client.query(
        "UPDATE synthetic_demo.workforce_assignments SET status=$2,updated_by_role=$3," +
        "record_version=record_version+1,updated_at=now() WHERE assignment_id=$1 AND status='assigned' " +
        "RETURNING assignment_id,record_version,status",
        [assignmentId, nextStatus, role]
      );
      if (updated.rowCount !== 1) throw fail(409, "WORKFORCE_ASSIGNMENT_CONFLICT", "La asignación cambió durante la actualización.");
      const eventType = nextStatus === "absent" ? "assignment.absence_recorded" : "assignment.released";
      const event = await appendWorkforceEvent(client, assignmentId, current.rows[0].member_id, eventType, {
        hospitalId: current.rows[0].hospital_id,
        serviceId: current.rows[0].service_id,
        shiftDate: current.rows[0].shift_date,
        shiftCode: current.rows[0].shift_code,
        workforceRoleCode: current.rows[0].workforce_role_code,
        reasonCode,
        actorRole: role
      });
      const response = {
        assignment: {
          id: assignmentId,
          hospitalId: current.rows[0].hospital_id,
          serviceId: current.rows[0].service_id,
          shiftDate: current.rows[0].shift_date,
          shiftCode: current.rows[0].shift_code,
          workforceRoleCode: current.rows[0].workforce_role_code,
          status: updated.rows[0].status,
          recordVersion: updated.rows[0].record_version
        },
        event,
        classification: "SYNTHETIC_ONLY"
      };
      await finishCommand(client, key, response);
      await client.query("COMMIT");
      return { status: 200, body: { environment: "SYNTHETIC_ONLY", replayed: false, data: response } };
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }


  const TASK_PRIORITY_LABELS = Object.freeze({
    critical: "Crítica",
    high: "Alta",
    normal: "Normal",
    low: "Baja"
  });
  const TASK_ROLE_LABELS = Object.freeze({
    director: "Dirección",
    doctor: "Médico",
    nurse: "Enfermería",
    admissions: "Admisión",
    medical_records: "Archivo clínico",
    quality: "Calidad",
    pharmacy: "Farmacia",
    it_admin: "Administración TI",
    social_work: "Trabajo social",
    specialist: "Especialista"
  });
  const TASK_TRANSITIONS = Object.freeze({
    open: new Set(["in_progress", "blocked", "cancelled"]),
    in_progress: new Set(["open", "blocked", "completed", "cancelled"]),
    blocked: new Set(["open", "in_progress", "cancelled"]),
    completed: new Set(),
    cancelled: new Set()
  });
  const TASK_REASON_CODES = new Set(["demo_user_action", "supervisor_reassignment", "operational_review", "resolution"]);

  async function listTasks(page = null) {
    const cursor = page?.cursor
      ? decodeReadCursor(page.cursor, [
        "statusRank", "priorityRank", "dueAtNull", "dueAtOrder", "createdAt", "taskKey"
      ])
      : null;
    if (cursor && (
      !Number.isInteger(cursor.statusRank) || cursor.statusRank < 1 || cursor.statusRank > 5 ||
      !Number.isInteger(cursor.priorityRank) || cursor.priorityRank < 1 || cursor.priorityRank > 4 ||
      typeof cursor.dueAtNull !== "boolean" ||
      typeof cursor.dueAtOrder !== "string" ||
      (cursor.dueAtOrder !== "infinity" && !Number.isFinite(Date.parse(cursor.dueAtOrder))) ||
      typeof cursor.createdAt !== "string" || !Number.isFinite(Date.parse(cursor.createdAt)) ||
      typeof cursor.taskKey !== "string" || cursor.taskKey.length < 8 || cursor.taskKey.length > 128
    )) {
      const error = new Error("El cursor de la bandeja de tareas no es válido.");
      error.status = 400;
      error.code = "INVALID_PAGE_CURSOR";
      throw error;
    }

    const statusOrder = "CASE t.status WHEN 'open' THEN 1 WHEN 'in_progress' THEN 2 WHEN 'blocked' THEN 3 WHEN 'completed' THEN 4 ELSE 5 END";
    const priorityOrder = "CASE t.priority WHEN 'critical' THEN 1 WHEN 'high' THEN 2 WHEN 'normal' THEN 3 ELSE 4 END";
    const dueAtOrder = "COALESCE(t.due_at, 'infinity'::timestamptz)";
    const cursorOrder = "(" + statusOrder + "," + priorityOrder + ",(t.due_at IS NULL)," +
      dueAtOrder + ",t.created_at,t.task_key)";
    const values = cursor
      ? [
        cursor.statusRank,
        cursor.priorityRank,
        cursor.dueAtNull,
        cursor.dueAtOrder,
        cursor.createdAt,
        cursor.taskKey
      ]
      : [];
    const cursorFilter = cursor
      ? " WHERE " + cursorOrder + " > ($1::integer,$2::integer,$3::boolean,$4::timestamptz,$5::timestamptz,$6::text)"
      : "";
    if (page) values.push(page.limit + 1);
    const limitClause = page ? " LIMIT $" + String(values.length) : "";

    const result = await pool.query(
      "SELECT t.task_id,t.task_key,t.hospital_id,h.short_name AS hospital_short_name,t.service_id,s.name AS service_name," +
      "t.category,t.title,t.related_reference,t.encounter_id,t.assigned_role,t.priority,t.status,t.due_at,t.record_version," +
      "t.classification,t.created_at,t.created_at::text AS created_at_cursor," +
      "t.due_at::text AS due_at_cursor,t.updated_at " +
      "FROM synthetic_demo.tasks t " +
      "JOIN synthetic_demo.hospitals h ON h.hospital_id=t.hospital_id " +
      "LEFT JOIN synthetic_demo.services s ON s.hospital_id=t.hospital_id AND s.service_id=t.service_id" +
      cursorFilter +
      " ORDER BY " + statusOrder + "," + priorityOrder + ",(t.due_at IS NULL)," +
      dueAtOrder + ",t.created_at,t.task_key" + limitClause,
      values
    );
    const tasks = result.rows.map(row => ({
      id: row.task_id,
      taskKey: row.task_key,
      title: row.title,
      kind: row.category,
      category: row.category,
      patient: row.related_reference,
      relatedReference: row.related_reference,
      encounterId: row.encounter_id,
      owner: TASK_ROLE_LABELS[row.assigned_role] || row.assigned_role,
      assignedRole: row.assigned_role,
      priority: TASK_PRIORITY_LABELS[row.priority] || row.priority,
      priorityCode: row.priority,
      status: row.status,
      hospitalId: row.hospital_id,
      hospitalShortName: row.hospital_short_name,
      serviceId: row.service_id,
      serviceName: row.service_name,
      dueAt: row.due_at,
      recordVersion: row.record_version,
      classification: row.classification,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }));

    if (page) {
      const statusRanks = { open: 1, in_progress: 2, blocked: 3, completed: 4, cancelled: 5 };
      const priorityRanks = { critical: 1, high: 2, normal: 3, low: 4 };
      const cursorRowsByTaskKey = new Map(result.rows.map(row => [row.task_key, row]));
      return paginateReadRows(tasks, page.limit, task => {
        const row = cursorRowsByTaskKey.get(task.taskKey);
        if (!row) throw new Error("Missing source row for synthetic task pagination cursor.");
        return {
          statusRank: statusRanks[task.status],
          priorityRank: priorityRanks[task.priorityCode],
          dueAtNull: row.due_at === null,
          dueAtOrder: row.due_at_cursor ?? "infinity",
          createdAt: row.created_at_cursor,
          taskKey: task.taskKey
        };
      });
    }

    const counts = {
      total: tasks.length,
      open: tasks.filter(task => task.status === "open").length,
      inProgress: tasks.filter(task => task.status === "in_progress").length,
      blocked: tasks.filter(task => task.status === "blocked").length,
      completed: tasks.filter(task => task.status === "completed").length,
      cancelled: tasks.filter(task => task.status === "cancelled").length,
      critical: tasks.filter(task => task.priorityCode === "critical").length,
      high: tasks.filter(task => task.priorityCode === "high").length
    };
    return {
      environment: "SYNTHETIC_ONLY",
      persistence: "postgresql-dedicated-synthetic-schema",
      clinicalCoreWriteback: false,
      projectionVersion: "medflow.synthetic-task-queue.v1",
      sourceSchema: "synthetic_demo",
      sourceTables: ["tasks", "task_events", "hospitals", "services"],
      snapshotAt: new Date().toISOString(),
      counts,
      tasks,
      limitations: [
        "Las tareas son escenarios de demostración y no órdenes clínicas reales.",
        "El selector de rol DEMO no constituye autenticación institucional.",
        "No se envían órdenes, tratamientos ni comunicaciones a sistemas hospitalarios externos."
      ]
    };
  }

  async function taskDetail(taskId) {
    const result = await pool.query(
      "SELECT t.task_id,t.task_key,t.hospital_id,h.short_name AS hospital_short_name,t.service_id,s.name AS service_name," +
      "t.category,t.title,t.related_reference,t.assigned_role,t.priority,t.status,t.due_at,t.record_version," +
      "t.classification,t.created_by_role,t.encounter_id,t.created_at,t.updated_at " +
      "FROM synthetic_demo.tasks t JOIN synthetic_demo.hospitals h ON h.hospital_id=t.hospital_id " +
      "LEFT JOIN synthetic_demo.services s ON s.hospital_id=t.hospital_id AND s.service_id=t.service_id " +
      "WHERE t.task_id=$1",
      [taskId]
    );
    if (result.rowCount !== 1) throw fail(404, "TASK_NOT_FOUND", "La tarea sintética no existe.");
    const events = await pool.query(
      "SELECT event_version,event_type,actor_role,payload,classification,recorded_at " +
      "FROM synthetic_demo.task_events WHERE task_id=$1 ORDER BY event_version",
      [taskId]
    );
    const row = result.rows[0];
    return {
      task: {
        id: row.task_id,
        taskKey: row.task_key,
        title: row.title,
        category: row.category,
        relatedReference: row.related_reference,
        encounterId: row.encounter_id,
        assignedRole: row.assigned_role,
        owner: TASK_ROLE_LABELS[row.assigned_role] || row.assigned_role,
        priority: row.priority,
        status: row.status,
        hospitalId: row.hospital_id,
        hospitalShortName: row.hospital_short_name,
        serviceId: row.service_id,
        serviceName: row.service_name,
        dueAt: row.due_at,
        recordVersion: row.record_version,
        classification: row.classification,
        createdByRole: row.created_by_role,
        createdAt: row.created_at,
        updatedAt: row.updated_at
      },
      events: events.rows
    };
  }

  async function appendTaskEvent(client, taskId, eventType, actorRole, payload) {
    const versionResult = await client.query(
      "SELECT COALESCE(MAX(event_version),0)::int+1 AS next_version FROM synthetic_demo.task_events WHERE task_id=$1",
      [taskId]
    );
    const version = versionResult.rows[0].next_version;
    await client.query(
      "INSERT INTO synthetic_demo.task_events(event_id,task_id,event_version,event_type,actor_role,payload) " +
      "VALUES($1,$2,$3,$4,$5,$6::jsonb)",
      [randomUUID(), taskId, version, eventType, actorRole, JSON.stringify(payload)]
    );
    return { eventVersion: version, eventType, actorRole, classification: "SYNTHETIC_ONLY" };
  }

  async function updateTask(taskId, body, role) {
    if (!["director", "it_admin", "doctor", "nurse", "admissions", "medical_records", "quality", "pharmacy", "social_work", "specialist"].includes(role)) {
      throw fail(403, "TASK_ROLE_FORBIDDEN", "El perfil DEMO no puede gestionar esta bandeja.");
    }
    assertFields(body, new Set(["expectedVersion", "status", "assignedRole", "reasonCode", "idempotencyKey"]));
    const expectedVersion = body.expectedVersion;
    if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
      throw fail(400, "INVALID_TASK_VERSION", "expectedVersion debe ser un entero positivo.");
    }
    const nextStatus = body.status === undefined ? null : body.status;
    if (nextStatus !== null && !["open", "in_progress", "blocked", "completed", "cancelled"].includes(nextStatus)) {
      throw fail(400, "INVALID_TASK_STATUS", "El estado de tarea no está permitido.");
    }
    const nextRole = body.assignedRole === undefined ? null : body.assignedRole;
    if (nextRole !== null && !Object.hasOwn(TASK_ROLE_LABELS, nextRole)) {
      throw fail(400, "INVALID_TASK_ROLE", "El rol responsable no está permitido.");
    }
    if (nextRole !== null && !["director", "it_admin"].includes(role)) {
      throw fail(403, "TASK_REASSIGNMENT_FORBIDDEN", "Solo Dirección o Administración TI puede reasignar tareas en DEMO.");
    }
    const reasonCode = body.reasonCode === undefined ? "demo_user_action" : body.reasonCode;
    if (!TASK_REASON_CODES.has(reasonCode)) {
      throw fail(400, "INVALID_TASK_REASON", "El motivo de transición no está permitido.");
    }
    if (nextStatus === null && nextRole === null) {
      throw fail(400, "EMPTY_TASK_COMMAND", "El comando debe cambiar estado o responsable.");
    }
    const idempotencyKey = idempotency(body.idempotencyKey);
    const request = { taskId, expectedVersion, nextStatus, nextRole, reasonCode };
    const requestDigest = digest(request);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const command = await startCommand(client, idempotencyKey, "task.update", requestDigest);
      if (command.replayed) {
        await client.query("COMMIT");
        return { status: 200, body: { environment: "SYNTHETIC_ONLY", replayed: true, data: command.response } };
      }
      const currentResult = await client.query(
        "SELECT task_id,task_key,assigned_role,status,record_version FROM synthetic_demo.tasks WHERE task_id=$1 FOR UPDATE",
        [taskId]
      );
      if (currentResult.rowCount !== 1) throw fail(404, "TASK_NOT_FOUND", "La tarea sintética no existe.");
      const current = currentResult.rows[0];
      if (!["director", "it_admin"].includes(role) && current.assigned_role !== role) {
        throw fail(403, "TASK_NOT_ASSIGNED_TO_ROLE", "El perfil DEMO no es el responsable actual de esta tarea.");
      }
      if (current.record_version !== expectedVersion) {
        throw fail(409, "STALE_TASK_VERSION", "La tarea cambió desde la última lectura. Actualiza la bandeja antes de volver a intentar.");
      }
      if (nextStatus !== null && nextStatus !== current.status && !TASK_TRANSITIONS[current.status]?.has(nextStatus)) {
        throw fail(409, "INVALID_TASK_TRANSITION", "La transición de estado no está permitida.");
      }
      if (nextRole !== null && nextRole === current.assigned_role) {
        throw fail(409, "TASK_ROLE_UNCHANGED", "La tarea ya está asignada a ese rol.");
      }
      const updated = await client.query(
        "UPDATE synthetic_demo.tasks SET status=COALESCE($2,status),assigned_role=COALESCE($3,assigned_role)," +
        "record_version=record_version+1,updated_at=now() WHERE task_id=$1 AND record_version=$4 " +
        "RETURNING record_version,status,assigned_role",
        [taskId, nextStatus, nextRole, expectedVersion]
      );
      if (updated.rowCount !== 1) throw fail(409, "STALE_TASK_VERSION", "La tarea cambió durante la actualización.");
      const events = [];
      if (nextStatus !== null && nextStatus !== current.status) {
        events.push(await appendTaskEvent(client, taskId, "task.status_changed", role, {
          from: current.status, to: updated.rows[0].status, reasonCode, recordVersion: updated.rows[0].record_version
        }));
      }
      if (nextRole !== null) {
        events.push(await appendTaskEvent(client, taskId, "task.reassigned", role, {
          fromRole: current.assigned_role, toRole: updated.rows[0].assigned_role,
          reasonCode, recordVersion: updated.rows[0].record_version
        }));
      }
      const response = {
        task: {
          id: taskId,
          taskKey: current.task_key,
          status: updated.rows[0].status,
          assignedRole: updated.rows[0].assigned_role,
          recordVersion: updated.rows[0].record_version
        },
        events,
        classification: "SYNTHETIC_ONLY"
      };
      await finishCommand(client, idempotencyKey, response);
      await client.query("COMMIT");
      return { status: 200, body: { environment: "SYNTHETIC_ONLY", replayed: false, data: response } };
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  async function handle(method,path,body,role) {
    if(!ROLE_SET.has(role)) throw fail(403,"INVALID_DEMO_ROLE","Rol DEMO no reconocido.");
    const requestUrl = new URL(path, "http://medflow.local");
    const pathname = requestUrl.pathname;
    const pagedCollection = [
      "/api/synthetic-operations/patients",
      "/api/synthetic-operations/beds",
      "/api/synthetic-operations/tasks"
    ].includes(pathname);
    const page = pagedCollection ? parseReadPage(requestUrl.searchParams) : null;
    if(method==="GET"&&pathname==="/api/synthetic-operations/workforce") return {status:200,body:{environment:"SYNTHETIC_ONLY",data:await workforceProjection()}};
    if(method==="GET"&&pathname==="/api/synthetic-operations/tasks") return {status:200,body:{environment:"SYNTHETIC_ONLY",data:await listTasks(page)}};
    const taskDetailMatch=pathname.match(new RegExp("^/api/synthetic-operations/tasks/([0-9a-f-]{36})$","i"));
    if(method==="GET"&&taskDetailMatch) return {status:200,body:{environment:"SYNTHETIC_ONLY",data:await taskDetail(taskDetailMatch[1])}};
    const taskUpdateMatch=pathname.match(new RegExp("^/api/synthetic-operations/tasks/([0-9a-f-]{36})$","i"));
    if(method==="PATCH"&&taskUpdateMatch) return updateTask(taskUpdateMatch[1],body,role);
    if(method==="POST"&&pathname==="/api/synthetic-operations/workforce/assignments") return assignWorkforceMember(body,role);
    const workforceReassign=pathname.match(new RegExp("^/api/synthetic-operations/workforce/assignments/([0-9a-f-]{36})/reassign$","i"));
    if(method==="POST"&&workforceReassign) return reassignWorkforceMember(workforceReassign[1],body,role);
    const workforceAbsence=pathname.match(new RegExp("^/api/synthetic-operations/workforce/assignments/([0-9a-f-]{36})/absence$","i"));
    if(method==="POST"&&workforceAbsence) return changeWorkforceAssignmentStatus(workforceAbsence[1],body,role,"absent");
    const workforceRelease=pathname.match(new RegExp("^/api/synthetic-operations/workforce/assignments/([0-9a-f-]{36})/release$","i"));
    if(method==="POST"&&workforceRelease) return changeWorkforceAssignmentStatus(workforceRelease[1],body,role,"released");
    if(method==="GET"&&pathname==="/api/synthetic-operations/overview") return {status:200,body:{environment:"SYNTHETIC_ONLY",data:await overview()}};
    if(method==="GET"&&pathname==="/api/synthetic-operations/campus-projection") return {status:200,body:{environment:"SYNTHETIC_ONLY",data:await campusProjection()}};
    if(method==="GET"&&pathname==="/api/synthetic-operations/hospitals") return {status:200,body:{environment:"SYNTHETIC_ONLY",data:await hospitals()}};
    if(method==="GET"&&pathname==="/api/synthetic-operations/patients") return {status:200,body:{environment:"SYNTHETIC_ONLY",data:await patientCensus(page)}};
    if(method==="GET"&&pathname==="/api/synthetic-operations/beds") return {status:200,body:{environment:"SYNTHETIC_ONLY",data:await bedInventory(page)}};
    if(method==="GET"&&pathname==="/api/synthetic-operations/journeys") return {status:200,body:{environment:"SYNTHETIC_ONLY",data:await listJourneys()}};
    const detail=pathname.match(/^\/api\/synthetic-operations\/journeys\/([0-9a-f-]{36})$/i);
    if(method==="GET"&&detail) return {status:200,body:{environment:"SYNTHETIC_ONLY",data:await journeyDetail(detail[1])}};
    if(method==="POST"&&pathname==="/api/synthetic-operations/journeys") return createJourney(body,role);
    const transfer=pathname.match(/^\/api\/synthetic-operations\/journeys\/([0-9a-f-]{36})\/transfer$/i);
    if(method==="POST"&&transfer) return transferJourney(transfer[1],body,role);
    const discharge=pathname.match(/^\/api\/synthetic-operations\/journeys\/([0-9a-f-]{36})\/discharge$/i);
    if(method==="POST"&&discharge) return dischargeJourney(discharge[1],body,role);
    if(method!=="GET"&&method!=="POST"&&method!=="PATCH") throw fail(405,"METHOD_NOT_ALLOWED","Método no permitido.");
    throw fail(404,"NOT_FOUND","Ruta de operaciones sintéticas no encontrada.");
  }

  return Object.freeze({handle,overview,hospitals,pisetProjection,patientCensus,bedInventory,listJourneys,workforceProjection,listTasks,taskDetail,campusProjection});
}
