import { Pool } from "pg";
import { QUERETARO_HOSPITAL_PROFILES } from "../src/synthetic-hospital/network-catalog.js";
import { buildActiveCensusFixturePlan } from "../src/synthetic-operations/load-census-fixture.js";

const connectionString = process.env.MEDFLOW_SYNTHETIC_DEMO_MIGRATION_DATABASE_URL;
if (!connectionString) {
  throw new Error("MEDFLOW_SYNTHETIC_DEMO_MIGRATION_DATABASE_URL is required for the isolated synthetic census fixture.");
}
if (process.env.MEDFLOW_DATABASE_URL) {
  throw new Error("The load-census fixture refuses to run when a clinical Core database URL is present.");
}
if (connectionString === process.env.MEDFLOW_SYNTHETIC_DEMO_DATABASE_URL) {
  throw new Error("The load-census fixture requires its isolated synthetic-demo administrative connection.");
}
const databaseUrl = new URL(connectionString);
const databaseName = decodeURIComponent(databaseUrl.pathname.replace(/^\\/+/, ""));
if (databaseName !== "medflow_synthetic_demo") {
  throw new Error("The load-census fixture may write only to the medflow_synthetic_demo database.");
}

const pool = new Pool({
  connectionString,
  max: 1,
  connectionTimeoutMillis: 5000,
  statement_timeout: 30000,
  application_name: "medflow-synthetic-load-census-fixture"
});

try {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('medflow.synthetic_demo.load_census_fixture'))");
    await client.query("SET LOCAL ROLE medflow_synthetic_demo_owner");

    const hospitalIds = QUERETARO_HOSPITAL_PROFILES.map(profile => profile.id);
    const bedResult = await client.query(
      "SELECT bed_id::text, hospital_id, service_id, bed_code, status " +
      "FROM synthetic_demo.beds WHERE hospital_id = ANY($1::text[]) " +
      "ORDER BY hospital_id, service_id, bed_code, bed_id FOR UPDATE",
      [hospitalIds]
    );
    const plan = buildActiveCensusFixturePlan(QUERETARO_HOSPITAL_PROFILES, bedResult.rows);
    const bedsById = new Map(bedResult.rows.map(row => [row.bed_id, row]));

    for (const item of plan.encounters) {
      const bed = bedsById.get(item.bedId);
      if (!bed || !["available", "occupied"].includes(bed.status)) {
        throw new Error("The deterministic load fixture selected a bed that is not available or already occupied: " + item.providerCode + "/" + item.bedCode);
      }

      await client.query(
        "INSERT INTO synthetic_demo.patients(patient_id,patient_reference,age_years,sex_at_registration) " +
        "VALUES($1::uuid,$2,$3,$4) ON CONFLICT(patient_reference) DO NOTHING",
        [item.patientId, item.patientReference, item.ageYears, item.sexAtRegistration]
      );
      const patient = await client.query(
        "SELECT patient_id::text, synthetic FROM synthetic_demo.patients WHERE patient_reference=$1",
        [item.patientReference]
      );
      if (patient.rowCount !== 1 || patient.rows[0].patient_id !== item.patientId || patient.rows[0].synthetic !== true) {
        throw new Error("Synthetic patient fixture reconciliation failed for " + item.patientReference + ".");
      }

      await client.query(
        "INSERT INTO synthetic_demo.encounters(" +
        "encounter_id,patient_id,hospital_id,service_id,status,triage_acuity,opened_at,admitted_at,updated_at" +
        ") VALUES($1::uuid,$2::uuid,$3,$4,'in_care',$5," +
        "now() - (($6::int % 168) * interval '1 hour')," +
        "now() - (($6::int % 48) * interval '1 hour'),now()) " +
        "ON CONFLICT(encounter_id) DO NOTHING",
        [item.encounterId, item.patientId, item.hospitalId, item.serviceId, item.triageAcuity, item.sequence]
      );
      const encounter = await client.query(
        "SELECT encounter_id::text,patient_id::text,hospital_id,service_id,status " +
        "FROM synthetic_demo.encounters WHERE encounter_id=$1::uuid",
        [item.encounterId]
      );
      if (encounter.rowCount !== 1 ||
          encounter.rows[0].patient_id !== item.patientId ||
          encounter.rows[0].hospital_id !== item.hospitalId ||
          encounter.rows[0].service_id !== item.serviceId ||
          encounter.rows[0].status !== "in_care") {
        throw new Error("Synthetic active encounter fixture reconciliation failed for " + item.patientReference + ".");
      }

      const assignment = await client.query(
        "SELECT assignment_id::text,bed_id::text FROM synthetic_demo.bed_assignments " +
        "WHERE encounter_id=$1::uuid AND released_at IS NULL",
        [item.encounterId]
      );
      if (assignment.rowCount === 0) {
        if (bed.status !== "available") {
          throw new Error("An occupied fixture bed has no active assignment: " + item.providerCode + "/" + item.bedCode);
        }
        const changedBed = await client.query(
          "UPDATE synthetic_demo.beds SET status='occupied',updated_at=now() " +
          "WHERE bed_id=$1::uuid AND status='available' RETURNING bed_id",
          [item.bedId]
        );
        if (changedBed.rowCount !== 1) throw new Error("Synthetic fixture could not claim bed " + item.bedCode + ".");
        await client.query(
          "INSERT INTO synthetic_demo.bed_assignments(assignment_id,encounter_id,hospital_id,bed_id) " +
          "VALUES($1::uuid,$2::uuid,$3,$4::uuid)",
          [item.assignmentId, item.encounterId, item.hospitalId, item.bedId]
        );
      } else if (assignment.rowCount !== 1 || assignment.rows[0].bed_id !== item.bedId ||
          bed.status !== "occupied") {
        throw new Error("Synthetic active bed assignment is not idempotently reconcilable for " + item.patientReference + ".");
      }

      const eventRows = [
        {
          eventId: item.patientEventId,
          version: 1,
          type: "patient.registered",
          payload: { patientReference: item.patientReference, fixtureVersion: plan.fixtureVersion, classification: "SYNTHETIC_ONLY" }
        },
        {
          eventId: item.encounterEventId,
          version: 2,
          type: "encounter.admitted",
          payload: { status: "in_care", bedCode: item.bedCode, triageAcuity: item.triageAcuity, fixtureVersion: plan.fixtureVersion }
        }
      ];
      for (const event of eventRows) {
        await client.query(
          "INSERT INTO synthetic_demo.encounter_events(" +
          "event_id,encounter_id,event_version,event_type,actor_role,payload,classification" +
          ") VALUES($1::uuid,$2::uuid,$3,$4,'system',$5::jsonb,'SYNTHETIC_ONLY') " +
          "ON CONFLICT(encounter_id,event_version) DO NOTHING",
          [event.eventId, item.encounterId, event.version, event.type, JSON.stringify(event.payload)]
        );
      }
      const events = await client.query(
        "SELECT event_version,event_type FROM synthetic_demo.encounter_events " +
        "WHERE encounter_id=$1::uuid ORDER BY event_version",
        [item.encounterId]
      );
      if (events.rowCount !== 2 ||
          events.rows[0].event_type !== "patient.registered" ||
          events.rows[1].event_type !== "encounter.admitted") {
        throw new Error("Synthetic census event history did not reconcile for " + item.patientReference + ".");
      }
    }

    const reconciliation = await client.query(
      "SELECT h.hospital_id," +
      "(SELECT COUNT(*)::int FROM synthetic_demo.encounters e WHERE e.hospital_id=h.hospital_id AND e.status NOT IN ('discharged','cancelled')) AS active_encounters," +
      "(SELECT COUNT(*)::int FROM synthetic_demo.bed_assignments a WHERE a.hospital_id=h.hospital_id AND a.released_at IS NULL) AS active_assignments," +
      "(SELECT COUNT(*)::int FROM synthetic_demo.beds b WHERE b.hospital_id=h.hospital_id AND b.status='occupied') AS occupied_beds," +
      "(SELECT COUNT(*)::int FROM synthetic_demo.beds b LEFT JOIN synthetic_demo.bed_assignments a " +
      "ON a.hospital_id=b.hospital_id AND a.bed_id=b.bed_id AND a.released_at IS NULL " +
      "WHERE b.hospital_id=h.hospital_id AND ((b.status='occupied') <> (a.assignment_id IS NOT NULL))) AS discrepancies " +
      "FROM synthetic_demo.hospitals h WHERE h.hospital_id=ANY($1::text[]) ORDER BY h.provider_code",
      [hospitalIds]
    );
    if (reconciliation.rowCount !== plan.hospitals.length) {
      throw new Error("Synthetic census fixture expected every configured hospital to reconcile.");
    }
    for (const expected of plan.hospitals) {
      const actual = reconciliation.rows.find(row => row.hospital_id === expected.hospitalId);
      if (!actual ||
          actual.active_encounters !== expected.targetActiveEncounters ||
          actual.active_assignments !== expected.targetActiveEncounters ||
          actual.occupied_beds !== expected.targetActiveEncounters ||
          actual.discrepancies !== 0) {
        throw new Error("Census / bed assignment reconciliation failed for " + expected.providerCode +
          ": " + JSON.stringify(actual || null));
      }
    }
    await client.query("COMMIT");
    process.stdout.write(JSON.stringify({
      status: "seeded",
      fixtureVersion: plan.fixtureVersion,
      classification: plan.classification,
      totalActiveEncounters: plan.totalActiveEncounters,
      hospitals: plan.hospitals,
      reconciliation: reconciliation.rows
    }, null, 2) + "\n");
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch {}
    throw error;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
